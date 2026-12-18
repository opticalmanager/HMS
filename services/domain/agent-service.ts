import "server-only";
import { eq, and, or, asc, desc, gte, lte, lt, gt, ilike, inArray, isNull } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { appointments } from "@/db/schema/appointments";
import { patients } from "@/db/schema/patients";
import { branches, type OperatingHoursMap } from "@/db/schema/branches";
import { doctorBranchAssignments } from "@/db/schema/doctors";
import {
  doctorSchedules,
  doctorSlotBlocks,
  monthlyVisitCalendars,
  clinicHolidays,
} from "@/db/schema/schedules";
import {
  AppointmentDomainService,
  SlotConflictError,
  SlotBlockedError,
  SchedulingRuleError,
  localToUtc,
} from "./appointment-service";
import {
  ScheduleService,
  isValidCalendarDate,
  getLocalDateString,
  getDayOfWeekFromDateString,
} from "./schedule-service";
import { PatientDomainService, PatientDomainError } from "./patient-service";
import { normalizePhoneE164 } from "@/lib/phone";
import {
  type DoctorAgentContext,
  AgentConflictError,
  AgentInvalidSlotError,
  AgentNotFoundError,
  AgentScopeError,
  maskPhoneForAgent,
} from "@/lib/agent-auth";

const DAY_KEYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

export interface AgentSlotItem {
  time: string;
  available: boolean;
  reason?: "booked" | "blocked" | "closed" | "past";
}

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

