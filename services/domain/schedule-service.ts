import "server-only";
import { eq, and, asc, desc, gte, lte, inArray, lt, gt, isNull, ne, or, sql } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import {
  doctorSchedules,
  doctorSlotBlocks,
  monthlyVisitCalendars,
  clinicHolidays,
  type DoctorScheduleEntity,
  type DoctorSlotBlockEntity,
  type MonthlyVisitCalendarEntity,
  type MonthlyVisitDateEntry,
  type ClinicHolidayEntity,
} from "@/db/schema/schedules";
import { branches, type OperatingHoursMap } from "@/db/schema/branches";
import { doctors, doctorBranchAssignments } from "@/db/schema/doctors";
import { appointments } from "@/db/schema/appointments";
import { patients } from "@/db/schema/patients";
import { clinicProfiles } from "@/db/schema/clinic-profiles";
import { enqueueWebhookEvent } from "./notification-service";
import { env } from "@/lib/env";
import type { z } from "zod";
import type {
  createDoctorScheduleSchema,
  updateDoctorScheduleSchema,
  createDoctorSlotBlockSchema,
  upsertMonthlyVisitCalendarSchema,
  cancelMonthlyVisitSchema,
  createClinicHolidaySchema,
  bulkUpsertWeeklySchedulesSchema,
  bulkSyncWeeklyGridSchema,
  bulkUpdateSlotDurationSchema,
} from "@/lib/validations/master-data";

export interface ScheduleBookingConflict {
  appointmentId: string;
  patientName: string;
  appointmentDate: string;
  timeSlot: string;
  reasonCode: "OFF_DAY" | "OUTSIDE_SHIFT_HOURS" | "SLOT_GRID_SHIFTED";
  reason: string;
}

export interface BulkScheduleMutationResult {
  requiresConfirmation: boolean;
  conflictCount: number;
  conflicts: ScheduleBookingConflict[];
  schedules: DoctorScheduleEntity[];
}

export interface ConflictingAppointment {
  appointmentId: string;
  patientId?: string;
  patientName: string;
  patientPhone?: string | null;
  doctorId?: string;
  branchId?: string | null;
  slotStart: Date | null;
  appointmentDate?: string;
  timeSlot?: string;
}

export interface AlternateVisitOption {
  type: "SAME_BRANCH_DATE" | "ALTERNATE_BRANCH";
  branchId: string;
  branchName: string;
  branchCode: string;
  date?: string;
  note: string;
}

export interface MonthlyVisitCalendarResult {
  calendar: MonthlyVisitCalendarEntity;
  isPublishedOnTime: boolean;
  targetPublishDate: string;
}

export interface CancelMonthlyVisitResult {
  calendar: MonthlyVisitCalendarEntity;
  cancelledDates: string[];
  affectedAppointmentsCount: number;
  affectedAppointments: ConflictingAppointment[];
  alternateOptions: AlternateVisitOption[];
  notifyByDeadlineAt: string;
}

export interface CreateHolidayResult {
  dryRun: boolean;
  requiresConfirmation: boolean;
  affectedAppointmentsCount: number;
  affectedAppointments: ConflictingAppointment[];
  holiday?: ClinicHolidayEntity;
  notifyByDeadlineAt?: string;
}

export interface BlockDoctorSlotInput {
  doctorId: string;
  branchId?: string | null;
  startAt: Date | string;
  endAt: Date | string;
  reason?: string | null;
  createdVia?: "WEB" | "WHATSAPP";
  createdByUserId?: string | null;
  notifyAffectedPatients?: boolean;
  dryRun?: boolean;
}

export interface BlockDoctorSlotResult {
  dryRun: boolean;
  requiresConfirmation: boolean;
  conflictCount: number;
  conflicts: ConflictingAppointment[];
  block?: DoctorSlotBlockEntity;
}

export class ScheduleValidationError extends Error {
  code = "SCHEDULE_INVALID_INPUT";
  status = 400;
  constructor(message: string, code = "SCHEDULE_INVALID_INPUT") {
    super(message);
    this.name = "ScheduleValidationError";
    this.code = code;
  }
}

export class ScheduleConflictError extends Error {
  code = "SCHEDULE_CONFLICT";
  status = 409;
  constructor(message: string, code = "SCHEDULE_CONFLICT") {
    super(message);
    this.name = "ScheduleConflictError";
    this.code = code;
  }
}

const DAY_KEYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