function formatMinutes(totalMins: number): string {
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

interface DoctorDateScheduleContext {
  branchId: string | null;
  branchName: string | null;
  branchCode: string | null;
  timezone: string;
  isClosed: boolean;
  windows: Array<{ startTime: string; endTime: string; slotDurationMins: number }>;
}

async function resolveDoctorDateContext(
  auth: DoctorAgentContext,
  dateStr: string
): Promise<DoctorDateScheduleContext> {
  const dayOfWeek = getDayOfWeekFromDateString(dateStr);
  const calendarMonth = dateStr.slice(0, 7);

  const [allCalendars, allSchedules, allAssignments, clinicBranches] = await Promise.all([
    db
      .select()
      .from(monthlyVisitCalendars)
      .where(
        and(
          eq(monthlyVisitCalendars.organizationId, auth.clinicId),
          eq(monthlyVisitCalendars.doctorId, auth.doctorId),
          eq(monthlyVisitCalendars.calendarMonth, calendarMonth),
          eq(monthlyVisitCalendars.status, "PUBLISHED")
        )
      ),
    db
      .select()
      .from(doctorSchedules)
      .where(
        and(
          eq(doctorSchedules.organizationId, auth.clinicId),
          eq(doctorSchedules.doctorId, auth.doctorId),
          eq(doctorSchedules.dayOfWeek, dayOfWeek),
          eq(doctorSchedules.isActive, true)
        )
      )
      .orderBy(asc(doctorSchedules.startTime)),
    db
      .select()
      .from(doctorBranchAssignments)
      .where(
        and(
          eq(doctorBranchAssignments.organizationId, auth.clinicId),
          eq(doctorBranchAssignments.doctorId, auth.doctorId),
          eq(doctorBranchAssignments.isActive, true)
        )
      ),
    db
      .select()
      .from(branches)
      .where(and(eq(branches.organizationId, auth.clinicId), eq(branches.isActive, true)))
      .orderBy(asc(branches.createdAt)),
  ]);

  const branchMap = new Map(clinicBranches.map((b) => [b.id, b]));
  const assignMap = new Map(allAssignments.map((a) => [a.branchId, a]));

  // 1. Check published monthly visit calendars (Dr. Rajeev Noida/Lajpat/Patna/Jamshedpur)
  const calendarMatches: Array<{
    branchId: string;
    startTime: string;
    endTime: string;
    slotDurationMins: number;
  }> = [];

  for (const cal of allCalendars) {
    const activeEntry = (cal.visitDatesJson || []).find(
      (d) => d.date === dateStr && d.status === "ACTIVE"
    );
    if (activeEntry && branchMap.has(cal.branchId)) {
      const branchSchedDur =
        allSchedules.find((s) => s.branchId === cal.branchId && s.slotDurationMins > 0)
          ?.slotDurationMins || 15;
      if (Array.isArray(activeEntry.shifts) && activeEntry.shifts.length > 0) {
        for (const sh of activeEntry.shifts) {
          calendarMatches.push({
            branchId: cal.branchId,
            startTime: sh.startTime,
            endTime: sh.endTime,
            slotDurationMins: sh.slotDurationMins || activeEntry.slotDurationMins || branchSchedDur,
          });
        }
      } else {
        calendarMatches.push({
          branchId: cal.branchId,
          startTime: activeEntry.startTime || "09:30",
          endTime: activeEntry.endTime || "19:00",
          slotDurationMins: activeEntry.slotDurationMins || branchSchedDur,
        });
      }
    }
  }

  let selectedBranchId: string | null = auth.branchId;
  let windows: Array<{ startTime: string; endTime: string; slotDurationMins: number }> = [];

  if (calendarMatches.length > 0) {
    const preferred =
      calendarMatches.find((m) => m.branchId === auth.branchId) || calendarMatches[0];
    selectedBranchId = preferred.branchId;
    windows = calendarMatches
      .filter((m) => m.branchId === selectedBranchId)
      .map((m) => ({
        startTime: m.startTime,
        endTime: m.endTime,
        slotDurationMins: m.slotDurationMins,
      }));
  } else {
    // 2. Recurring weekly doctor_schedules excluding UNAVAILABLE / uncalendarized SCHEDULED_VISITS / OUTSTATION
    const eligibleSchedules = allSchedules.filter((s) => {
      if (!s.branchId) return true;
      if (!branchMap.has(s.branchId)) return false;
      const assign = assignMap.get(s.branchId);
      if (!assign) return true;
      if (assign.assignmentMode === "UNAVAILABLE") return false;
      if (
        assign.assignmentMode === "OUTSTATION" ||
        assign.assignmentMode === "SCHEDULED_VISITS"
      ) {
        return false;
      }
      return true;
    });

    if (eligibleSchedules.length > 0) {
      const preferredSched =
        eligibleSchedules.find((s) => s.branchId === auth.branchId) ||
        eligibleSchedules.find((s) => Boolean(s.branchId)) ||
        eligibleSchedules[0];

      selectedBranchId = preferredSched.branchId || auth.branchId;
      windows = eligibleSchedules
        .filter((s) => (s.branchId || auth.branchId) === selectedBranchId)
        .map((s) => ({
          startTime: s.startTime,
          endTime: s.endTime,
          slotDurationMins: s.slotDurationMins,
        }));
    }
  }

  const branchRow = selectedBranchId ? branchMap.get(selectedBranchId) || null : null;
  const timezone = branchRow?.timezone || auth.timezone;

  // Check holidays & Sunday/operating hours closures
  const holidayConditions = [
    eq(clinicHolidays.organizationId, auth.clinicId),
    eq(clinicHolidays.holidayDate, dateStr),
    eq(clinicHolidays.isActive, true),
  ];
  if (selectedBranchId) {
    holidayConditions.push(
      or(eq(clinicHolidays.branchId, selectedBranchId), isNull(clinicHolidays.branchId))!
    );
  } else {
    holidayConditions.push(isNull(clinicHolidays.branchId));
  }

  const [holiday] = await db
    .select({ id: clinicHolidays.id })
    .from(clinicHolidays)
    .where(and(...holidayConditions))
    .limit(1);

  const dayKey = DAY_KEYS[dayOfWeek];
  const hours = branchRow?.operatingHoursJson as OperatingHoursMap | undefined;
  const dayHours = hours?.[dayKey];
  const isClosedDay =
    Boolean(holiday) ||
    dayOfWeek === 0 ||
    Boolean(dayHours && dayHours.enabled === false);

  return {
    branchId: branchRow?.id ?? selectedBranchId,
    branchName: branchRow?.name ?? auth.branchName,
    branchCode: branchRow?.branchCode ?? auth.branchCode,
    timezone,
    isClosed: isClosedDay,
    windows,
  };
}

export class DoctorAgentService {
  static async getMe(auth: DoctorAgentContext) {
    return {
      doctorId: auth.doctorId,
      fullName: auth.fullName,
      specialty: auth.specialty,
      branchName: auth.branchName,
      branchCode: auth.branchCode,
      clinicName: auth.clinicName,
      timezone: auth.timezone,
    };
  }

  static async getAppointments(
    auth: DoctorAgentContext,
    options: { from?: string | null; to?: string | null; status?: string | null } = {}
  ) {
    const today = getLocalDateString(auth.timezone);
    const fromDate = options.from?.trim() || today;
    const toDate = options.to?.trim() || fromDate;

    if (!isValidCalendarDate(fromDate) || !isValidCalendarDate(toDate)) {
      throw new AgentInvalidSlotError("from and to must be valid YYYY-MM-DD dates.");
    }
    if (fromDate > toDate) {
      throw new AgentInvalidSlotError("from date must be on or before to date.");
    }

    const validStatuses = new Set([
      "pending_approval",
      "scheduled",
      "arrived",
      "in_consultation",
      "completed",
      "cancelled",
      "no_show",
    ]);

    let targetStatuses: Array<
      | "pending_approval"
      | "scheduled"
      | "arrived"
      | "in_consultation"
      | "completed"
      | "cancelled"
      | "no_show"
    > = ["pending_approval", "scheduled"];

    if (options.status && options.status.trim()) {
      const requested = options.status
        .split(",")
        .map((s) => s.trim())
        .filter((s) => validStatuses.has(s));
      if (requested.length === 0) {
        throw new AgentInvalidSlotError("Invalid appointment status filter.");
      }
      targetStatuses = requested as typeof targetStatuses;
    }

    const rows = await db
      .select({
        id: appointments.id,
        patientName: patients.fullName,
        patientPhone: patients.phoneE164,
        patientRawPhone: patients.phone,
        date: appointments.appointmentDate,
        time: appointments.timeSlot,
        status: appointments.status,
        tokenNumber: appointments.tokenNumber,
        department: appointments.department,
        chiefComplaints: appointments.chiefComplaints,
        consultationNotes: appointments.consultationNotes,
      })
      .from(appointments)
      .innerJoin(patients, eq(appointments.patientId, patients.id))
      .where(
        and(
          eq(appointments.organizationId, auth.clinicId),
          eq(appointments.doctorId, auth.doctorId),
          gte(appointments.appointmentDate, fromDate),
          lte(appointments.appointmentDate, toDate),
          inArray(appointments.status, targetStatuses)
        )
      )
      .orderBy(asc(appointments.appointmentDate), asc(appointments.timeSlot));

    return {
      count: rows.length,
      appointments: rows.map((r) => ({
        id: r.id,
        patientName: r.patientName,
        patientPhone: maskPhoneForAgent(r.patientPhone || r.patientRawPhone) || "",
        date: r.date,
        time: r.time,
        status: r.status,
        tokenNumber: r.tokenNumber,
        department: r.department,
        notes: r.chiefComplaints || r.consultationNotes || "",
      })),
    };
  }

  static async getSlots(
    auth: DoctorAgentContext,
    dateInput?: string | null,
    now = new Date()
  ): Promise<{ date: string; slots: AgentSlotItem[]; _context?: DoctorDateScheduleContext }> {
    const dateStr = dateInput?.trim() || getLocalDateString(auth.timezone, now);
    if (!isValidCalendarDate(dateStr)) {
      throw new AgentInvalidSlotError("date must be a valid YYYY-MM-DD date.");
    }

    const ctx = await resolveDoctorDateContext(auth, dateStr);
    if (ctx.windows.length === 0) {
      return { date: dateStr, slots: [], _context: ctx };
    }

    const dayStartUtc = localToUtc(dateStr, "00:00", ctx.timezone);
    const dayEndUtc = new Date(dayStartUtc.getTime() + 24 * 60 * 60 * 1000);

    const blockConditions = [
      eq(doctorSlotBlocks.organizationId, auth.clinicId),
      eq(doctorSlotBlocks.doctorId, auth.doctorId),
      lt(doctorSlotBlocks.startAt, dayEndUtc),
      gt(doctorSlotBlocks.endAt, dayStartUtc),
    ];

    const [blocks, activeApts] = await Promise.all([
      db
        .select({ startAt: doctorSlotBlocks.startAt, endAt: doctorSlotBlocks.endAt })
        .from(doctorSlotBlocks)
        .where(and(...blockConditions)),
      db
        .select({
          timeSlot: appointments.timeSlot,
          slotStart: appointments.slotStart,
          slotEnd: appointments.slotEnd,
          durationMinutes: appointments.durationMinutes,
          bufferMinutes: appointments.bufferMinutes,
        })
        .from(appointments)
        .where(
          and(
            eq(appointments.organizationId, auth.clinicId),
            eq(appointments.doctorId, auth.doctorId),
            inArray(appointments.status, [
              "pending_approval",
              "scheduled",
              "arrived",
              "in_consultation",
            ]),
            or(
              and(gte(appointments.slotStart, dayStartUtc), lt(appointments.slotStart, dayEndUtc)),
              eq(appointments.appointmentDate, dateStr)
            )!
          )
        ),
    ]);

    const seenTimes = new Set<string>();
    const slots: AgentSlotItem[] = [];

    for (const w of ctx.windows) {
      const step = w.slotDurationMins > 0 ? w.slotDurationMins : 15;
      const startMins = parseMinutes(w.startTime);
      const endMins = parseMinutes(w.endTime);

      for (let m = startMins; m + step <= endMins; m += step) {
        const hhmm = formatMinutes(m);
        if (seenTimes.has(hhmm)) continue;
        seenTimes.add(hhmm);

        if (ctx.isClosed) {
          slots.push({ time: hhmm, available: false, reason: "closed" });
          continue;
        }

        const slotStart = localToUtc(dateStr, hhmm, ctx.timezone);
        const slotEnd = new Date(slotStart.getTime() + step * 60_000);

        const isBooked = activeApts.some((a) => {
          if (a.slotStart) {
            const aStart = a.slotStart.getTime();
            const aEnd = a.slotEnd
              ? a.slotEnd.getTime()
              : aStart + ((a.durationMinutes || step) + (a.bufferMinutes || 0)) * 60_000;
            return slotStart.getTime() < aEnd && slotEnd.getTime() > aStart;
          }
          return a.timeSlot === hhmm;
        });

        if (isBooked) {
          slots.push({ time: hhmm, available: false, reason: "booked" });
          continue;
        }

        const isBlocked = blocks.some(
          (b) => slotStart.getTime() < b.endAt.getTime() && slotEnd.getTime() > b.startAt.getTime()
        );
        if (isBlocked) {
          slots.push({ time: hhmm, available: false, reason: "blocked" });
          continue;
        }

        if (slotStart.getTime() <= now.getTime()) {
          slots.push({ time: hhmm, available: false, reason: "past" });
          continue;
        }

        slots.push({ time: hhmm, available: true });
      }
    }

    slots.sort((a, b) => a.time.localeCompare(b.time));
    return { date: dateStr, slots, _context: ctx };
  }

  static async createAppointment(
    auth: DoctorAgentContext,
    input: {
      patientName: string;
      patientPhone: string;
      date: string;
      time: string;
      notes?: string;
    },
    now = new Date()
  ) {
    if (!isValidCalendarDate(input.date)) {
      throw new AgentInvalidSlotError("date must be a valid YYYY-MM-DD date.");
    }
    if (!/^\d{2}:\d{2}$/.test(input.time)) {
      throw new AgentInvalidSlotError("time must be in HH:mm format.");
    }

    const normalizedPhone = normalizePhoneE164(input.patientPhone);
    if (!normalizedPhone) {
      throw new AgentInvalidSlotError("patientPhone must be a valid 10-digit or E.164 mobile number.");
    }

    const slotRes = await this.getSlots(auth, input.date, now);
    const ctx = slotRes._context;
    const matchedSlot = slotRes.slots.find((s) => s.time === input.time);

    if (!matchedSlot) {
      throw new AgentInvalidSlotError(
        `${input.time} is outside ${auth.fullName}'s schedule on ${input.date}.`
      );
    }

    if (matchedSlot.reason === "booked") {
      throw new AgentConflictError(`${input.time} is already booked`);
    }

    if (!matchedSlot.available) {
      throw new AgentInvalidSlotError(
        `${input.time} on ${input.date} is unavailable (${matchedSlot.reason || "closed"}).`
      );
    }

    const targetBranchId = ctx?.branchId ?? auth.branchId;
    const targetTz = ctx?.timezone || auth.timezone;
    const slotStart = localToUtc(input.date, input.time, targetTz);

    let patientId: string;
    try {
      const intake = await PatientDomainService.intakePatient(auth.clinicId, {
        fullName: input.patientName.trim(),
        phone: normalizedPhone,
        gender: "other",
        branchId: targetBranchId,
        referralSource: "WHATSAPP",
        communicationConsent: true,
        source: "whatsapp_agent",
        onDuplicate: "RETURN_EXISTING",
        now,
      });
      patientId = intake.patient.id;
    } catch (err) {
      if (err instanceof PatientDomainError) {
        throw new AgentInvalidSlotError(err.message);
      }
      throw err;
    }

    try {
      const { appointment } = await AppointmentDomainService.createAppointment(
        auth.clinicId,
        {
          patientId,
          doctorId: auth.doctorId,
          branchId: targetBranchId,
          department: auth.specialty,
          appointmentDate: input.date,
          timeSlot: input.time,
          slotStart,
          source: "WHATSAPP",
          bookingChannel: "WHATSAPP",
          chiefComplaints: input.notes?.trim() || null,
          communicationConsent: true,
          enforceAdvanceNotice: false,
          now,
        },
        auth.doctorUserId
          ? { userId: auth.doctorUserId, role: "doctor" }
          : undefined
      );

      return {
        ok: true,
        appointmentId: appointment.id,
        date: appointment.appointmentDate,
        time: appointment.timeSlot,
        tokenNumber: appointment.tokenNumber,
      };
    } catch (err) {
      if (err instanceof SlotConflictError) {
        throw new AgentConflictError(`${input.time} is already booked`);
      }
      if (err instanceof SlotBlockedError || err instanceof SchedulingRuleError) {
        throw new AgentInvalidSlotError(err.message);
      }
      throw err;
    }
  }

  static async createBlock(
    auth: DoctorAgentContext,
    input: { date: string; startTime: string; endTime: string; reason?: string }
  ) {
    if (!isValidCalendarDate(input.date)) {
      throw new AgentInvalidSlotError("date must be a valid YYYY-MM-DD date.");
    }
    if (!/^\d{2}:\d{2}$/.test(input.startTime) || !/^\d{2}:\d{2}$/.test(input.endTime)) {
      throw new AgentInvalidSlotError("startTime and endTime must be in HH:mm format.");
    }
    if (input.startTime >= input.endTime) {
      throw new AgentInvalidSlotError("startTime must be earlier than endTime.");
    }

    const startAt = localToUtc(input.date, input.startTime, auth.timezone);
    const endAt = localToUtc(input.date, input.endTime, auth.timezone);

    // Dry-run conflict check first: reject with 409 listing conflicting appointments
    const dryRun = await ScheduleService.blockDoctorSlot(auth.clinicId, {
      doctorId: auth.doctorId,
      branchId: null,
      startAt,
      endAt,
      reason: input.reason?.trim() || "Blocked by doctor via WhatsApp",
      createdVia: "WHATSAPP",
      dryRun: true,
    });

    if (dryRun.conflicts.length > 0) {
      throw new AgentConflictError(
        `Cannot block ${input.startTime}-${input.endTime} on ${input.date}: ${dryRun.conflicts.length} existing appointment(s) overlap.`,
        dryRun.conflicts.map((c) => ({
          id: c.appointmentId,
          patientName: c.patientName,
          date: c.appointmentDate ?? input.date,
          time: c.timeSlot ?? "",
        }))
      );
    }

    const exec = await ScheduleService.blockDoctorSlot(auth.clinicId, {
      doctorId: auth.doctorId,
      branchId: null,
      startAt,
      endAt,
      reason: input.reason?.trim() || "Blocked by doctor via WhatsApp",
      createdVia: "WHATSAPP",
      createdByUserId: auth.doctorUserId,
      notifyAffectedPatients: false,
      dryRun: false,
    });

    return {
      ok: true,
      blockId: exec.block?.id,
      date: input.date,
      startTime: input.startTime,
      endTime: input.endTime,
    };
  }

  static async cancelAppointment(
    auth: DoctorAgentContext,
    appointmentId: string,
    reason?: string
  ) {
    const [existing] = await db
      .select({
        id: appointments.id,
        doctorId: appointments.doctorId,
        status: appointments.status,
      })
      .from(appointments)
      .where(and(eq(appointments.organizationId, auth.clinicId), eq(appointments.id, appointmentId)))
      .limit(1);

    if (!existing) {
      throw new AgentNotFoundError("Appointment not found.");
    }

    if (existing.doctorId !== auth.doctorId) {
      throw new AgentScopeError("Appointment belongs to another doctor.");
    }

    if (existing.status !== "cancelled") {
      await AppointmentDomainService.cancelAppointment(
        auth.clinicId,
        appointmentId,
        reason?.trim() || "Cancelled by doctor via WhatsApp assistant"
      );
    }

    return {
      ok: true,
      cancelled: appointmentId,
    };
  }

  static async searchPatients(auth: DoctorAgentContext, query: string) {
    const q = query.trim();
    if (!q) {
      return { count: 0, patients: [] };
    }

    const digits = q.replace(/\D/g, "");
    const textConds = [ilike(patients.fullName, `%${q}%`)];
    if (digits.length >= 3) {
      textConds.push(ilike(patients.phone, `%${digits}%`));
      textConds.push(ilike(patients.phoneE164, `%${digits}%`));
    }

    const rows = await db
      .select({
        id: patients.id,
        fullName: patients.fullName,
        phoneE164: patients.phoneE164,
        phone: patients.phone,
      })
      .from(patients)
      .where(
        and(
          eq(patients.organizationId, auth.clinicId),
          isNull(patients.mergedIntoPatientId),
          or(...textConds)!
        )
      )
      .orderBy(desc(patients.updatedAt))
      .limit(10);

    const patientIds = rows.map((r) => r.id);
    const lastVisitMap = new Map<string, string>();
    if (patientIds.length > 0) {
      const visits = await db
        .select({
          patientId: appointments.patientId,
          appointmentDate: appointments.appointmentDate,
        })
        .from(appointments)
        .where(
          and(
            eq(appointments.organizationId, auth.clinicId),
            inArray(appointments.patientId, patientIds),
            inArray(appointments.status, ["completed", "scheduled", "arrived", "in_consultation"])
          )
        )
        .orderBy(desc(appointments.appointmentDate));

      for (const v of visits) {
        if (!lastVisitMap.has(v.patientId)) {
          lastVisitMap.set(v.patientId, v.appointmentDate);
        }
      }
    }

    return {
      count: rows.length,
      patients: rows.map((p) => ({
        id: p.id,
        fullName: p.fullName,
        phone: maskPhoneForAgent(p.phoneE164 || p.phone) || "",
        lastVisit: lastVisitMap.get(p.id) ?? null,
      })),
    };
  }
}