export function isValidCalendarDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function getLocalDateString(timeZone: string, date: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function diffCalendarDays(fromDateStr: string, toDateStr: string): number {
  const [fy, fm, fd] = fromDateStr.split("-").map(Number);
  const [ty, tm, td] = toDateStr.split("-").map(Number);
  const fromUtc = Date.UTC(fy, fm - 1, fd);
  const toUtc = Date.UTC(ty, tm - 1, td);
  return Math.round((toUtc - fromUtc) / 86_400_000);
}

export function getDayOfWeekFromDateString(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export class ScheduleService {
  /**
   * Retrieves recurring weekly schedules for all doctors or a specific doctor/branch.
   */
  static async listSchedules(
    organizationId: string,
    doctorId?: string,
    branchId?: string
  ): Promise<DoctorScheduleEntity[]> {
    const conditions = [eq(doctorSchedules.organizationId, organizationId)];
    if (doctorId) {
      conditions.push(eq(doctorSchedules.doctorId, doctorId));
    }
    if (branchId) {
      conditions.push(eq(doctorSchedules.branchId, branchId));
    }

    return db
      .select()
      .from(doctorSchedules)
      .where(and(...conditions))
      .orderBy(asc(doctorSchedules.dayOfWeek), asc(doctorSchedules.startTime));
  }

  /**
   * Retrieves a single doctor schedule by ID.
   */
  static async getScheduleById(
    organizationId: string,
    scheduleId: string
  ): Promise<DoctorScheduleEntity | null> {
    const [row] = await db
      .select()
      .from(doctorSchedules)
      .where(and(eq(doctorSchedules.organizationId, organizationId), eq(doctorSchedules.id, scheduleId)))
      .limit(1);

    return row || null;
  }

  /**
   * Creates a recurring weekly schedule block for a doctor.
   */
  static async createSchedule(
    organizationId: string,
    input: z.input<typeof createDoctorScheduleSchema>
  ): Promise<DoctorScheduleEntity> {
    if (input.startTime >= input.endTime) {
      throw new ScheduleValidationError("Start time must be earlier than end time.");
    }

    const [doc] = await db
      .select({ id: doctors.id })
      .from(doctors)
      .where(and(eq(doctors.organizationId, organizationId), eq(doctors.id, input.doctorId)))
      .limit(1);
    if (!doc) {
      throw new ScheduleValidationError("Doctor does not belong to this clinic.");
    }

    if (input.branchId) {
      const [br] = await db
        .select({ id: branches.id })
        .from(branches)
        .where(and(eq(branches.organizationId, organizationId), eq(branches.id, input.branchId)))
        .limit(1);
      if (!br) {
        throw new ScheduleValidationError("Branch does not belong to this clinic.");
      }
    }

    const [created] = await db
      .insert(doctorSchedules)
      .values({
        organizationId,
        doctorId: input.doctorId,
        branchId: input.branchId || null,
        dayOfWeek: input.dayOfWeek,
        startTime: input.startTime,
        endTime: input.endTime,
        slotDurationMins: input.slotDurationMins ?? 15,
        isActive: input.isActive ?? true,
      })
      .returning();

    return created;
  }

  /**
   * Updates an existing doctor recurring schedule block.
   */
  static async updateSchedule(
    organizationId: string,
    scheduleId: string,
    input: z.infer<typeof updateDoctorScheduleSchema>
  ): Promise<DoctorScheduleEntity | null> {
    const existing = await this.getScheduleById(organizationId, scheduleId);
    if (!existing) {
      return null;
    }

    const effectiveStart = input.startTime ?? existing.startTime;
    const effectiveEnd = input.endTime ?? existing.endTime;
    if (effectiveStart >= effectiveEnd) {
      throw new ScheduleValidationError("Start time must be earlier than end time.");
    }

    if (input.branchId) {
      const [br] = await db
        .select({ id: branches.id })
        .from(branches)
        .where(and(eq(branches.organizationId, organizationId), eq(branches.id, input.branchId)))
        .limit(1);
      if (!br) {
        throw new ScheduleValidationError("Branch does not belong to this clinic.");
      }
    }

    const updateValues: Partial<typeof doctorSchedules.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (input.branchId !== undefined) updateValues.branchId = input.branchId || null;
    if (input.dayOfWeek !== undefined) updateValues.dayOfWeek = input.dayOfWeek;
    if (input.startTime !== undefined) updateValues.startTime = input.startTime;
    if (input.endTime !== undefined) updateValues.endTime = input.endTime;
    if (input.slotDurationMins !== undefined) updateValues.slotDurationMins = input.slotDurationMins;
    if (input.isActive !== undefined) updateValues.isActive = input.isActive;

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(doctorSchedules)
        .set(updateValues)
        .where(and(eq(doctorSchedules.organizationId, organizationId), eq(doctorSchedules.id, scheduleId)))
        .returning();

      if (row && row.isActive) {
        const shiftsByDay = new Map<
          number,
          Array<{ startTime: string; endTime: string; slotDurationMins: number }>
        >();
        shiftsByDay.set(row.dayOfWeek, [
          {
            startTime: row.startTime.slice(0, 5),
            endTime: row.endTime.slice(0, 5),
            slotDurationMins: row.slotDurationMins,
          },
        ]);
        await this.syncFutureVisitCalendarsInTx(tx, {
          organizationId,
          doctorId: row.doctorId,
          branchId: row.branchId,
          mode: "SHIFT_AND_DURATION",
          shiftsByDay,
        });
      }

      return row || null;
    });

    return updated;
  }

  /**
   * Atomically propagates weekly shift/slot-duration changes to all future ACTIVE entries
   * in published/draft `monthly_visit_calendars` so future weeks/months never stay stuck
   * on stale 15-minute slots. Past dates and CANCELLED dates are preserved untouched.
   */
  private static async syncFutureVisitCalendarsInTx(
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    params: {
      organizationId: string;
      doctorId: string;
      branchId?: string | null;
      mode: "DURATION_ONLY" | "SHIFT_AND_DURATION";
      slotDurationMins?: number;
      shiftsByDay?: Map<
        number,
        Array<{ startTime: string; endTime: string; slotDurationMins: number }>
      >;
    }
  ): Promise<number> {
    const { organizationId, doctorId, branchId, mode, slotDurationMins, shiftsByDay } = params;

    const [profile] = await tx
      .select({ timezone: clinicProfiles.timezone })
      .from(clinicProfiles)
      .where(eq(clinicProfiles.organizationId, organizationId))
      .limit(1);
    const timeZone = profile?.timezone || "Asia/Kolkata";
    const todayLocalStr = getLocalDateString(timeZone);
    const currentMonth = todayLocalStr.slice(0, 7);

    const calConds = [
      eq(monthlyVisitCalendars.organizationId, organizationId),
      eq(monthlyVisitCalendars.doctorId, doctorId),
      gte(monthlyVisitCalendars.calendarMonth, currentMonth),
      ne(monthlyVisitCalendars.status, "CANCELLED"),
    ];
    if (branchId) {
      calConds.push(eq(monthlyVisitCalendars.branchId, branchId));
    }

    const calendars = await tx
      .select()
      .from(monthlyVisitCalendars)
      .where(and(...calConds));

    let updatedCalendarCount = 0;
    for (const cal of calendars) {
      const entries = cal.visitDatesJson || [];
      let changed = false;

      const nextEntries = entries.map((entry) => {
        if (entry.status !== "ACTIVE" || !entry.date || entry.date < todayLocalStr) {
          return entry;
        }

        if (mode === "DURATION_ONLY" && slotDurationMins) {
          const hasShiftsChanged =
            Array.isArray(entry.shifts) &&
            entry.shifts.some((sh) => sh.slotDurationMins !== slotDurationMins);
          if (entry.slotDurationMins !== slotDurationMins || hasShiftsChanged) {
            changed = true;
            return {
              ...entry,
              slotDurationMins,
              ...(Array.isArray(entry.shifts)
                ? {
                    shifts: entry.shifts.map((sh) => ({
                      ...sh,
                      slotDurationMins,
                    })),
                  }
                : {}),
            };
          }
          return entry;
        }

        if (mode === "SHIFT_AND_DURATION" && shiftsByDay) {
          const dow = getDayOfWeekFromDateString(entry.date);
          const dayShifts = shiftsByDay.get(dow);
          if (dayShifts && dayShifts.length > 0) {
            const target = dayShifts[0];
            const nextShifts =
              dayShifts.length > 1
                ? dayShifts.map((s) => ({
                    startTime: s.startTime,
                    endTime: s.endTime,
                    slotDurationMins: s.slotDurationMins,
                  }))
                : undefined;
            const prevShiftsJson = JSON.stringify(entry.shifts || null);
            const nextShiftsJson = JSON.stringify(nextShifts || null);
            if (
              entry.startTime !== target.startTime ||
              entry.endTime !== target.endTime ||
              entry.slotDurationMins !== target.slotDurationMins ||
              prevShiftsJson !== nextShiftsJson
            ) {
              changed = true;
              return {
                ...entry,
                startTime: target.startTime,
                endTime: target.endTime,
                slotDurationMins: target.slotDurationMins,
                shifts: nextShifts,
              };
            }
          }
        }

        return entry;
      });

      if (changed) {
        await tx
          .update(monthlyVisitCalendars)
          .set({
            visitDatesJson: nextEntries,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(monthlyVisitCalendars.organizationId, organizationId),
              eq(monthlyVisitCalendars.id, cal.id)
            )
          );
        updatedCalendarCount++;
      }
    }

    return updatedCalendarCount;
  }

  /**
   * Deletes an existing doctor recurring schedule block.
   */
  static async deleteSchedule(
    organizationId: string,
    scheduleId: string
  ): Promise<boolean> {
    const result = await db
      .delete(doctorSchedules)
      .where(and(eq(doctorSchedules.organizationId, organizationId), eq(doctorSchedules.id, scheduleId)))
      .returning();

    return result.length > 0;
  }

  /**
   * Detects upcoming active bookings that would be outside new shift hours or misaligned
   * with a changed slot duration. Existing bookings are NEVER deleted; this gives clinicians
   * a clear heads-up while interval-overlap checks continue protecting booked slots.
   */
  static async findUpcomingScheduleConflicts(params: {
    organizationId: string;
    doctorId: string;
    branchId?: string | null;
    targetShiftsByDay: Map<
      number,
      Array<{ startTime: string; endTime: string; slotDurationMins: number }>
    >;
  }): Promise<ScheduleBookingConflict[]> {
    const { organizationId, doctorId, branchId, targetShiftsByDay } = params;
    if (targetShiftsByDay.size === 0) return [];

    const [profile] = await db
      .select({ timezone: clinicProfiles.timezone })
      .from(clinicProfiles)
      .where(eq(clinicProfiles.organizationId, organizationId))
      .limit(1);
    const timeZone = profile?.timezone || "Asia/Kolkata";
    const todayLocalStr = getLocalDateString(timeZone);

    const activeStatuses = [
      "pending_approval",
      "scheduled",
      "arrived",
      "in_consultation",
    ] as const;

    const conditions = [
      eq(appointments.organizationId, organizationId),
      eq(appointments.doctorId, doctorId),
      gte(appointments.appointmentDate, todayLocalStr),
      inArray(appointments.status, [...activeStatuses]),
    ];
    if (branchId) {
      conditions.push(eq(appointments.branchId, branchId));
    }

    const upcoming = await db
      .select({
        id: appointments.id,
        appointmentDate: appointments.appointmentDate,
        timeSlot: appointments.timeSlot,
        durationMinutes: appointments.durationMinutes,
        patientName: patients.fullName,
      })
      .from(appointments)
      .leftJoin(
        patients,
        and(
          eq(appointments.patientId, patients.id),
          eq(patients.organizationId, organizationId)
        )
      )
      .where(and(...conditions))
      .orderBy(asc(appointments.appointmentDate), asc(appointments.timeSlot));

    const toMins = (hhmm: string) => {
      const [h, m] = hhmm.slice(0, 5).split(":").map(Number);
      return (h || 0) * 60 + (m || 0);
    };

    const conflicts: ScheduleBookingConflict[] = [];
    for (const apt of upcoming) {
      if (!apt.appointmentDate || !apt.timeSlot) continue;
      const dow = getDayOfWeekFromDateString(apt.appointmentDate);
      if (!targetShiftsByDay.has(dow)) continue;

      const shifts = targetShiftsByDay.get(dow) || [];
      const aptStartMins = toMins(apt.timeSlot);
      const aptDur = apt.durationMinutes ?? 15;
      const aptEndMins = aptStartMins + aptDur;
      const patientName = apt.patientName || "Patient";

      if (shifts.length === 0) {
        conflicts.push({
          appointmentId: apt.id,
          patientName,
          appointmentDate: apt.appointmentDate,
          timeSlot: apt.timeSlot,
          reasonCode: "OFF_DAY",
          reason: `${patientName} is booked at ${apt.timeSlot} on ${apt.appointmentDate}, which is being marked off-duty.`,
        });
        continue;
      }

      const matchingShift = shifts.find((s) => {
        const sStart = toMins(s.startTime);
        const sEnd = toMins(s.endTime);
        return aptStartMins >= sStart && aptEndMins <= sEnd;
      });

      if (!matchingShift) {
        conflicts.push({
          appointmentId: apt.id,
          patientName,
          appointmentDate: apt.appointmentDate,
          timeSlot: apt.timeSlot,
          reasonCode: "OUTSIDE_SHIFT_HOURS",
          reason: `${patientName} is booked at ${apt.timeSlot} on ${apt.appointmentDate}, outside the new shift hours.`,
        });
        continue;
      }

      const sStart = toMins(matchingShift.startTime);
      const step = matchingShift.slotDurationMins || 15;
      if ((aptStartMins - sStart) % step !== 0) {
        conflicts.push({
          appointmentId: apt.id,
          patientName,
          appointmentDate: apt.appointmentDate,
          timeSlot: apt.timeSlot,
          reasonCode: "SLOT_GRID_SHIFTED",
          reason: `${patientName} is booked at ${apt.timeSlot} on ${apt.appointmentDate} (offset from ${step}m grid; existing booking stays protected).`,
        });
      }
    }

    return conflicts;
  }

  /**
   * Atomically replaces/adds recurring weekly schedules for multiple days in 1 transaction.
   * Eliminates slow sequential HTTP round-trips and duplicate 15m/30m schedule rows.
   */
  static async bulkUpsertWeeklySchedules(
    organizationId: string,
    input: z.input<typeof bulkUpsertWeeklySchedulesSchema>
  ): Promise<BulkScheduleMutationResult> {
    if (input.startTime >= input.endTime) {
      throw new ScheduleValidationError("Start time must be earlier than end time.");
    }

    const [doc] = await db
      .select({ id: doctors.id })
      .from(doctors)
      .where(and(eq(doctors.organizationId, organizationId), eq(doctors.id, input.doctorId)))
      .limit(1);
    if (!doc) {
      throw new ScheduleValidationError("Doctor does not belong to this clinic.");
    }

    const normalizedBranchId = input.branchId || null;
    if (normalizedBranchId) {
      const [br] = await db
        .select({ id: branches.id })
        .from(branches)
        .where(
          and(eq(branches.organizationId, organizationId), eq(branches.id, normalizedBranchId))
        )
        .limit(1);
      if (!br) {
        throw new ScheduleValidationError("Branch does not belong to this clinic.");
      }
    }

    const uniqueDays = Array.from(new Set(input.daysOfWeek));
    const slotDur = input.slotDurationMins ?? 15;
    const targetShiftsByDay = new Map<
      number,
      Array<{ startTime: string; endTime: string; slotDurationMins: number }>
    >();
    for (const d of uniqueDays) {
      targetShiftsByDay.set(
        d,
        input.isActive === false
          ? []
          : [{ startTime: input.startTime, endTime: input.endTime, slotDurationMins: slotDur }]
      );
    }

    const conflicts = await this.findUpcomingScheduleConflicts({
      organizationId,
      doctorId: input.doctorId,
      branchId: normalizedBranchId,
      targetShiftsByDay,
    });

    if (conflicts.length > 0 && !input.confirmBookingConflicts) {
      return {
        requiresConfirmation: true,
        conflictCount: conflicts.length,
        conflicts,
        schedules: [],
      };
    }

    const inserted = await db.transaction(async (tx) => {
      if (input.replaceExisting !== false) {
        const deleteConds = [
          eq(doctorSchedules.organizationId, organizationId),
          eq(doctorSchedules.doctorId, input.doctorId),
          inArray(doctorSchedules.dayOfWeek, uniqueDays),
          normalizedBranchId
            ? eq(doctorSchedules.branchId, normalizedBranchId)
            : isNull(doctorSchedules.branchId),
        ];
        await tx.delete(doctorSchedules).where(and(...deleteConds));
      }

      const rows = await tx
        .insert(doctorSchedules)
        .values(
          uniqueDays.map((dayOfWeek) => ({
            organizationId,
            doctorId: input.doctorId,
            branchId: normalizedBranchId,
            dayOfWeek,
            startTime: input.startTime,
            endTime: input.endTime,
            slotDurationMins: slotDur,
            isActive: input.isActive ?? true,
          }))
        )
        .returning();

      if (input.isActive !== false) {
        await this.syncFutureVisitCalendarsInTx(tx, {
          organizationId,
          doctorId: input.doctorId,
          branchId: normalizedBranchId,
          mode: "SHIFT_AND_DURATION",
          shiftsByDay: targetShiftsByDay,
        });
      }

      return rows;
    });

    return {
      requiresConfirmation: false,
      conflictCount: conflicts.length,
      conflicts,
      schedules: inserted,
    };
  }

  /**
   * Atomically synchronizes an entire 7-day weekly grid (used by DoctorAvailabilityModal)
   * in a single transaction instead of 14 sequential HTTP requests.
   */
  static async bulkSyncWeeklyGrid(
    organizationId: string,
    input: z.input<typeof bulkSyncWeeklyGridSchema>
  ): Promise<BulkScheduleMutationResult> {
    const [doc] = await db
      .select({ id: doctors.id })
      .from(doctors)
      .where(and(eq(doctors.organizationId, organizationId), eq(doctors.id, input.doctorId)))
      .limit(1);
    if (!doc) {
      throw new ScheduleValidationError("Doctor does not belong to this clinic.");
    }

    const normalizedBranchId = input.branchId || null;
    if (normalizedBranchId) {
      const [br] = await db
        .select({ id: branches.id })
        .from(branches)
        .where(
          and(eq(branches.organizationId, organizationId), eq(branches.id, normalizedBranchId))
        )
        .limit(1);
      if (!br) {
        throw new ScheduleValidationError("Branch does not belong to this clinic.");
      }
    }

    const slotDur = input.slotDurationMins ?? 15;
    const targetShiftsByDay = new Map<
      number,
      Array<{ startTime: string; endTime: string; slotDurationMins: number }>
    >();
    const rowsToInsert: Array<typeof doctorSchedules.$inferInsert> = [];

    for (const dayCfg of input.days) {
      const dayShifts = dayCfg.shifts.map((s) => ({
        startTime: s.startTime,
        endTime: s.endTime,
        slotDurationMins: slotDur,
      }));
      targetShiftsByDay.set(dayCfg.dayOfWeek, dayShifts);
      for (const s of dayCfg.shifts) {
        rowsToInsert.push({
          organizationId,
          doctorId: input.doctorId,
          branchId: normalizedBranchId,
          dayOfWeek: dayCfg.dayOfWeek,
          startTime: s.startTime,
          endTime: s.endTime,
          slotDurationMins: slotDur,
          isActive: true,
        });
      }
    }

    const conflicts = await this.findUpcomingScheduleConflicts({
      organizationId,
      doctorId: input.doctorId,
      branchId: normalizedBranchId,
      targetShiftsByDay,
    });

    if (conflicts.length > 0 && !input.confirmBookingConflicts) {
      return {
        requiresConfirmation: true,
        conflictCount: conflicts.length,
        conflicts,
        schedules: [],
      };
    }

    const inserted = await db.transaction(async (tx) => {
      const deleteConds = [
        eq(doctorSchedules.organizationId, organizationId),
        eq(doctorSchedules.doctorId, input.doctorId),
        normalizedBranchId
          ? eq(doctorSchedules.branchId, normalizedBranchId)
          : isNull(doctorSchedules.branchId),
      ];
      await tx.delete(doctorSchedules).where(and(...deleteConds));

      const rows =
        rowsToInsert.length === 0
          ? []
          : await tx.insert(doctorSchedules).values(rowsToInsert).returning();

      await this.syncFutureVisitCalendarsInTx(tx, {
        organizationId,
        doctorId: input.doctorId,
        branchId: normalizedBranchId,
        mode: "SHIFT_AND_DURATION",
        shiftsByDay: targetShiftsByDay,
      });

      return rows;
    });

    return {
      requiresConfirmation: false,
      conflictCount: conflicts.length,
      conflicts,
      schedules: inserted,
    };
  }

  /**
   * Updates slotDurationMins across all existing weekly shifts for a doctor (optionally scoped by branch)
   * in a single atomic query.
   */
  static async bulkUpdateSlotDuration(
    organizationId: string,
    input: z.input<typeof bulkUpdateSlotDurationSchema>
  ): Promise<BulkScheduleMutationResult> {
    const normalizedBranchId = input.branchId || null;
    const existing = await this.listSchedules(
      organizationId,
      input.doctorId,
      normalizedBranchId ?? undefined
    );
    if (existing.length === 0) {
      throw new ScheduleValidationError(
        "No configured weekly shifts found to update. Add shifts first."
      );
    }

    const targetShiftsByDay = new Map<
      number,
      Array<{ startTime: string; endTime: string; slotDurationMins: number }>
    >();
    for (const s of existing) {
      if (!s.isActive) continue;
      const list = targetShiftsByDay.get(s.dayOfWeek) || [];
      list.push({
        startTime: s.startTime.slice(0, 5),
        endTime: s.endTime.slice(0, 5),
        slotDurationMins: input.slotDurationMins,
      });
      targetShiftsByDay.set(s.dayOfWeek, list);
    }

    const conflicts = await this.findUpcomingScheduleConflicts({
      organizationId,
      doctorId: input.doctorId,
      branchId: normalizedBranchId,
      targetShiftsByDay,
    });

    if (conflicts.length > 0 && !input.confirmBookingConflicts) {
      return {
        requiresConfirmation: true,
        conflictCount: conflicts.length,
        conflicts,
        schedules: existing,
      };
    }

    const updateConds = [
      eq(doctorSchedules.organizationId, organizationId),
      eq(doctorSchedules.doctorId, input.doctorId),
    ];
    if (normalizedBranchId) {
      updateConds.push(eq(doctorSchedules.branchId, normalizedBranchId));
    }

    const updated = await db.transaction(async (tx) => {
      const rows = await tx
        .update(doctorSchedules)
        .set({
          slotDurationMins: input.slotDurationMins,
          updatedAt: new Date(),
        })
        .where(and(...updateConds))
        .returning();

      await this.syncFutureVisitCalendarsInTx(tx, {
        organizationId,
        doctorId: input.doctorId,
        branchId: normalizedBranchId,
        mode: "DURATION_ONLY",
        slotDurationMins: input.slotDurationMins,
      });

      return rows;
    });

    return {
      requiresConfirmation: false,
      conflictCount: conflicts.length,
      conflicts,
      schedules: updated,
    };
  }

  /**
   * Lists doctor slot blocks (leave, breaks, off-duty) with optional date and branch filtering.
   */
  static async listSlotBlocks(
    organizationId: string,
    options: { doctorId?: string; branchId?: string; fromDate?: Date; toDate?: Date } = {}
  ): Promise<DoctorSlotBlockEntity[]> {
    const conditions = [eq(doctorSlotBlocks.organizationId, organizationId)];

    if (options.doctorId) {
      conditions.push(eq(doctorSlotBlocks.doctorId, options.doctorId));
    }
    if (options.branchId) {
      conditions.push(
        or(
          eq(doctorSlotBlocks.branchId, options.branchId),
          isNull(doctorSlotBlocks.branchId)
        )!
      );
    }
    if (options.fromDate) {
      conditions.push(gte(doctorSlotBlocks.endAt, options.fromDate));
    }
    if (options.toDate) {
      conditions.push(lte(doctorSlotBlocks.startAt, options.toDate));
    }

    return db
      .select()
      .from(doctorSlotBlocks)
      .where(and(...conditions))
      .orderBy(desc(doctorSlotBlocks.startAt));
  }

  /**
   * Retrieves a single slot block by ID.
   */
  static async getSlotBlockById(
    organizationId: string,
    blockId: string
  ): Promise<DoctorSlotBlockEntity | null> {
    const [row] = await db
      .select()
      .from(doctorSlotBlocks)
      .where(and(eq(doctorSlotBlocks.organizationId, organizationId), eq(doctorSlotBlocks.id, blockId)))
      .limit(1);

    return row || null;
  }

  /**
   * Mandatory 2-Step Conflict Check for Doctor Slot Blocking:
   * Queries overlapping active appointments in [startAt, endAt].
   * dryRun === true: returns conflict summary without DB write.
   * dryRun === false: inserts doctor_slot_blocks and enqueues appointment.reschedule_needed
   * events in webhook_outbox inside same transaction if notifyAffectedPatients is true.
   */
  static async blockDoctorSlot(
    organizationId: string,
    input: BlockDoctorSlotInput
  ): Promise<BlockDoctorSlotResult> {
    const parsedStart = input.startAt instanceof Date ? input.startAt : new Date(input.startAt);
    const parsedEnd = input.endAt instanceof Date ? input.endAt : new Date(input.endAt);
    const dryRun = input.dryRun ?? false;

    if (isNaN(parsedStart.getTime()) || isNaN(parsedEnd.getTime()) || parsedStart >= parsedEnd) {
      throw new ScheduleValidationError("Valid startAt strictly before endAt is required.");
    }

    const [doc] = await db
      .select({ id: doctors.id, fullName: doctors.fullName })
      .from(doctors)
      .where(and(eq(doctors.organizationId, organizationId), eq(doctors.id, input.doctorId)))
      .limit(1);
    if (!doc) {
      throw new ScheduleValidationError("Doctor does not belong to this clinic.");
    }

    let targetBranch: {
      id: string;
      name: string;
      branchCode: string;
      phone: string;
    } | null = null;
    if (input.branchId) {
      const [br] = await db
        .select({
          id: branches.id,
          name: branches.name,
          branchCode: branches.branchCode,
          phone: branches.phone,
        })
        .from(branches)
        .where(and(eq(branches.organizationId, organizationId), eq(branches.id, input.branchId)))
        .limit(1);
      if (!br) {
        throw new ScheduleValidationError("Branch does not belong to this clinic.");
      }
      targetBranch = br;
    }

    // 1. Query overlapping active appointments
    const overlapConditions = [
      eq(appointments.organizationId, organizationId),
      eq(appointments.doctorId, input.doctorId),
      inArray(appointments.status, ["pending_approval", "scheduled", "arrived", "in_consultation"]),
      lt(appointments.slotStart, parsedEnd),
      gt(sql`COALESCE(${appointments.slotEnd}, ${appointments.slotStart} + INTERVAL '15 minutes')`, parsedStart.toISOString()),
    ];
    if (input.branchId) {
      overlapConditions.push(eq(appointments.branchId, input.branchId));
    }

    const overlapping = await db
      .select({
        appointmentId: appointments.id,
        patientId: appointments.patientId,
        patientName: patients.fullName,
        patientPhone: patients.phoneE164,
        branchId: appointments.branchId,
        slotStart: appointments.slotStart,
        appointmentDate: appointments.appointmentDate,
        timeSlot: appointments.timeSlot,
      })
      .from(appointments)
      .leftJoin(patients, eq(appointments.patientId, patients.id))
      .where(and(...overlapConditions));

    const conflicts: ConflictingAppointment[] = overlapping.map((row) => ({
      appointmentId: row.appointmentId,
      patientId: row.patientId,
      patientName: row.patientName || "Unknown Patient",
      patientPhone: row.patientPhone,
      doctorId: input.doctorId,
      branchId: row.branchId,
      slotStart: row.slotStart,
      appointmentDate: row.appointmentDate,
      timeSlot: row.timeSlot,
    }));

    // If dry run, return conflict report immediately without touching the DB
    if (dryRun) {
      return {
        dryRun: true,
        requiresConfirmation: conflicts.length > 0,
        conflictCount: conflicts.length,
        conflicts,
      };
    }

    const appBaseUrl = env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
    const bookingLink = `${appBaseUrl}/appointments`;

    // dryRun === false: execute insert and notification inside transaction (idempotent against duplicate identical block)
    return await db.transaction(async (tx) => {
      const normalizedBranchId = input.branchId || null;
      const [existingDuplicate] = await tx
        .select()
        .from(doctorSlotBlocks)
        .where(
          and(
            eq(doctorSlotBlocks.organizationId, organizationId),
            eq(doctorSlotBlocks.doctorId, input.doctorId),
            normalizedBranchId
              ? eq(doctorSlotBlocks.branchId, normalizedBranchId)
              : isNull(doctorSlotBlocks.branchId),
            eq(doctorSlotBlocks.startAt, parsedStart),
            eq(doctorSlotBlocks.endAt, parsedEnd)
          )
        )
        .limit(1);

      if (existingDuplicate) {
        return {
          dryRun: false,
          requiresConfirmation: false,
          conflictCount: conflicts.length,
          conflicts,
          block: existingDuplicate,
        };
      }

      const [block] = await tx
        .insert(doctorSlotBlocks)
        .values({
          organizationId,
          doctorId: input.doctorId,
          branchId: normalizedBranchId,
          startAt: parsedStart,
          endAt: parsedEnd,
          reason: input.reason?.trim() || null,
          createdVia: input.createdVia || "WEB",
          createdByUserId: input.createdByUserId || null,
        })
        .returning();

      if (input.notifyAffectedPatients && conflicts.length > 0) {
        const conflictBranchIds = Array.from(
          new Set(conflicts.map((c) => c.branchId).filter((id): id is string => Boolean(id)))
        );
        const branchLookup = new Map<string, { name: string; branchCode: string; phone: string }>();
        if (targetBranch) {
          branchLookup.set(targetBranch.id, targetBranch);
        } else if (conflictBranchIds.length > 0) {
          const brRows = await tx
            .select({
              id: branches.id,
              name: branches.name,
              branchCode: branches.branchCode,
              phone: branches.phone,
            })
            .from(branches)
            .where(and(eq(branches.organizationId, organizationId), inArray(branches.id, conflictBranchIds)));
          for (const br of brRows) {
            branchLookup.set(br.id, br);
          }
        }

        for (const c of conflicts) {
          const brInfo = c.branchId ? branchLookup.get(c.branchId) ?? targetBranch : targetBranch;
          await enqueueWebhookEvent(tx, {
            organizationId,
            eventType: "appointment.reschedule_needed",
            payload: {
              appointmentId: c.appointmentId,
              patientId: c.patientId ?? null,
              patientName: c.patientName,
              recipientPhone: c.patientPhone ?? null,
              doctorId: input.doctorId,
              doctorName: doc.fullName,
              branchId: c.branchId ?? input.branchId ?? null,
              branchName: brInfo?.name ?? null,
              branchCode: brInfo?.branchCode ?? null,
              branchPhone: brInfo?.phone ?? null,
              appointmentDate: c.appointmentDate ?? null,
              timeSlot: c.timeSlot ?? null,
              slotStart: c.slotStart ? c.slotStart.toISOString() : null,
              bookingLink,
              reason: input.reason || "Doctor unavailable",
            },
          });
        }
      }

      return {
        dryRun: false,
        requiresConfirmation: false,
        conflictCount: conflicts.length,
        conflicts,
        block,
      };
    });
  }

  /**
   * Blocks doctor calendar slots for breaks, meetings, or leave (convenience wrapper).
   */
  static async createSlotBlock(
    organizationId: string,
    input: z.infer<typeof createDoctorSlotBlockSchema>,
    createdByUserId?: string
  ): Promise<DoctorSlotBlockEntity> {
    const result = await this.blockDoctorSlot(organizationId, {
      doctorId: input.doctorId,
      branchId: input.branchId,
      startAt: input.startAt,
      endAt: input.endAt,
      reason: input.reason,
      createdVia: input.createdVia,
      createdByUserId,
      dryRun: false,
    });

    return result.block!;
  }

  /**
   * Removes an existing doctor slot block.
   */
  static async deleteSlotBlock(
    organizationId: string,
    blockId: string
  ): Promise<boolean> {
    const result = await db
      .delete(doctorSlotBlocks)
      .where(and(eq(doctorSlotBlocks.organizationId, organizationId), eq(doctorSlotBlocks.id, blockId)))
      .returning();

    return result.length > 0;
  }

  // =========================================================================
  // Monthly Visit Calendars (Scheduled Visits & 2x/Month Outstation Camps)
  // =========================================================================

  static async listMonthlyVisitCalendars(
    organizationId: string,
    options: {
      doctorId?: string;
      branchId?: string;
      calendarMonth?: string;
      status?: "DRAFT" | "PUBLISHED" | "CANCELLED";
      visitType?: "SCHEDULED_VISIT" | "OUTSTATION";
    } = {}
  ): Promise<MonthlyVisitCalendarEntity[]> {
    const conditions = [eq(monthlyVisitCalendars.organizationId, organizationId)];
    if (options.doctorId) conditions.push(eq(monthlyVisitCalendars.doctorId, options.doctorId));
    if (options.branchId) conditions.push(eq(monthlyVisitCalendars.branchId, options.branchId));
    if (options.calendarMonth) {
      conditions.push(eq(monthlyVisitCalendars.calendarMonth, options.calendarMonth));
    }
    if (options.status) conditions.push(eq(monthlyVisitCalendars.status, options.status));
    if (options.visitType) conditions.push(eq(monthlyVisitCalendars.visitType, options.visitType));

    return db
      .select()
      .from(monthlyVisitCalendars)
      .where(and(...conditions))
      .orderBy(desc(monthlyVisitCalendars.calendarMonth), asc(monthlyVisitCalendars.createdAt));
  }

  static async getMonthlyVisitCalendarById(
    organizationId: string,
    calendarId: string
  ): Promise<MonthlyVisitCalendarEntity | null> {
    const [row] = await db
      .select()
      .from(monthlyVisitCalendars)
      .where(
        and(
          eq(monthlyVisitCalendars.organizationId, organizationId),
          eq(monthlyVisitCalendars.id, calendarId)
        )
      )
      .limit(1);
    return row || null;
  }

  static async upsertMonthlyVisitCalendar(
    organizationId: string,
    input: z.input<typeof upsertMonthlyVisitCalendarSchema> &
      Partial<z.output<typeof upsertMonthlyVisitCalendarSchema>>,
    actorUserId?: string | null
  ): Promise<MonthlyVisitCalendarResult> {
    const [doc] = await db
      .select()
      .from(doctors)
      .where(and(eq(doctors.organizationId, organizationId), eq(doctors.id, input.doctorId)))
      .limit(1);
    if (!doc) {
      throw new ScheduleValidationError("Practitioner does not belong to this clinic.");
    }

    const [branch] = await db
      .select()
      .from(branches)
      .where(and(eq(branches.organizationId, organizationId), eq(branches.id, input.branchId)))
      .limit(1);
    if (!branch) {
      throw new ScheduleValidationError("Branch does not belong to this clinic.");
    }

    const [assignment] = await db
      .select()
      .from(doctorBranchAssignments)
      .where(
        and(
          eq(doctorBranchAssignments.organizationId, organizationId),
          eq(doctorBranchAssignments.doctorId, input.doctorId),
          eq(doctorBranchAssignments.branchId, input.branchId)
        )
      )
      .limit(1);

    if (assignment && (!assignment.isActive || assignment.assignmentMode === "UNAVAILABLE")) {
      throw new ScheduleValidationError(
        `${doc.fullName} is marked UNAVAILABLE at ${branch.name}. Update branch assignment before creating a visit calendar.`
      );
    }

    if (branch.branchType === "OUTSTATION" && input.visitType !== "OUTSTATION") {
      throw new ScheduleValidationError(
        `Branch ${branch.branchCode} is an Outstation branch; visitType must be OUTSTATION.`
      );
    }

    const seenDates = new Set<string>();
    const normalizedDates: MonthlyVisitDateEntry[] = [];
    const operatingHours = branch.operatingHoursJson as OperatingHoursMap | null | undefined;

    for (const entry of input.visitDates) {
      if (!isValidCalendarDate(entry.date)) {
        throw new ScheduleValidationError(`Invalid calendar date '${entry.date}'.`);
      }
      if (!entry.date.startsWith(`${input.calendarMonth}-`)) {
        throw new ScheduleValidationError(
          `Visit date '${entry.date}' does not belong to calendar month '${input.calendarMonth}'.`
        );
      }
      if (seenDates.has(entry.date)) {
        throw new ScheduleValidationError(`Duplicate visit date '${entry.date}' in calendar.`);
      }
      seenDates.add(entry.date);

      const dow = getDayOfWeekFromDateString(entry.date);
      const dayHours = operatingHours?.[DAY_KEYS[dow]];
      if (dayHours && dayHours.enabled === false) {
        throw new ScheduleValidationError(
          `Cannot schedule visit on ${entry.date}: ${branch.name} is closed on ${DAY_KEYS[dow]}.`
        );
      }

      const defaultStart = dayHours?.start || "09:30";
      const defaultEnd = dayHours?.end || "19:00";
      const startTime = entry.startTime || defaultStart;
      const endTime = entry.endTime || defaultEnd;
      if (startTime >= endTime) {
        throw new ScheduleValidationError(
          `Visit date ${entry.date}: startTime (${startTime}) must be before endTime (${endTime}).`
        );
      }

      normalizedDates.push({
        date: entry.date,
        startTime,
        endTime,
        slotDurationMins: entry.slotDurationMins ?? 15,
        status: entry.status ?? "ACTIVE",
        cancellationReason: entry.cancellationReason ?? null,
        cancelledAt: entry.cancelledAt ?? null,
        notes: entry.notes ?? null,
      });
    }

    normalizedDates.sort((a, b) => a.date.localeCompare(b.date));

    const activeDates = normalizedDates.filter((d) => d.status === "ACTIVE");
    if (
      input.visitType === "OUTSTATION" &&
      branch.visitsPerMonth &&
      activeDates.length > branch.visitsPerMonth
    ) {
      throw new ScheduleValidationError(
        `${branch.name} is capped at ${branch.visitsPerMonth} visits per month (received ${activeDates.length} active dates).`,
        "VISITS_PER_MONTH_EXCEEDED"
      );
    }

    const shouldPublish = Boolean(input.publish);
    const publishedAt = shouldPublish
      ? input.publishedAt
        ? new Date(input.publishedAt)
        : new Date()
      : null;

    const targetPublishDate = `${input.calendarMonth}-01`;
    const timeZone = branch.timezone || "Asia/Kolkata";
    const isPublishedOnTime = publishedAt
      ? getLocalDateString(timeZone, publishedAt) <= targetPublishDate
      : false;

    const now = new Date();
    const [existing] = await db
      .select()
      .from(monthlyVisitCalendars)
      .where(
        and(
          eq(monthlyVisitCalendars.organizationId, organizationId),
          eq(monthlyVisitCalendars.doctorId, input.doctorId),
          eq(monthlyVisitCalendars.branchId, input.branchId),
          eq(monthlyVisitCalendars.calendarMonth, input.calendarMonth)
        )
      )
      .limit(1);

    let saved: MonthlyVisitCalendarEntity;
    if (existing) {
      const nextStatus = shouldPublish
        ? "PUBLISHED"
        : existing.status === "CANCELLED"
        ? "DRAFT"
        : existing.status;

      const [updated] = await db
        .update(monthlyVisitCalendars)
        .set({
          visitType: input.visitType,
          visitDatesJson: normalizedDates,
          status: nextStatus,
          publishedAt: shouldPublish ? existing.publishedAt ?? publishedAt : existing.publishedAt,
          publishedByUserId: shouldPublish
            ? existing.publishedByUserId ?? actorUserId ?? null
            : existing.publishedByUserId,
          cancelledAt: nextStatus === "PUBLISHED" ? null : existing.cancelledAt,
          cancellationReason: nextStatus === "PUBLISHED" ? null : existing.cancellationReason,
          notes: input.notes !== undefined ? input.notes?.trim() || null : existing.notes,
          updatedAt: now,
        })
        .where(eq(monthlyVisitCalendars.id, existing.id))
        .returning();
      saved = updated;
    } else {
      const [created] = await db
        .insert(monthlyVisitCalendars)
        .values({
          organizationId,
          doctorId: input.doctorId,
          branchId: input.branchId,
          calendarMonth: input.calendarMonth,
          visitType: input.visitType,
          visitDatesJson: normalizedDates,
          status: shouldPublish ? "PUBLISHED" : "DRAFT",
          publishedAt,
          publishedByUserId: shouldPublish ? actorUserId ?? null : null,
          notes: input.notes?.trim() || null,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      saved = created;
    }

    return {
      calendar: saved,
      isPublishedOnTime: saved.publishedAt
        ? getLocalDateString(timeZone, saved.publishedAt) <= targetPublishDate
        : isPublishedOnTime,
      targetPublishDate,
    };
  }

  static async publishMonthlyVisitCalendar(
    organizationId: string,
    calendarId: string,
    actorUserId?: string | null,
    publishedAtOverride?: Date
  ): Promise<MonthlyVisitCalendarResult | null> {
    const existing = await this.getMonthlyVisitCalendarById(organizationId, calendarId);
    if (!existing) return null;

    const [branch] = await db
      .select({ timezone: branches.timezone, branchCode: branches.branchCode, name: branches.name })
      .from(branches)
      .where(and(eq(branches.organizationId, organizationId), eq(branches.id, existing.branchId)))
      .limit(1);

    const activeDates = (existing.visitDatesJson || []).filter((d) => d.status === "ACTIVE");
    if (activeDates.length === 0) {
      throw new ScheduleValidationError("Cannot publish a monthly calendar with zero active visit dates.");
    }

    const publishedAt = publishedAtOverride ?? new Date();
    const timeZone = branch?.timezone || "Asia/Kolkata";
    const targetPublishDate = `${existing.calendarMonth}-01`;
    const isPublishedOnTime = getLocalDateString(timeZone, publishedAt) <= targetPublishDate;

    const calendar = await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(monthlyVisitCalendars)
        .set({
          status: "PUBLISHED",
          publishedAt,
          publishedByUserId: actorUserId ?? null,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(monthlyVisitCalendars.organizationId, organizationId),
            eq(monthlyVisitCalendars.id, calendarId)
          )
        )
        .returning();

      await enqueueWebhookEvent(tx, {
        organizationId,
        eventType: "visit_calendar.published",
        payload: {
          calendarId: updated.id,
          doctorId: updated.doctorId,
          branchId: updated.branchId,
          branchCode: branch?.branchCode ?? null,
          calendarMonth: updated.calendarMonth,
          visitType: updated.visitType,
          visitDates: activeDates.map((d) => d.date),
          publishedAt: publishedAt.toISOString(),
          isPublishedOnTime,
        },
      });

      return updated;
    });

    return {
      calendar,
      isPublishedOnTime,
      targetPublishDate,
    };
  }

  /**
   * Cancels either a specific visit date or the entire monthly visit calendar.
   * Automatically notifies affected booked patients within 30 minutes via webhook_outbox
   * with alternate visit/branch options.
   */
  static async cancelMonthlyVisit(
    organizationId: string,
    input: z.infer<typeof cancelMonthlyVisitSchema>,
    cancelledByUserId?: string | null
  ): Promise<CancelMonthlyVisitResult | null> {
    const existing = await this.getMonthlyVisitCalendarById(organizationId, input.id);
    if (!existing) return null;

    const currentDates = [...(existing.visitDatesJson || [])];
    let targetDates: string[] = [];

    if (input.visitDate) {
      const targetEntry = currentDates.find((d) => d.date === input.visitDate);
      if (!targetEntry) {
        throw new ScheduleValidationError(
          `Visit date '${input.visitDate}' does not exist in calendar ${existing.calendarMonth}.`
        );
      }
      if (targetEntry.status === "CANCELLED") {
        throw new ScheduleValidationError(
          `Visit date '${input.visitDate}' is already cancelled.`
        );
      }
      targetDates = [input.visitDate];
    } else {
      targetDates = currentDates.filter((d) => d.status === "ACTIVE").map((d) => d.date);
      if (targetDates.length === 0 && existing.status === "CANCELLED") {
        throw new ScheduleValidationError("This monthly visit calendar is already cancelled.");
      }
    }

    const now = new Date();
    const notifyByDeadlineAt = new Date(now.getTime() + 30 * 60 * 1000).toISOString();

    const updatedDates: MonthlyVisitDateEntry[] = currentDates.map((entry) => {
      if (targetDates.includes(entry.date)) {
        return {
          ...entry,
          status: "CANCELLED",
          cancellationReason: input.reason.trim(),
          cancelledAt: now.toISOString(),
        };
      }
      return entry;
    });

    const remainingActiveDates = updatedDates.filter((d) => d.status === "ACTIVE");
    const wholeCalendarCancelled = !input.visitDate || remainingActiveDates.length === 0;

    // Build alternate options (other active visit dates at this branch + doctor's other primary branches)
    const [currentBranch] = await db
      .select()
      .from(branches)
      .where(and(eq(branches.organizationId, organizationId), eq(branches.id, existing.branchId)))
      .limit(1);

    const timeZone = currentBranch?.timezone || "Asia/Kolkata";
    const todayLocal = getLocalDateString(timeZone, now);

    const alternateOptions: AlternateVisitOption[] = [];
    for (const d of remainingActiveDates) {
      if (d.date >= todayLocal && currentBranch) {
        alternateOptions.push({
          type: "SAME_BRANCH_DATE",
          branchId: currentBranch.id,
          branchName: currentBranch.name,
          branchCode: currentBranch.branchCode,
          date: d.date,
          note: `Next scheduled visit at ${currentBranch.name} on ${d.date}`,
        });
      }
    }

    if (input.alternateDates) {
      for (const altDate of input.alternateDates) {
        if (!targetDates.includes(altDate) && currentBranch) {
          alternateOptions.push({
            type: "SAME_BRANCH_DATE",
            branchId: currentBranch.id,
            branchName: currentBranch.name,
            branchCode: currentBranch.branchCode,
            date: altDate,
            note: `Proposed alternate camp date at ${currentBranch.name} on ${altDate}`,
          });
        }
      }
    }

    // Check next month's published calendar at same branch if still sparse
    const nextMonthCalendars = await db
      .select()
      .from(monthlyVisitCalendars)
      .where(
        and(
          eq(monthlyVisitCalendars.organizationId, organizationId),
          eq(monthlyVisitCalendars.doctorId, existing.doctorId),
          eq(monthlyVisitCalendars.branchId, existing.branchId),
          eq(monthlyVisitCalendars.status, "PUBLISHED"),
          gt(monthlyVisitCalendars.calendarMonth, existing.calendarMonth)
        )
      )
      .orderBy(asc(monthlyVisitCalendars.calendarMonth))
      .limit(2);

    for (const nm of nextMonthCalendars) {
      for (const d of nm.visitDatesJson || []) {
        if (d.status === "ACTIVE" && d.date >= todayLocal && currentBranch) {
          alternateOptions.push({
            type: "SAME_BRANCH_DATE",
            branchId: currentBranch.id,
            branchName: currentBranch.name,
            branchCode: currentBranch.branchCode,
            date: d.date,
            note: `Upcoming published visit at ${currentBranch.name} on ${d.date}`,
          });
        }
      }
    }

    // Also include doctor's active primary clinic branches for tele/in-clinic alternate option
    const otherAssignments = await db
      .select({
        branchId: branches.id,
        branchName: branches.name,
        branchCode: branches.branchCode,
        branchType: branches.branchType,
        assignmentMode: doctorBranchAssignments.assignmentMode,
      })
      .from(doctorBranchAssignments)
      .innerJoin(branches, eq(doctorBranchAssignments.branchId, branches.id))
      .where(
        and(
          eq(doctorBranchAssignments.organizationId, organizationId),
          eq(doctorBranchAssignments.doctorId, existing.doctorId),
          eq(doctorBranchAssignments.isActive, true),
          eq(branches.isActive, true)
        )
      );

    for (const oa of otherAssignments) {
      if (oa.branchId !== existing.branchId && oa.assignmentMode !== "UNAVAILABLE" && oa.branchType === "PRIMARY") {
        alternateOptions.push({
          type: "ALTERNATE_BRANCH",
          branchId: oa.branchId,
          branchName: oa.branchName,
          branchCode: oa.branchCode,
          note: `Consult at ${oa.branchName} (${oa.branchCode}) or request video follow-up`,
        });
      }
    }

    return await db.transaction(async (tx) => {
      const [updatedCalendar] = await tx
        .update(monthlyVisitCalendars)
        .set({
          visitDatesJson: updatedDates,
          status: wholeCalendarCancelled ? "CANCELLED" : existing.status,
          cancelledAt: wholeCalendarCancelled ? now : existing.cancelledAt,
          cancelledByUserId: wholeCalendarCancelled
            ? cancelledByUserId ?? null
            : existing.cancelledByUserId,
          cancellationReason: wholeCalendarCancelled
            ? input.reason.trim()
            : existing.cancellationReason,
          updatedAt: now,
        })
        .where(
          and(
            eq(monthlyVisitCalendars.organizationId, organizationId),
            eq(monthlyVisitCalendars.id, existing.id)
          )
        )
        .returning();

      let affected: ConflictingAppointment[] = [];
      if (targetDates.length > 0) {
        const overlapping = await tx
          .select({
            appointmentId: appointments.id,
            patientId: appointments.patientId,
            patientName: patients.fullName,
            patientPhone: patients.phoneE164,
            doctorId: appointments.doctorId,
            branchId: appointments.branchId,
            slotStart: appointments.slotStart,
            appointmentDate: appointments.appointmentDate,
            timeSlot: appointments.timeSlot,
          })
          .from(appointments)
          .leftJoin(patients, eq(appointments.patientId, patients.id))
          .where(
            and(
              eq(appointments.organizationId, organizationId),
              eq(appointments.doctorId, existing.doctorId),
              eq(appointments.branchId, existing.branchId),
              inArray(appointments.appointmentDate, targetDates),
              inArray(appointments.status, [
                "pending_approval",
                "scheduled",
                "arrived",
                "in_consultation",
              ])
            )
          );

        affected = overlapping.map((row) => ({
          appointmentId: row.appointmentId,
          patientId: row.patientId,
          patientName: row.patientName || "Unknown Patient",
          patientPhone: row.patientPhone,
          doctorId: row.doctorId,
          branchId: row.branchId,
          slotStart: row.slotStart,
          appointmentDate: row.appointmentDate,
          timeSlot: row.timeSlot,
        }));

        if (affected.length > 0) {
          await tx
            .update(appointments)
            .set({
              status: "cancelled",
              cancellationReason: `Visit cancelled: ${input.reason.trim()}`,
              updatedAt: now,
            })
            .where(
              and(
                eq(appointments.organizationId, organizationId),
                inArray(
                  appointments.id,
                  affected.map((a) => a.appointmentId)
                )
              )
            );
        }
      }

      await enqueueWebhookEvent(tx, {
        organizationId,
        eventType: "visit_calendar.visit_cancelled",
        payload: {
          calendarId: updatedCalendar.id,
          doctorId: existing.doctorId,
          branchId: existing.branchId,
          branchCode: currentBranch?.branchCode ?? null,
          visitType: existing.visitType,
          cancelledDates: targetDates,
          reason: input.reason.trim(),
          affectedAppointmentsCount: affected.length,
          slaMinutes: 30,
          notifyByDeadlineAt,
          alternateOptions,
        },
      });

      const [doctorRow] = await tx
        .select({ fullName: doctors.fullName })
        .from(doctors)
        .where(eq(doctors.id, existing.doctorId))
        .limit(1);

      const bookingLink = `${env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}/appointments`;

      for (const apt of affected) {
        await enqueueWebhookEvent(tx, {
          organizationId,
          eventType: "appointment.reschedule_needed",
          payload: {
            appointmentId: apt.appointmentId,
            patientId: apt.patientId ?? null,
            patientName: apt.patientName,
            recipientPhone: apt.patientPhone ?? null,
            doctorId: existing.doctorId,
            doctorName: doctorRow?.fullName ?? null,
            branchId: existing.branchId,
            branchName: currentBranch?.name ?? null,
            branchCode: currentBranch?.branchCode ?? null,
            branchPhone: currentBranch?.phone ?? null,
            appointmentDate: apt.appointmentDate ?? null,
            timeSlot: apt.timeSlot ?? null,
            slotStart: apt.slotStart ? apt.slotStart.toISOString() : null,
            bookingLink,
            reason: `Outstation/Scheduled visit cancelled: ${input.reason.trim()}`,
            slaMinutes: 30,
            notifyByDeadlineAt,
            alternateOptions,
          },
        });
      }

      return {
        calendar: updatedCalendar,
        cancelledDates: targetDates,
        affectedAppointmentsCount: affected.length,
        affectedAppointments: affected,
        alternateOptions,
        notifyByDeadlineAt,
      };
    });
  }

  static async deleteMonthlyVisitCalendar(
    organizationId: string,
    calendarId: string
  ): Promise<boolean> {
    const existing = await this.getMonthlyVisitCalendarById(organizationId, calendarId);
    if (!existing) return false;
    if (existing.status === "PUBLISHED") {
      throw new ScheduleValidationError(
        "Published calendars cannot be hard-deleted; cancel the visit dates instead so booked patients are notified."
      );
    }
    const deleted = await db
      .delete(monthlyVisitCalendars)
      .where(
        and(
          eq(monthlyVisitCalendars.organizationId, organizationId),
          eq(monthlyVisitCalendars.id, calendarId)
        )
      )
      .returning();
    return deleted.length > 0;
  }

  // =========================================================================
  // Clinic Holidays & Branch Closures (7-Day Rule + Emergency 30-Min Alert)
  // =========================================================================

  static async listHolidays(
    organizationId: string,
    options: {
      branchId?: string;
      fromDate?: string;
      toDate?: string;
      holidayType?: "NATIONAL_PUBLIC" | "BRANCH_CLOSURE" | "EMERGENCY_CLOSURE";
      includeInactive?: boolean;
    } = {}
  ): Promise<ClinicHolidayEntity[]> {
    const conditions = [eq(clinicHolidays.organizationId, organizationId)];
    if (!options.includeInactive) {
      conditions.push(eq(clinicHolidays.isActive, true));
    }
    if (options.branchId) {
      conditions.push(
        or(eq(clinicHolidays.branchId, options.branchId), isNull(clinicHolidays.branchId))!
      );
    }
    if (options.fromDate) {
      conditions.push(gte(clinicHolidays.holidayDate, options.fromDate));
    }
    if (options.toDate) {
      conditions.push(lte(clinicHolidays.holidayDate, options.toDate));
    }
    if (options.holidayType) {
      conditions.push(eq(clinicHolidays.holidayType, options.holidayType));
    }

    return db
      .select()
      .from(clinicHolidays)
      .where(and(...conditions))
      .orderBy(asc(clinicHolidays.holidayDate), asc(clinicHolidays.createdAt));
  }

  static async getHolidayById(
    organizationId: string,
    holidayId: string
  ): Promise<ClinicHolidayEntity | null> {
    const [row] = await db
      .select()
      .from(clinicHolidays)
      .where(
        and(
          eq(clinicHolidays.organizationId, organizationId),
          eq(clinicHolidays.id, holidayId)
        )
      )
      .limit(1);
    return row || null;
  }

  static async createHoliday(
    organizationId: string,
    input: z.input<typeof createClinicHolidaySchema> &
      Partial<z.output<typeof createClinicHolidaySchema>>,
    actorUserId?: string | null,
    nowOverride?: Date
  ): Promise<CreateHolidayResult> {
    if (!isValidCalendarDate(input.holidayDate)) {
      throw new ScheduleValidationError(`Invalid holiday date '${input.holidayDate}'.`);
    }

    let timeZone = "Asia/Kolkata";
    let branchName: string | null = null;
    if (input.branchId) {
      const [br] = await db
        .select()
        .from(branches)
        .where(and(eq(branches.organizationId, organizationId), eq(branches.id, input.branchId)))
        .limit(1);
      if (!br) {
        throw new ScheduleValidationError("Selected branch does not belong to this clinic.");
      }
      timeZone = br.timezone || timeZone;
      branchName = br.name;
    } else {
      const [profile] = await db
        .select({ timezone: clinicProfiles.timezone })
        .from(clinicProfiles)
        .where(eq(clinicProfiles.organizationId, organizationId))
        .limit(1);
      if (profile?.timezone) timeZone = profile.timezone;
    }

    const now = nowOverride ?? new Date();
    const todayLocal = getLocalDateString(timeZone, now);
    const daysAhead = diffCalendarDays(todayLocal, input.holidayDate);

    if (daysAhead < 0) {
      throw new ScheduleValidationError(
        `Cannot register a holiday or closure for a past date (${input.holidayDate}).`
      );
    }

    const isEmergency = Boolean(input.isEmergency || input.holidayType === "EMERGENCY_CLOSURE");
    const effectiveHolidayType: "NATIONAL_PUBLIC" | "BRANCH_CLOSURE" | "EMERGENCY_CLOSURE" =
      isEmergency && (input.holidayType ?? "BRANCH_CLOSURE") === "BRANCH_CLOSURE"
        ? "EMERGENCY_CLOSURE"
        : (input.holidayType ?? (isEmergency ? "EMERGENCY_CLOSURE" : "BRANCH_CLOSURE"));

    if (effectiveHolidayType === "BRANCH_CLOSURE" && !isEmergency && daysAhead < 7) {
      throw new ScheduleValidationError(
        `Branch-specific closures must be entered at least 7 days in advance (${input.holidayDate} is only ${daysAhead} day(s) ahead). Use Emergency Closure for same-day or short-notice closures.`,
        "CLOSURE_ADVANCE_NOTICE_REQUIRED"
      );
    }

    // Query existing active appointments on holidayDate (filtered by branchId if branch-scoped)
    const aptConditions = [
      eq(appointments.organizationId, organizationId),
      eq(appointments.appointmentDate, input.holidayDate),
      inArray(appointments.status, [
        "pending_approval",
        "scheduled",
        "arrived",
        "in_consultation",
      ]),
    ];
    if (input.branchId) {
      aptConditions.push(eq(appointments.branchId, input.branchId));
    }

    const overlapping = await db
      .select({
        appointmentId: appointments.id,
        patientId: appointments.patientId,
        patientName: patients.fullName,
        patientPhone: patients.phoneE164,
        doctorId: appointments.doctorId,
        branchId: appointments.branchId,
        slotStart: appointments.slotStart,
        appointmentDate: appointments.appointmentDate,
        timeSlot: appointments.timeSlot,
      })
      .from(appointments)
      .leftJoin(patients, eq(appointments.patientId, patients.id))
      .where(and(...aptConditions));

    const affectedAppointments: ConflictingAppointment[] = overlapping.map((row) => ({
      appointmentId: row.appointmentId,
      patientId: row.patientId,
      patientName: row.patientName || "Unknown Patient",
      patientPhone: row.patientPhone,
      doctorId: row.doctorId,
      branchId: row.branchId,
      slotStart: row.slotStart,
      appointmentDate: row.appointmentDate,
      timeSlot: row.timeSlot,
    }));

    if (input.dryRun) {
      return {
        dryRun: true,
        requiresConfirmation: affectedAppointments.length > 0,
        affectedAppointmentsCount: affectedAppointments.length,
        affectedAppointments,
      };
    }

    // Check duplicate active holiday
    const dupConditions = [
      eq(clinicHolidays.organizationId, organizationId),
      eq(clinicHolidays.holidayDate, input.holidayDate),
      eq(clinicHolidays.isActive, true),
    ];
    if (input.branchId) {
      dupConditions.push(eq(clinicHolidays.branchId, input.branchId));
    } else {
      dupConditions.push(isNull(clinicHolidays.branchId));
    }
    const [existingDup] = await db
      .select({ id: clinicHolidays.id })
      .from(clinicHolidays)
      .where(and(...dupConditions))
      .limit(1);

    if (existingDup) {
      throw new ScheduleConflictError(
        `An active holiday or closure already exists on ${input.holidayDate} for this scope.`
      );
    }

    const notifyByDeadlineAt = new Date(now.getTime() + 30 * 60 * 1000).toISOString();

    const holiday = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(clinicHolidays)
        .values({
          organizationId,
          branchId: input.branchId || null,
          holidayDate: input.holidayDate,
          name: input.name.trim(),
          holidayType: effectiveHolidayType,
          isEmergency,
          reason: input.reason?.trim() || null,
          isActive: true,
          createdByUserId: actorUserId || null,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      if (isEmergency || affectedAppointments.length > 0) {
        await enqueueWebhookEvent(tx, {
          organizationId,
          eventType: isEmergency ? "branch.emergency_closure" : "branch.closure_alert",
          payload: {
            holidayId: created.id,
            branchId: created.branchId,
            branchName,
            holidayDate: created.holidayDate,
            name: created.name,
            holidayType: created.holidayType,
            isEmergency,
            reason: created.reason || created.name,
            affectedAppointmentsCount: affectedAppointments.length,
            slaMinutes: 30,
            notifyByDeadlineAt,
          },
        });

        const affBranchIds = Array.from(
          new Set(
            affectedAppointments.map((a) => a.branchId).filter((id): id is string => Boolean(id))
          )
        );
        const affDoctorIds = Array.from(
          new Set(
            affectedAppointments.map((a) => a.doctorId).filter((id): id is string => Boolean(id))
          )
        );

        const branchLookup = new Map<string, { name: string; branchCode: string; phone: string }>();
        if (affBranchIds.length > 0) {
          const brRows = await tx
            .select({
              id: branches.id,
              name: branches.name,
              branchCode: branches.branchCode,
              phone: branches.phone,
            })
            .from(branches)
            .where(and(eq(branches.organizationId, organizationId), inArray(branches.id, affBranchIds)));
          for (const br of brRows) {
            branchLookup.set(br.id, br);
          }
        }

        const doctorLookup = new Map<string, string>();
        if (affDoctorIds.length > 0) {
          const docRows = await tx
            .select({ id: doctors.id, fullName: doctors.fullName })
            .from(doctors)
            .where(and(eq(doctors.organizationId, organizationId), inArray(doctors.id, affDoctorIds)));
          for (const d of docRows) {
            doctorLookup.set(d.id, d.fullName);
          }
        }

        const bookingLink = `${env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}/appointments`;

        for (const apt of affectedAppointments) {
          const brInfo = apt.branchId ? branchLookup.get(apt.branchId) : undefined;
          await enqueueWebhookEvent(tx, {
            organizationId,
            eventType: "appointment.reschedule_needed",
            payload: {
              appointmentId: apt.appointmentId,
              patientId: apt.patientId ?? null,
              patientName: apt.patientName,
              recipientPhone: apt.patientPhone ?? null,
              doctorId: apt.doctorId ?? null,
              doctorName: apt.doctorId ? doctorLookup.get(apt.doctorId) ?? null : null,
              branchId: apt.branchId ?? null,
              branchName: brInfo?.name ?? branchName,
              branchCode: brInfo?.branchCode ?? null,
              branchPhone: brInfo?.phone ?? null,
              appointmentDate: apt.appointmentDate ?? null,
              timeSlot: apt.timeSlot ?? null,
              slotStart: apt.slotStart ? apt.slotStart.toISOString() : null,
              bookingLink,
              reason: `${isEmergency ? "Emergency Branch Closure" : "Branch Holiday/Closure"}: ${created.name}`,
              slaMinutes: 30,
              notifyByDeadlineAt,
            },
          });
        }
      }

      return created;
    });

    return {
      dryRun: false,
      requiresConfirmation: false,
      affectedAppointmentsCount: affectedAppointments.length,
      affectedAppointments,
      holiday,
      notifyByDeadlineAt:
        isEmergency || affectedAppointments.length > 0 ? notifyByDeadlineAt : undefined,
    };
  }

  static async deleteHoliday(organizationId: string, holidayId: string): Promise<boolean> {
    const [deactivated] = await db
      .update(clinicHolidays)
      .set({ isActive: false, updatedAt: new Date() })
      .where(
        and(
          eq(clinicHolidays.organizationId, organizationId),
          eq(clinicHolidays.id, holidayId),
          eq(clinicHolidays.isActive, true)
        )
      )
      .returning();

    return Boolean(deactivated);
  }
}
