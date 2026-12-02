import "server-only";
import { eq, and, or, desc, asc, lt, gt, lte, gte, sql, inArray, isNull } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { appointments, type AppointmentEntity, type NewAppointmentEntity } from "@/db/schema/appointments";
import { patients } from "@/db/schema/patients";
import { doctors, doctorBranchAssignments } from "@/db/schema/doctors";
import { branches, type OperatingHoursMap } from "@/db/schema/branches";
import { appointmentTypes, type AppointmentTypeEntity } from "@/db/schema/appointment-types";
import {
  doctorSchedules,
  doctorSlotBlocks,
  monthlyVisitCalendars,
  clinicHolidays,
} from "@/db/schema/schedules";
import { clinicProfiles } from "@/db/schema/clinic-profiles";
import { auditLogs } from "@/db/schema/audit";
import { clinicRoles, type ClinicRole } from "@/lib/auth-permissions";
import { isPractitionerEligibleForType } from "./appointment-type-service";
import { enqueueWebhookEvent } from "./notification-service";
import {
  isValidCalendarDate,
  getLocalDateString,
  diffCalendarDays,
} from "./schedule-service";

export interface AppointmentWithDetails extends AppointmentEntity {
  patientName?: string | null;
  patientPhone?: string | null;
  patientUhid?: string | null;
  patientGender?: string | null;
  patientAge?: number | null;
  patientAllergies?: string[] | string | null;
  doctorName?: string | null;
  doctorSpecialty?: string | null;
  branchName?: string | null;
  branchCode?: string | null;
  appointmentTypeName?: string | null;
  appointmentTypeCode?: string | null;
  requiresDoctorApproval?: boolean | null;
}

export interface AvailableSlot {
  slotStart: string; // ISO 8601 UTC
  slotEnd: string;   // ISO 8601 UTC
  timeSlot: string;  // HH:mm (24h)
  localDisplay: string; // e.g. "10:30 AM"
  durationMinutes?: number;
  bufferMinutes?: number;
}

export interface AlternateBranchRecommendation {
  branchId: string;
  branchName: string;
  branchCode: string;
  doctorId: string;
  doctorName: string;
  date: string;
  slots: AvailableSlot[];
}

export interface SchedulingRecommendations {
  nextBranchSlots: Array<{
    date: string;
    doctorId: string;
    doctorName: string;
    slot: AvailableSlot;
  }>;
  alternateBranches: AlternateBranchRecommendation[];
}

export interface AvailableSlotsContextResult {
  slots: AvailableSlot[];
  unavailableCode?: string;
  unavailableReason?: string;
  effectiveDurationMinutes: number;
  bufferMinutes: number;
  minAdvanceNoticeHours: number;
  advanceBookingWindowDays?: number;
  recommendations?: SchedulingRecommendations;
}

export interface AppointmentActorContext {
  userId: string;
  role: ClinicRole;
  userEmail?: string;
}

export class SlotConflictError extends Error {
  code = "SLOT_CONFLICT";
  status = 409;
  suggestedSlots: AvailableSlot[];
  alternateBranches: AlternateBranchRecommendation[];
  constructor(
    message = "This appointment slot has already been booked by another patient.",
    suggestedSlots: AvailableSlot[] = [],
    alternateBranches: AlternateBranchRecommendation[] = []
  ) {
    super(message);
    this.name = "SlotConflictError";
    this.suggestedSlots = suggestedSlots;
    this.alternateBranches = alternateBranches;
  }
}

export class SlotBlockedError extends Error {
  code = "SLOT_BLOCKED";
  status = 409;
  reason?: string;
  suggestedSlots: AvailableSlot[];
  alternateBranches: AlternateBranchRecommendation[];
  constructor(
    reason?: string,
    suggestedSlots: AvailableSlot[] = [],
    alternateBranches: AlternateBranchRecommendation[] = []
  ) {
    super(`Doctor is unavailable during this time${reason ? `: ${reason}` : ""}`);
    this.name = "SlotBlockedError";
    this.reason = reason;
    this.suggestedSlots = suggestedSlots;
    this.alternateBranches = alternateBranches;
  }
}

export class AppointmentReferenceError extends Error {
  code = "APPOINTMENT_INVALID_REF";
  status = 400;
  constructor(message: string) {
    super(message);
    this.name = "AppointmentReferenceError";
  }
}

export class SchedulingRuleError extends Error {
  code: string;
  status: number;
  suggestedSlots: AvailableSlot[];
  alternateBranches: AlternateBranchRecommendation[];
  constructor(
    message: string,
    status = 400,
    code = "SCHEDULING_RULE_VIOLATION",
    suggestedSlots: AvailableSlot[] = [],
    alternateBranches: AlternateBranchRecommendation[] = []
  ) {
    super(message);
    this.name = "SchedulingRuleError";
    this.status = status;
    this.code = code;
    this.suggestedSlots = suggestedSlots;
    this.alternateBranches = alternateBranches;
  }
}

const OPERATING_HOUR_DAY_KEYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

export interface CreateAppointmentInput {
  patientId: string;
  doctorId: string;
  branchId?: string | null;
  appointmentTypeId?: string | null;
  durationMinutes?: number | null;
  durationOverrideReason?: string | null;
  hasReferral?: boolean;
  approveImmediately?: boolean;
  department: string;
  appointmentDate: string; // YYYY-MM-DD
  timeSlot: string; // HH:mm
  slotStart?: Date | string | null;
  slotEnd?: Date | string | null;
  source?: "WEB" | "WHATSAPP" | "VOICE_DOGRAH";
  idempotencyKey?: string | null;
  tokenNumber?: number;
  priority?: "normal" | "urgent" | "emergency";
  chiefComplaints?: string | null;
  consultationFee?: string;
  now?: Date;
}

export interface UpdateAppointmentInput {
  appointmentDate?: string;
  timeSlot?: string;
  slotStart?: Date | string | null;
  slotEnd?: Date | string | null;
  durationMinutes?: number | null;
  durationOverrideReason?: string | null;
  cancellationReason?: string | null;
  status?:
    | "pending_approval"
    | "scheduled"
    | "arrived"
    | "in_consultation"
    | "completed"
    | "cancelled"
    | "no_show";
  priority?: "normal" | "urgent" | "emergency";
  chiefComplaints?: string | null;
  consultationFee?: string;
  isPaid?: boolean;
}

// -------------------------------------------------------------
// Timezone and Slot Calculation Helpers
// -------------------------------------------------------------

/**
 * Robust parser for both 24-hour ("16:30", "09:00") and 12-hour AM/PM ("04:30 PM", "10:00 AM", "4:30 pm") time strings.
 */
export function parseTimeString(timeStr: string): { hour: number; minute: number } {
  if (!timeStr || typeof timeStr !== "string") {
    return { hour: 9, minute: 0 };
  }
  const clean = timeStr.trim().toUpperCase();
  const isPm = clean.includes("PM");
  const isAm = clean.includes("AM");
  const timeOnly = clean.replace(/[^\d:]/g, "");
  const [hStr, mStr] = timeOnly.split(":");
  let hour = parseInt(hStr, 10);
  let minute = parseInt(mStr, 10);
  if (isNaN(hour)) hour = 9;
  if (isNaN(minute)) minute = 0;
  if (isPm && hour < 12) hour += 12;
  if (isAm && hour === 12) hour = 0;
  return { hour, minute };
}

export function localToUtc(dateStr: string, timeStr: string, timeZone: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  const { hour: hh, minute: mm } = parseTimeString(timeStr);
  const naiveUtc = new Date(Date.UTC(y, m - 1, d, hh, mm, 0));
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const parts = formatter.formatToParts(naiveUtc);
  const getPart = (type: string) => parts.find((p) => p.type === type)?.value;
  const localYear = Number(getPart("year"));
  const localMonth = Number(getPart("month"));
  const localDay = Number(getPart("day"));
  let localHour = Number(getPart("hour"));
  if (localHour === 24) localHour = 0;
  const localMin = Number(getPart("minute"));
  const localSec = Number(getPart("second"));
  const localAsUtc = new Date(Date.UTC(localYear, localMonth - 1, localDay, localHour, localMin, localSec));
  const offsetMs = localAsUtc.getTime() - naiveUtc.getTime();
  return new Date(naiveUtc.getTime() - offsetMs);
}

export function formatLocalDisplay(date: Date, timeZone: string): string {
  return date.toLocaleTimeString("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

export function getDayOfWeekInTimezone(dateStr: string, timeZone: string): number {
  const dt = localToUtc(dateStr, "12:00", timeZone);
  const weekdayStr = dt.toLocaleDateString("en-US", { timeZone, weekday: "short" });
  const map: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return map[weekdayStr] ?? dt.getUTCDay();
}

function parseMinutes(timeStr: string): number {
  const { hour, minute } = parseTimeString(timeStr);
  return hour * 60 + minute;
}

function formatMinutes(totalMins: number): string {
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export class AppointmentDomainService {
  /**
   * Lists appointments strictly scoped by clinic organization with patient and doctor details.
   */
  static async listAppointments(
    clinicId: string,
    options: {
      limit?: number;
      doctorId?: string;
      branchId?: string;
      patientId?: string;
      status?: string;
      appointmentDate?: string;
      startDate?: string;
      endDate?: string;
    } = {}
  ): Promise<AppointmentWithDetails[]> {
    const conditions = [eq(appointments.organizationId, clinicId)];

    if (options.doctorId && options.doctorId !== "all") {
      conditions.push(eq(appointments.doctorId, options.doctorId));
    }
    if (options.branchId && options.branchId !== "all") {
      conditions.push(eq(appointments.branchId, options.branchId));
    }
    if (options.patientId) {
      conditions.push(eq(appointments.patientId, options.patientId));
    }
    if (options.status) {
      conditions.push(eq(appointments.status, options.status as any));
    }
    if (options.appointmentDate) {
      conditions.push(eq(appointments.appointmentDate, options.appointmentDate));
    }
    if (options.startDate) {
      conditions.push(gte(appointments.appointmentDate, options.startDate));
    }
    if (options.endDate) {
      conditions.push(lte(appointments.appointmentDate, options.endDate));
    }

    const limit = Math.max(1, Math.min(200, options.limit || 100));

    const rows = await db
      .select({
        appointment: appointments,
        patientName: patients.fullName,
        patientPhone: patients.phone,
        patientUhid: patients.uhid,
        patientGender: patients.gender,
        patientAge: patients.age,
        patientAllergies: patients.allergies,
        doctorName: doctors.fullName,
        doctorSpecialty: doctors.specialty,
        branchName: branches.name,
        branchCode: branches.branchCode,
        appointmentTypeName: appointmentTypes.name,
        appointmentTypeCode: appointmentTypes.code,
        requiresDoctorApproval: appointmentTypes.requiresDoctorApproval,
      })
      .from(appointments)
      .leftJoin(patients, eq(appointments.patientId, patients.id))
      .leftJoin(doctors, eq(appointments.doctorId, doctors.id))
      .leftJoin(branches, eq(appointments.branchId, branches.id))
      .leftJoin(appointmentTypes, eq(appointments.appointmentTypeId, appointmentTypes.id))
      .where(and(...conditions))
      .orderBy(appointments.tokenNumber, desc(appointments.createdAt))
      .limit(limit);

    return rows.map((r) => ({
      ...r.appointment,
      patientName: r.patientName,
      patientPhone: r.patientPhone,
      patientUhid: r.patientUhid,
      patientGender: r.patientGender,
      patientAge: r.patientAge,
      patientAllergies: r.patientAllergies,
      doctorName: r.doctorName,
      doctorSpecialty: r.doctorSpecialty,
      branchName: r.branchName,
      branchCode: r.branchCode,
      appointmentTypeName: r.appointmentTypeName,
      appointmentTypeCode: r.appointmentTypeCode,
      requiresDoctorApproval: r.requiresDoctorApproval,
    }));
  }

  /**
   * Retrieves a single appointment by ID with strict tenant isolation and populated details.
   */
  static async getAppointmentById(
    clinicId: string,
    appointmentId: string
  ): Promise<AppointmentWithDetails | null> {
    const [row] = await db
      .select({
        appointment: appointments,
        patientName: patients.fullName,
        patientPhone: patients.phone,
        patientUhid: patients.uhid,
        patientGender: patients.gender,
        patientAge: patients.age,
        patientAllergies: patients.allergies,
        doctorName: doctors.fullName,
        doctorSpecialty: doctors.specialty,
        branchName: branches.name,
        branchCode: branches.branchCode,
        appointmentTypeName: appointmentTypes.name,
        appointmentTypeCode: appointmentTypes.code,
        requiresDoctorApproval: appointmentTypes.requiresDoctorApproval,
      })
      .from(appointments)
      .leftJoin(patients, eq(appointments.patientId, patients.id))
      .leftJoin(doctors, eq(appointments.doctorId, doctors.id))
      .leftJoin(branches, eq(appointments.branchId, branches.id))
      .leftJoin(appointmentTypes, eq(appointments.appointmentTypeId, appointmentTypes.id))
      .where(and(eq(appointments.organizationId, clinicId), eq(appointments.id, appointmentId)))
      .limit(1);

    if (!row) return null;
    return {
      ...row.appointment,
      patientName: row.patientName,
      patientPhone: row.patientPhone,
      patientUhid: row.patientUhid,
      patientGender: row.patientGender,
      patientAge: row.patientAge,
      patientAllergies: row.patientAllergies,
      doctorName: row.doctorName,
      doctorSpecialty: row.doctorSpecialty,
      branchName: row.branchName,
      branchCode: row.branchCode,
      appointmentTypeName: row.appointmentTypeName,
      appointmentTypeCode: row.appointmentTypeCode,
      requiresDoctorApproval: row.requiresDoctorApproval,
    };
  }

  /**
   * Computes exact open slots in UTC (TIMESTAMPTZ) and clinic-local formatted strings.
   * Enforces:
   * - clinic_holidays (national public holidays & branch/emergency closures)
   * - branch operating hours (Sunday closed, etc.) & advanceBookingWindowDays (e.g. 21d outstation)
   * - doctor_branch_assignments eligibility & AssignmentMode gating (no unsafe fallback leaks)
   * - monthly_visit_calendars published date verification (OUTSTATION & SCHEDULED_VISITS)
   * - appointment_types eligibility & contiguous (durationMinutes + bufferAfterMinutes) occupancy
   * - minAdvanceNoticeHours (e.g. 48h notice for Dr. Rajeev)
   * - doctor_slot_blocks & active appointments overlap exclusion
   */
  static async getAvailableSlotsWithContext(options: {
    organizationId: string;
    doctorId: string;
    date: string | Date;
    branchId?: string | null;
    appointmentTypeId?: string | null;
    durationOverrideMinutes?: number | null;
    maxSlots?: number;
    filterPastSlots?: boolean;
    enforceAdvanceNotice?: boolean;
    now?: Date;
  }): Promise<AvailableSlotsContextResult> {
    const { organizationId, doctorId, branchId, appointmentTypeId } = options;
    const maxSlots = Math.max(1, Math.min(50, options.maxSlots ?? 12));
    const filterPast = options.filterPastSlots ?? false;
    const enforceAdvanceNotice = options.enforceAdvanceNotice ?? true;
    const now = options.now ?? new Date();
    const nowMs = now.getTime();

    // Normalize date to YYYY-MM-DD string
    let dateStr: string;
    if (options.date instanceof Date) {
      dateStr = options.date.toISOString().split("T")[0];
    } else {
      dateStr = String(options.date).trim();
    }

    if (!isValidCalendarDate(dateStr)) {
      return {
        slots: [],
        unavailableCode: "INVALID_DATE",
        unavailableReason: "Invalid calendar date.",
        effectiveDurationMinutes: 15,
        bufferMinutes: 0,
        minAdvanceNoticeHours: 0,
      };
    }

    // 1. Verify active doctor
    const [docRow] = await db
      .select()
      .from(doctors)
      .where(and(eq(doctors.organizationId, organizationId), eq(doctors.id, doctorId)))
      .limit(1);

    if (!docRow || !docRow.isActive) {
      return {
        slots: [],
        unavailableCode: "DOCTOR_UNAVAILABLE",
        unavailableReason: "Practitioner is inactive or unavailable.",
        effectiveDurationMinutes: 15,
        bufferMinutes: 0,
        minAdvanceNoticeHours: 0,
      };
    }

    // 2. Fetch clinic timezone
    const [profile] = await db
      .select({ timezone: clinicProfiles.timezone })
      .from(clinicProfiles)
      .where(eq(clinicProfiles.organizationId, organizationId))
      .limit(1);

    let timeZone = profile?.timezone || "Asia/Kolkata";
    let branchAssignmentMode: string | null = null;
    let isOutstationBranch = false;
    let branchAssign: typeof doctorBranchAssignments.$inferSelect | null = null;
    let advanceBookingWindowDays: number | undefined = undefined;

    // 3. Branch validation, holiday check, operating hours & advance window
    if (branchId) {
      const [branchRow] = await db
        .select()
        .from(branches)
        .where(and(eq(branches.organizationId, organizationId), eq(branches.id, branchId)))
        .limit(1);

      if (!branchRow || !branchRow.isActive) {
        return {
          slots: [],
          unavailableCode: "BRANCH_UNAVAILABLE",
          unavailableReason: "Selected branch is inactive or unavailable.",
          effectiveDurationMinutes: 15,
          bufferMinutes: 0,
          minAdvanceNoticeHours: docRow.minAdvanceNoticeHours || 0,
        };
      }

      isOutstationBranch = branchRow.branchType === "OUTSTATION";
      advanceBookingWindowDays = branchRow.advanceBookingWindowDays;
      if (branchRow.timezone) {
        timeZone = branchRow.timezone;
      }

      // Check holidays & closures (branch-specific or clinic-wide national holidays)
      const [holiday] = await db
        .select()
        .from(clinicHolidays)
        .where(
          and(
            eq(clinicHolidays.organizationId, organizationId),
            eq(clinicHolidays.holidayDate, dateStr),
            eq(clinicHolidays.isActive, true),
            or(eq(clinicHolidays.branchId, branchId), isNull(clinicHolidays.branchId))!
          )
        )
        .limit(1);

      if (holiday) {
        return {
          slots: [],
          unavailableCode: "HOLIDAY_CLOSED",
          unavailableReason: `${branchRow.name} is closed on ${dateStr} (${holiday.name}).`,
          effectiveDurationMinutes: 15,
          bufferMinutes: 0,
          minAdvanceNoticeHours: docRow.minAdvanceNoticeHours || 0,
          advanceBookingWindowDays,
        };
      }

      const branchDayOfWeek = getDayOfWeekInTimezone(dateStr, timeZone);
      const dayKey = OPERATING_HOUR_DAY_KEYS[branchDayOfWeek];
      const dayHours = (branchRow.operatingHoursJson as OperatingHoursMap | null)?.[dayKey];
      if (dayHours && dayHours.enabled === false) {
        return {
          slots: [],
          unavailableCode: "BRANCH_CLOSED_DAY",
          unavailableReason: `${branchRow.name} is closed on ${dayKey}s.`,
          effectiveDurationMinutes: 15,
          bufferMinutes: 0,
          minAdvanceNoticeHours: docRow.minAdvanceNoticeHours || 0,
          advanceBookingWindowDays,
        };
      }

      // Enforce branch advance booking window (e.g. 21 days for Patna/Jamshedpur outstation)
      const todayLocalStr = getLocalDateString(timeZone, now);
      const daysAhead = diffCalendarDays(todayLocalStr, dateStr);
      if (daysAhead > branchRow.advanceBookingWindowDays) {
        return {
          slots: [],
          unavailableCode: "BOOKING_WINDOW_EXCEEDED",
          unavailableReason: `Bookings at ${branchRow.name} open ${branchRow.advanceBookingWindowDays} days in advance (${dateStr} is ${daysAhead} days ahead).`,
          effectiveDurationMinutes: 15,
          bufferMinutes: 0,
          minAdvanceNoticeHours: docRow.minAdvanceNoticeHours || 0,
          advanceBookingWindowDays,
        };
      }

      // Enforce doctor_branch_assignments eligibility
      const docAssignments = await db
        .select()
        .from(doctorBranchAssignments)
        .where(
          and(
            eq(doctorBranchAssignments.organizationId, organizationId),
            eq(doctorBranchAssignments.doctorId, doctorId)
          )
        );

      const foundAssign = docAssignments.find((a) => a.branchId === branchId) || null;
      branchAssign = foundAssign;
      if (foundAssign) {
        if (!foundAssign.isActive || foundAssign.assignmentMode === "UNAVAILABLE") {
          return {
            slots: [],
            unavailableCode: "DOCTOR_UNAVAILABLE_AT_BRANCH",
            unavailableReason: `${docRow.fullName} is not available at ${branchRow.name}.`,
            effectiveDurationMinutes: 15,
            bufferMinutes: 0,
            minAdvanceNoticeHours: docRow.minAdvanceNoticeHours || 0,
            advanceBookingWindowDays,
          };
        }
        branchAssignmentMode = foundAssign.assignmentMode;
      } else if (docAssignments.length > 0) {
        return {
          slots: [],
          unavailableCode: "DOCTOR_NOT_ASSIGNED_TO_BRANCH",
          unavailableReason: `${docRow.fullName} is not assigned to ${branchRow.name}.`,
          effectiveDurationMinutes: 15,
          bufferMinutes: 0,
          minAdvanceNoticeHours: docRow.minAdvanceNoticeHours || 0,
          advanceBookingWindowDays,
        };
      }
    } else {
      // Even without branchId, enforce clinic-wide national holidays
      const [globalHoliday] = await db
        .select()
        .from(clinicHolidays)
        .where(
          and(
            eq(clinicHolidays.organizationId, organizationId),
            eq(clinicHolidays.holidayDate, dateStr),
            eq(clinicHolidays.isActive, true),
            isNull(clinicHolidays.branchId)
          )
        )
        .limit(1);

      if (globalHoliday) {
        return {
          slots: [],
          unavailableCode: "HOLIDAY_CLOSED",
          unavailableReason: `Clinic closed on ${dateStr} (${globalHoliday.name}).`,
          effectiveDurationMinutes: 15,
          bufferMinutes: 0,
          minAdvanceNoticeHours: docRow.minAdvanceNoticeHours || 0,
        };
      }
    }

    // 4. AppointmentType eligibility, duration & buffer resolution
    let appointmentTypeRow: AppointmentTypeEntity | null = null;
    if (appointmentTypeId) {
      const [at] = await db
        .select()
        .from(appointmentTypes)
        .where(
          and(
            eq(appointmentTypes.organizationId, organizationId),
            eq(appointmentTypes.id, appointmentTypeId),
            eq(appointmentTypes.isActive, true)
          )
        )
        .limit(1);

      if (!at) {
        return {
          slots: [],
          unavailableCode: "APPOINTMENT_TYPE_UNAVAILABLE",
          unavailableReason: "Selected appointment type is inactive or unavailable.",
          effectiveDurationMinutes: 15,
          bufferMinutes: 0,
          minAdvanceNoticeHours: docRow.minAdvanceNoticeHours || 0,
          advanceBookingWindowDays,
        };
      }

      const eligible = isPractitionerEligibleForType({
        appointmentType: at,
        doctor: docRow,
        assignment: branchAssign,
        branchId: branchId ?? undefined,
      });

      if (!eligible) {
        return {
          slots: [],
          unavailableCode: "PRACTITIONER_NOT_ELIGIBLE",
          unavailableReason: `${docRow.fullName} is not eligible for ${at.name} at this branch.`,
          effectiveDurationMinutes: at.durationMinutes,
          bufferMinutes: at.bufferAfterMinutes,
          minAdvanceNoticeHours: docRow.minAdvanceNoticeHours || 0,
          advanceBookingWindowDays,
        };
      }

      appointmentTypeRow = at;
    }

    const effectiveDurationMinutes =
      options.durationOverrideMinutes ??
      appointmentTypeRow?.durationMinutes ??
      15;
    const bufferMinutes = appointmentTypeRow?.bufferAfterMinutes ?? 0;
    const effectiveMinNoticeHours = Math.max(
      docRow.minAdvanceNoticeHours || 0,
      branchAssign?.minNoticeHours || 0
    );

    // 5. Determine day of week & query recurring schedules + monthly visit calendars
    const dayOfWeek = getDayOfWeekInTimezone(dateStr, timeZone);

    const allDoctorSchedules = await db
      .select()
      .from(doctorSchedules)
      .where(
        and(
          eq(doctorSchedules.organizationId, organizationId),
          eq(doctorSchedules.doctorId, doctorId),
          eq(doctorSchedules.isActive, true)
        )
      )
      .orderBy(doctorSchedules.startTime);

    let scheduleList = allDoctorSchedules;

    if (branchId) {
      const calendarMonth = dateStr.slice(0, 7);
      const branchDaySchedules = allDoctorSchedules.filter(
        (s) => s.branchId === branchId && s.dayOfWeek === dayOfWeek
      );
      const hasBranchSpecificSchedulesForBranch = allDoctorSchedules.some(
        (s) => s.branchId === branchId
      );
      const hasAnyBranchScopedSchedules = allDoctorSchedules.some(
        (s) => s.branchId !== null
      );

      // Query monthly visit calendars for this practitioner + branch
      const branchCalendars = await db
        .select()
        .from(monthlyVisitCalendars)
        .where(
          and(
            eq(monthlyVisitCalendars.organizationId, organizationId),
            eq(monthlyVisitCalendars.doctorId, doctorId),
            eq(monthlyVisitCalendars.branchId, branchId)
          )
        );
      const monthCal = branchCalendars.find((c) => c.calendarMonth === calendarMonth);

      if (isOutstationBranch || branchAssignmentMode === "OUTSTATION") {
        // Outstation strictly requires a PUBLISHED monthly_visit_calendars entry for this date
        if (!monthCal || monthCal.status !== "PUBLISHED") {
          return {
            slots: [],
            unavailableCode: "CALENDAR_NOT_PUBLISHED",
            unavailableReason: `Outstation visit calendar for ${calendarMonth} is not published yet.`,
            effectiveDurationMinutes,
            bufferMinutes,
            minAdvanceNoticeHours: effectiveMinNoticeHours,
            advanceBookingWindowDays,
          };
        }
        const activeEntry = (monthCal.visitDatesJson || []).find(
          (d) => d.date === dateStr && d.status === "ACTIVE"
        );
        if (!activeEntry) {
          return {
            slots: [],
            unavailableCode: "NO_VISIT_ON_DATE",
            unavailableReason: `${docRow.fullName} does not have an active outstation visit on ${dateStr}.`,
            effectiveDurationMinutes,
            bufferMinutes,
            minAdvanceNoticeHours: effectiveMinNoticeHours,
            advanceBookingWindowDays,
          };
        }
        scheduleList = [
          {
            id: `mvc-${monthCal.id}-${dateStr}`,
            organizationId,
            doctorId,
            branchId,
            dayOfWeek,
            startTime: activeEntry.startTime || "09:30",
            endTime: activeEntry.endTime || "19:00",
            slotDurationMins: activeEntry.slotDurationMins || 15,
            isActive: true,
            createdAt: now,
            updatedAt: now,
          },
        ];
      } else if (branchAssignmentMode === "SCHEDULED_VISITS") {
        if (monthCal) {
          if (monthCal.status !== "PUBLISHED") {
            return {
              slots: [],
              unavailableCode: "CALENDAR_NOT_PUBLISHED",
              unavailableReason: `Visit calendar for ${calendarMonth} is not published yet.`,
              effectiveDurationMinutes,
              bufferMinutes,
              minAdvanceNoticeHours: effectiveMinNoticeHours,
              advanceBookingWindowDays,
            };
          }
          const activeEntry = (monthCal.visitDatesJson || []).find(
            (d) => d.date === dateStr && d.status === "ACTIVE"
          );
          if (!activeEntry) {
            return {
              slots: [],
              unavailableCode: "NO_VISIT_ON_DATE",
              unavailableReason: `${docRow.fullName} is not scheduled to visit on ${dateStr}.`,
              effectiveDurationMinutes,
              bufferMinutes,
              minAdvanceNoticeHours: effectiveMinNoticeHours,
              advanceBookingWindowDays,
            };
          }
          scheduleList =
            activeEntry.startTime && activeEntry.endTime
              ? [
                  {
                    id: `mvc-${monthCal.id}-${dateStr}`,
                    organizationId,
                    doctorId,
                    branchId,
                    dayOfWeek,
                    startTime: activeEntry.startTime,
                    endTime: activeEntry.endTime,
                    slotDurationMins: activeEntry.slotDurationMins || 15,
                    isActive: true,
                    createdAt: now,
                    updatedAt: now,
                  },
                ]
              : branchDaySchedules;
        } else if (branchCalendars.length > 0) {
          // Monthly calendars are managed for this doctor+branch, and this month is not published yet
          return {
            slots: [],
            unavailableCode: "CALENDAR_NOT_PUBLISHED",
            unavailableReason: `Scheduled visit calendar for ${calendarMonth} has not been published yet.`,
            effectiveDurationMinutes,
            bufferMinutes,
            minAdvanceNoticeHours: effectiveMinNoticeHours,
            advanceBookingWindowDays,
          };
        } else {
          // No monthly calendars configured yet -> strictly explicit branch schedules only (never default shifts)
          scheduleList = branchDaySchedules;
        }
      } else if (branchAssignmentMode === "ON_DEMAND") {
        // ON_DEMAND: only published calendar entry or explicit branch-scoped schedule (never default shifts)
        if (monthCal && monthCal.status === "PUBLISHED") {
          const activeEntry = (monthCal.visitDatesJson || []).find(
            (d) => d.date === dateStr && d.status === "ACTIVE"
          );
          if (activeEntry) {
            scheduleList = [
              {
                id: `mvc-${monthCal.id}-${dateStr}`,
                organizationId,
                doctorId,
                branchId,
                dayOfWeek,
                startTime: activeEntry.startTime || "09:30",
                endTime: activeEntry.endTime || "19:00",
                slotDurationMins: activeEntry.slotDurationMins || 15,
                isActive: true,
                createdAt: now,
                updatedAt: now,
              },
            ];
          } else {
            scheduleList = [];
          }
        } else {
          scheduleList = branchDaySchedules;
        }
      } else {
        // PRIMARY / ROSTERED_SUPPORT / unmatrixed
        if (branchDaySchedules.length > 0) {
          scheduleList = branchDaySchedules;
        } else if (!hasBranchSpecificSchedulesForBranch && !hasAnyBranchScopedSchedules) {
          scheduleList = allDoctorSchedules.filter(
            (s) => s.branchId === null && s.dayOfWeek === dayOfWeek
          );
        } else {
          scheduleList = [];
        }
      }
    } else {
      scheduleList = allDoctorSchedules.filter((s) => s.dayOfWeek === dayOfWeek);
    }

    if (scheduleList.length === 0) {
      // Never leak hardcoded default shifts for OUTSTATION, SCHEDULED_VISITS, ON_DEMAND, or ROSTERED_SUPPORT
      const allowDefaultClinicShifts =
        allDoctorSchedules.length === 0 &&
        !isOutstationBranch &&
        branchAssignmentMode !== "OUTSTATION" &&
        branchAssignmentMode !== "SCHEDULED_VISITS" &&
        branchAssignmentMode !== "ON_DEMAND" &&
        branchAssignmentMode !== "ROSTERED_SUPPORT";

      if (allowDefaultClinicShifts) {
        scheduleList = [
          {
            id: "default-morn",
            organizationId,
            doctorId,
            branchId: branchId || null,
            dayOfWeek,
            startTime: "09:30",
            endTime: "13:00",
            slotDurationMins: 30,
            isActive: true,
            createdAt: now,
            updatedAt: now,
          },
          {
            id: "default-eve",
            organizationId,
            doctorId,
            branchId: branchId || null,
            dayOfWeek,
            startTime: "16:00",
            endTime: "20:00",
            slotDurationMins: 30,
            isActive: true,
            createdAt: now,
            updatedAt: now,
          },
        ];
      } else {
        return {
          slots: [],
          unavailableCode: "NO_SCHEDULE_FOR_DATE",
          unavailableReason: `${docRow.fullName} has no scheduled shift on ${dateStr}.`,
          effectiveDurationMinutes,
          bufferMinutes,
          minAdvanceNoticeHours: effectiveMinNoticeHours,
          advanceBookingWindowDays,
        };
      }
    }

    // Compute start and end of the full day in UTC to query blocks & active bookings
    const dayStartUtc = localToUtc(dateStr, "00:00", timeZone);
    const dayEndUtc = new Date(dayStartUtc.getTime() + 24 * 60 * 60 * 1000);

    // 6. Query overlapping doctor slot blocks on that date (branch-specific or global null branchId)
    const blockConditions = [
      eq(doctorSlotBlocks.organizationId, organizationId),
      eq(doctorSlotBlocks.doctorId, doctorId),
      lt(doctorSlotBlocks.startAt, dayEndUtc),
      gt(doctorSlotBlocks.endAt, dayStartUtc),
    ];
    if (branchId) {
      blockConditions.push(
        or(eq(doctorSlotBlocks.branchId, branchId), isNull(doctorSlotBlocks.branchId))!
      );
    }

    const slotBlocks = await db
      .select()
      .from(doctorSlotBlocks)
      .where(and(...blockConditions));

    // 7. Query active appointments for that doctor on that date (across all branches!)
    const activeAppointments = await db
      .select({
        id: appointments.id,
        appointmentDate: appointments.appointmentDate,
        timeSlot: appointments.timeSlot,
        slotStart: appointments.slotStart,
        slotEnd: appointments.slotEnd,
        durationMinutes: appointments.durationMinutes,
        bufferMinutes: appointments.bufferMinutes,
      })
      .from(appointments)
      .where(
        and(
          eq(appointments.organizationId, organizationId),
          eq(appointments.doctorId, doctorId),
          inArray(appointments.status, [
            "pending_approval",
            "scheduled",
            "arrived",
            "in_consultation",
          ]),
          or(
            eq(appointments.appointmentDate, dateStr),
            and(
              lt(appointments.slotStart, dayEndUtc),
              gt(appointments.slotEnd, dayStartUtc)
            )
          )
        )
      );

    const availableSlots: AvailableSlot[] = [];
    let filteredByNoticeCount = 0;

    for (const sched of scheduleList) {
      const stepMins = sched.slotDurationMins || 15;
      const requiredDurationMins =
        appointmentTypeRow || options.durationOverrideMinutes
          ? effectiveDurationMinutes
          : stepMins;
      const totalOccupiedMins = requiredDurationMins + bufferMinutes;

      const startMins = parseMinutes(sched.startTime);
      const endMins = parseMinutes(sched.endTime);

      for (let cur = startMins; cur + totalOccupiedMins <= endMins; cur += stepMins) {
        if (availableSlots.length >= maxSlots) {
          break;
        }

        const slotTimeStr = formatMinutes(cur);
        const slotStart = localToUtc(dateStr, slotTimeStr, timeZone);
        const slotEnd = new Date(slotStart.getTime() + totalOccupiedMins * 60 * 1000);

        // Optional filter for past slots
        if (filterPast && slotStart.getTime() <= nowMs) {
          continue;
        }

        // Enforce min advance notice hours (e.g. 48h notice for Dr. Rajeev)
        if (
          enforceAdvanceNotice &&
          effectiveMinNoticeHours > 0 &&
          slotStart.getTime() < nowMs + effectiveMinNoticeHours * 3_600_000
        ) {
          filteredByNoticeCount++;
          continue;
        }

        // Check if overlaps any slot block
        const isBlocked = slotBlocks.some((b) => b.startAt < slotEnd && b.endAt > slotStart);
        if (isBlocked) {
          continue;
        }

        // Check if overlaps any active appointment (contiguous occupancy check)
        const isBooked = activeAppointments.some((apt) => {
          if (apt.slotStart && apt.slotEnd) {
            return apt.slotStart < slotEnd && apt.slotEnd > slotStart;
          }
          if (apt.slotStart) {
            const fallbackMins = (apt.durationMinutes ?? 15) + (apt.bufferMinutes ?? 0);
            const fallbackEnd = new Date(apt.slotStart.getTime() + fallbackMins * 60 * 1000);
            return apt.slotStart < slotEnd && fallbackEnd > slotStart;
          }
          if (apt.appointmentDate === dateStr && apt.timeSlot) {
            const aptStart = localToUtc(apt.appointmentDate, apt.timeSlot, timeZone);
            const fallbackMins = (apt.durationMinutes ?? 15) + (apt.bufferMinutes ?? 0);
            const aptEnd = new Date(aptStart.getTime() + fallbackMins * 60 * 1000);
            return aptStart < slotEnd && aptEnd > slotStart;
          }
          return false;
        });

        if (isBooked) {
          continue;
        }

        availableSlots.push({
          slotStart: slotStart.toISOString(),
          slotEnd: slotEnd.toISOString(),
          timeSlot: slotTimeStr,
          localDisplay: formatLocalDisplay(slotStart, timeZone),
          durationMinutes: requiredDurationMins,
          bufferMinutes,
        });
      }

      if (availableSlots.length >= maxSlots) {
        break;
      }
    }

    if (availableSlots.length === 0 && filteredByNoticeCount > 0) {
      return {
        slots: [],
        unavailableCode: "ADVANCE_NOTICE_REQUIRED",
        unavailableReason: `${docRow.fullName} requires at least ${effectiveMinNoticeHours} hours advance notice.`,
        effectiveDurationMinutes,
        bufferMinutes,
        minAdvanceNoticeHours: effectiveMinNoticeHours,
        advanceBookingWindowDays,
      };
    }

    return {
      slots: availableSlots,
      effectiveDurationMinutes,
      bufferMinutes,
      minAdvanceNoticeHours: effectiveMinNoticeHours,
      advanceBookingWindowDays,
    };
  }

  static async getAvailableSlots(options: {
    organizationId: string;
    doctorId: string;
    date: string | Date;
    branchId?: string | null;
    appointmentTypeId?: string | null;
    durationOverrideMinutes?: number | null;
    maxSlots?: number;
    filterPastSlots?: boolean;
    enforceAdvanceNotice?: boolean;
    now?: Date;
  }): Promise<AvailableSlot[]> {
    const res = await this.getAvailableSlotsWithContext(options);
    return res.slots;
  }

  /**
   * Computes next 3 open slots at the branch and alternate branch availability when a slot/date is blocked or unavailable.
   */
  static async getSchedulingRecommendations(options: {
    organizationId: string;
    doctorId: string;
    date: string;
    branchId?: string | null;
    appointmentTypeId?: string | null;
    durationOverrideMinutes?: number | null;
    now?: Date;
  }): Promise<SchedulingRecommendations> {
    const { organizationId, doctorId, date, branchId, appointmentTypeId, durationOverrideMinutes } =
      options;
    const now = options.now ?? new Date();
    const nextBranchSlots: SchedulingRecommendations["nextBranchSlots"] = [];
    const alternateBranches: AlternateBranchRecommendation[] = [];

    if (!isValidCalendarDate(date)) {
      return { nextBranchSlots, alternateBranches };
    }

    const [requestedDoc] = await db
      .select()
      .from(doctors)
      .where(and(eq(doctors.organizationId, organizationId), eq(doctors.id, doctorId)))
      .limit(1);

    // 1. Check same branch across next 14 days (starting from requested date)
    if (branchId) {
      const [branch] = await db
        .select()
        .from(branches)
        .where(and(eq(branches.organizationId, organizationId), eq(branches.id, branchId)))
        .limit(1);

      if (branch && branch.isActive) {
        const horizon = Math.min(branch.advanceBookingWindowDays || 14, 14);
        const [y, m, d] = date.split("-").map(Number);

        for (let offset = 0; offset <= horizon && nextBranchSlots.length < 3; offset++) {
          const dt = new Date(Date.UTC(y, m - 1, d + offset));
          const candidateDate = dt.toISOString().split("T")[0];

          const slots = await this.getAvailableSlots({
            organizationId,
            doctorId,
            date: candidateDate,
            branchId,
            appointmentTypeId,
            durationOverrideMinutes,
            maxSlots: 3 - nextBranchSlots.length,
            filterPastSlots: true,
            now,
          });

          for (const slot of slots) {
            if (nextBranchSlots.length >= 3) break;
            nextBranchSlots.push({
              date: candidateDate,
              doctorId,
              doctorName: requestedDoc?.fullName || "Practitioner",
              slot,
            });
          }
        }
      }
    }

    // 2. Check alternate active branches (e.g. if Noida is closed/full, check Lajpat Nagar)
    const allBranches = await db
      .select()
      .from(branches)
      .where(and(eq(branches.organizationId, organizationId), eq(branches.isActive, true)))
      .orderBy(asc(branches.createdAt));

    let typeRow: AppointmentTypeEntity | null = null;
    if (appointmentTypeId) {
      const [at] = await db
        .select()
        .from(appointmentTypes)
        .where(
          and(
            eq(appointmentTypes.organizationId, organizationId),
            eq(appointmentTypes.id, appointmentTypeId),
            eq(appointmentTypes.isActive, true)
          )
        )
        .limit(1);
      typeRow = at || null;
    }

    const otherBranches = allBranches.filter((b) => {
      if (branchId && b.id === branchId) return false;
      if (typeRow && typeRow.allowedBranchIds.length > 0 && !typeRow.allowedBranchIds.includes(b.id)) {
        return false;
      }
      return true;
    });

    if (otherBranches.length > 0) {
      const allDocs = await db
        .select()
        .from(doctors)
        .where(and(eq(doctors.organizationId, organizationId), eq(doctors.isActive, true)));
      const allAssigns = await db
        .select()
        .from(doctorBranchAssignments)
        .where(eq(doctorBranchAssignments.organizationId, organizationId));

      for (const altBranch of otherBranches) {
        if (alternateBranches.length >= 2) break;
        // Prefer requested doctor first, then other eligible practitioners
        const candidateDocs = [
          ...allDocs.filter((d) => d.id === doctorId),
          ...allDocs.filter((d) => d.id !== doctorId),
        ];

        for (const cand of candidateDocs) {
          const assign =
            allAssigns.find((a) => a.doctorId === cand.id && a.branchId === altBranch.id) || null;
          if (typeRow) {
            const ok = isPractitionerEligibleForType({
              appointmentType: typeRow,
              doctor: cand,
              assignment: assign,
              branchId: altBranch.id,
            });
            if (!ok) continue;
          } else if (assign && (!assign.isActive || assign.assignmentMode === "UNAVAILABLE")) {
            continue;
          }

          const altSlots = await this.getAvailableSlots({
            organizationId,
            doctorId: cand.id,
            date,
            branchId: altBranch.id,
            appointmentTypeId,
            durationOverrideMinutes,
            maxSlots: 3,
            filterPastSlots: true,
            now,
          });

          if (altSlots.length > 0) {
            alternateBranches.push({
              branchId: altBranch.id,
              branchName: altBranch.name,
              branchCode: altBranch.branchCode,
              doctorId: cand.id,
              doctorName: cand.fullName,
              date,
              slots: altSlots,
            });
            break;
          }
        }
      }
    }

    return { nextBranchSlots, alternateBranches };
  }

  /**
   * Creates an appointment with full branch-aware scheduling validation,
   * practitioner/appointment-type eligibility checks, contiguous duration + buffer occupancy,
   * atomic advisory + unique constraint concurrency locking, doctor approval gating,
   * branch-incharge duration override auditing, and transactional outbox notifications.
   */
  static async createAppointment(
    clinicId: string,
    input: CreateAppointmentInput,
    actor?: AppointmentActorContext
  ): Promise<{ appointment: AppointmentEntity; isDuplicate?: boolean }> {
    const now = input.now ?? new Date();
    const nowMs = now.getTime();

    // 1. Idempotency Check
    if (input.idempotencyKey && input.idempotencyKey.trim()) {
      const trimmedKey = input.idempotencyKey.trim();
      const [existing] = await db
        .select()
        .from(appointments)
        .where(
          and(
            eq(appointments.organizationId, clinicId),
            eq(appointments.idempotencyKey, trimmedKey)
          )
        )
        .limit(1);

      if (existing) {
        return { appointment: existing, isDuplicate: true };
      }
    }

    // 2. Verify patient & doctor belong to this clinic (IDOR prevention)
    const [patientRow] = await db
      .select({ id: patients.id })
      .from(patients)
      .where(and(eq(patients.organizationId, clinicId), eq(patients.id, input.patientId)))
      .limit(1);
    if (!patientRow) {
      throw new AppointmentReferenceError("Selected patient does not belong to this clinic.");
    }

    const [doctorRow] = await db
      .select()
      .from(doctors)
      .where(and(eq(doctors.organizationId, clinicId), eq(doctors.id, input.doctorId)))
      .limit(1);
    if (!doctorRow || !doctorRow.isActive) {
      throw new AppointmentReferenceError("Selected practitioner is inactive or does not belong to this clinic.");
    }

    // 3. Verify optional branchId & appointmentTypeId belong to this clinic
    let branchRow: typeof branches.$inferSelect | null = null;
    let branchAssign: typeof doctorBranchAssignments.$inferSelect | null = null;

    if (input.branchId) {
      const [br] = await db
        .select()
        .from(branches)
        .where(and(eq(branches.organizationId, clinicId), eq(branches.id, input.branchId)))
        .limit(1);
      if (!br) {
        throw new AppointmentReferenceError("Selected branch does not belong to this clinic.");
      }
      if (!br.isActive) {
        throw new SchedulingRuleError("Selected branch is currently inactive.", 400, "BRANCH_INACTIVE");
      }
      branchRow = br;

      const docAssignments = await db
        .select()
        .from(doctorBranchAssignments)
        .where(
          and(
            eq(doctorBranchAssignments.organizationId, clinicId),
            eq(doctorBranchAssignments.doctorId, input.doctorId)
          )
        );
      branchAssign = docAssignments.find((a) => a.branchId === br.id) || null;
      if (branchAssign) {
        if (!branchAssign.isActive || branchAssign.assignmentMode === "UNAVAILABLE") {
          throw new SchedulingRuleError(
            `${doctorRow.fullName} is not available at ${br.name}.`,
            400,
            "DOCTOR_UNAVAILABLE_AT_BRANCH"
          );
        }
      } else if (docAssignments.length > 0) {
        throw new SchedulingRuleError(
          `${doctorRow.fullName} is not assigned to ${br.name}.`,
          400,
          "DOCTOR_NOT_ASSIGNED_TO_BRANCH"
        );
      }
    }

    let appointmentTypeRow: AppointmentTypeEntity | null = null;
    if (input.appointmentTypeId) {
      const [at] = await db
        .select()
        .from(appointmentTypes)
        .where(
          and(
            eq(appointmentTypes.organizationId, clinicId),
            eq(appointmentTypes.id, input.appointmentTypeId)
          )
        )
        .limit(1);
      if (!at) {
        throw new AppointmentReferenceError("Selected appointment type does not belong to this clinic.");
      }
      if (!at.isActive) {
        throw new SchedulingRuleError(
          "Selected appointment type is currently inactive.",
          400,
          "APPOINTMENT_TYPE_INACTIVE"
        );
      }
      appointmentTypeRow = at;
    }

    // 4. Enforce AppointmentType eligibility, referral/existing rules, duration overrides & approval status
    let effectiveDurationMinutes = input.durationMinutes ?? 15;
    let bufferMinutes = 0;
    let durationOverrideMinutes: number | null = null;
    let durationOverrideByUserId: string | null = null;
    let durationOverrideReason: string | null = null;
    let initialStatus: AppointmentEntity["status"] = "scheduled";
    let approvalStatus: AppointmentEntity["approvalStatus"] = "NOT_REQUIRED";
    let approvedByUserId: string | null = null;
    let approvedAt: Date | null = null;
    let approvalNotes: string | null = null;

    if (appointmentTypeRow) {
      // Branch restriction
      if (
        input.branchId &&
        appointmentTypeRow.allowedBranchIds.length > 0 &&
        !appointmentTypeRow.allowedBranchIds.includes(input.branchId)
      ) {
        const recs = await this.getSchedulingRecommendations({
          organizationId: clinicId,
          doctorId: input.doctorId,
          date: input.appointmentDate,
          branchId: input.branchId,
          appointmentTypeId: appointmentTypeRow.id,
          now,
        });
        throw new SchedulingRuleError(
          `${appointmentTypeRow.name} is not offered at the selected branch.`,
          400,
          "BRANCH_NOT_ELIGIBLE",
          recs.nextBranchSlots.map((n) => n.slot),
          recs.alternateBranches
        );
      }

      // Practitioner eligibility
      const isEligible = isPractitionerEligibleForType({
        appointmentType: appointmentTypeRow,
        doctor: doctorRow,
        assignment: branchAssign,
        branchId: input.branchId ?? undefined,
      });
      if (!isEligible) {
        const recs = await this.getSchedulingRecommendations({
          organizationId: clinicId,
          doctorId: input.doctorId,
          date: input.appointmentDate,
          branchId: input.branchId,
          appointmentTypeId: appointmentTypeRow.id,
          now,
        });
        throw new SchedulingRuleError(
          `${doctorRow.fullName} is not eligible to perform ${appointmentTypeRow.name}${branchRow ? ` at ${branchRow.name}` : ""}.`,
          400,
          "PRACTITIONER_NOT_ELIGIBLE",
          recs.nextBranchSlots.map((n) => n.slot),
          recs.alternateBranches
        );
      }

      // Referral & Existing Patient rules
      if (
        appointmentTypeRow.requiresExistingPatient ||
        appointmentTypeRow.allowExistingOrReferral
      ) {
        const [priorVisit] = await db
          .select({ id: appointments.id })
          .from(appointments)
          .where(
            and(
              eq(appointments.organizationId, clinicId),
              eq(appointments.patientId, input.patientId),
              inArray(appointments.status, [
                "pending_approval",
                "scheduled",
                "arrived",
                "in_consultation",
                "completed",
              ])
            )
          )
          .limit(1);

        const hasPriorVisits = Boolean(priorVisit);
        if (appointmentTypeRow.requiresExistingPatient && !hasPriorVisits) {
          throw new SchedulingRuleError(
            `${appointmentTypeRow.name} is restricted to existing clinic patients.`,
            400,
            "EXISTING_PATIENT_REQUIRED"
          );
        }
        if (
          appointmentTypeRow.allowExistingOrReferral &&
          !hasPriorVisits &&
          !input.hasReferral
        ) {
          throw new SchedulingRuleError(
            `${appointmentTypeRow.name} requires either an existing patient record or a referral.`,
            400,
            "REFERRAL_OR_EXISTING_REQUIRED"
          );
        }
      }

      if (appointmentTypeRow.requiresReferral && !input.hasReferral) {
        throw new SchedulingRuleError(
          `${appointmentTypeRow.name} requires a clinical referral.`,
          400,
          "REFERRAL_REQUIRED"
        );
      }

      // Duration & Buffer
      bufferMinutes = appointmentTypeRow.bufferAfterMinutes ?? 0;
      if (
        input.durationMinutes !== null &&
        input.durationMinutes !== undefined &&
        input.durationMinutes !== appointmentTypeRow.durationMinutes
      ) {
        const canOverride =
          actor &&
          clinicRoles[actor.role]?.authorize({ appointment: ["override_duration"] }).success ===
            true;
        if (!canOverride) {
          throw new SchedulingRuleError(
            `Overriding slot duration from ${appointmentTypeRow.durationMinutes}m to ${input.durationMinutes}m requires Branch Incharge, Admin, or Owner permission.`,
            403,
            "DURATION_OVERRIDE_FORBIDDEN"
          );
        }
        effectiveDurationMinutes = input.durationMinutes;
        durationOverrideMinutes = input.durationMinutes;
        durationOverrideByUserId = actor.userId;
        durationOverrideReason =
          input.durationOverrideReason?.trim() ||
          `Supervisor duration override (${appointmentTypeRow.durationMinutes}m -> ${input.durationMinutes}m)`;
      } else {
        effectiveDurationMinutes = appointmentTypeRow.durationMinutes;
      }

      // Doctor Approval workflow (e.g. Custom Made Ocular Prosthesis)
      if (appointmentTypeRow.requiresDoctorApproval) {
        let canAutoApprove = false;
        if (
          input.approveImmediately &&
          actor &&
          clinicRoles[actor.role]?.authorize({ appointment: ["approve"] }).success
        ) {
          if (actor.role === "owner") {
            canAutoApprove = true;
          } else if (actor.role === "doctor") {
            const [actorDoc] = await db
              .select({ id: doctors.id })
              .from(doctors)
              .where(
                and(eq(doctors.organizationId, clinicId), eq(doctors.userId, actor.userId))
              )
              .limit(1);
            if (actorDoc && actorDoc.id === input.doctorId) {
              canAutoApprove = true;
            }
          }
        }

        if (canAutoApprove && actor) {
          initialStatus = "scheduled";
          approvalStatus = "APPROVED";
          approvedByUserId = actor.userId;
          approvedAt = now;
          approvalNotes = "Approved at creation by authorized practitioner";
        } else {
          initialStatus = "pending_approval";
          approvalStatus = "PENDING";
        }
      }
    } else if (
      input.durationMinutes !== null &&
      input.durationMinutes !== undefined &&
      input.durationOverrideReason &&
      actor &&
      clinicRoles[actor.role]?.authorize({ appointment: ["override_duration"] }).success
    ) {
      durationOverrideMinutes = input.durationMinutes;
      durationOverrideByUserId = actor.userId;
      durationOverrideReason = input.durationOverrideReason.trim();
    }

    // 5. Fetch clinic/branch timezone for slot normalization
    const [profile] = await db
      .select({ timezone: clinicProfiles.timezone })
      .from(clinicProfiles)
      .where(eq(clinicProfiles.organizationId, clinicId))
      .limit(1);
    const timeZone = branchRow?.timezone || profile?.timezone || "Asia/Kolkata";

    // Normalize timestamps (accounting for duration + post-slot buffer occupancy)
    let parsedStart: Date | null = null;
    let parsedEnd: Date | null = null;

    if (input.slotStart) {
      parsedStart = input.slotStart instanceof Date ? input.slotStart : new Date(input.slotStart);
    } else if (input.appointmentDate && input.timeSlot) {
      parsedStart = localToUtc(input.appointmentDate, input.timeSlot, timeZone);
    }

    const totalOccupancyMinutes = effectiveDurationMinutes + bufferMinutes;
    if (input.slotEnd) {
      parsedEnd = input.slotEnd instanceof Date ? input.slotEnd : new Date(input.slotEnd);
      // Ensure bufferMinutes is also honored if caller didn't add buffer to slotEnd
      if (parsedStart && bufferMinutes > 0) {
        const minRequiredEnd = new Date(parsedStart.getTime() + totalOccupancyMinutes * 60 * 1000);
        if (parsedEnd.getTime() < minRequiredEnd.getTime()) {
          parsedEnd = minRequiredEnd;
        }
      }
    } else if (parsedStart) {
      parsedEnd = new Date(parsedStart.getTime() + totalOccupancyMinutes * 60 * 1000);
    }

    // 6. Branch-aware scheduling rules enforcement (Holidays, Sunday closure, Booking window, Visit Calendars, 48h Notice)
    if (branchRow || appointmentTypeRow) {
      const slotCheck = await this.getAvailableSlotsWithContext({
        organizationId: clinicId,
        doctorId: input.doctorId,
        date: input.appointmentDate,
        branchId: input.branchId,
        appointmentTypeId: input.appointmentTypeId,
        durationOverrideMinutes: durationOverrideMinutes ?? effectiveDurationMinutes,
        maxSlots: 50,
        filterPastSlots: false,
        enforceAdvanceNotice: false, // We check exact parsedStart notice explicitly below
        now,
      });

      if (slotCheck.unavailableCode && slotCheck.unavailableCode !== "NO_SCHEDULE_FOR_DATE") {
        const recs = await this.getSchedulingRecommendations({
          organizationId: clinicId,
          doctorId: input.doctorId,
          date: input.appointmentDate,
          branchId: input.branchId,
          appointmentTypeId: input.appointmentTypeId,
          durationOverrideMinutes: durationOverrideMinutes ?? effectiveDurationMinutes,
          now,
        });
        throw new SchedulingRuleError(
          slotCheck.unavailableReason || "Selected date is unavailable for booking.",
          slotCheck.unavailableCode === "BOOKING_WINDOW_EXCEEDED" ? 400 : 409,
          slotCheck.unavailableCode,
          recs.nextBranchSlots.map((n) => n.slot),
          recs.alternateBranches
        );
      }

      if (slotCheck.unavailableCode === "NO_SCHEDULE_FOR_DATE") {
        const recs = await this.getSchedulingRecommendations({
          organizationId: clinicId,
          doctorId: input.doctorId,
          date: input.appointmentDate,
          branchId: input.branchId,
          appointmentTypeId: input.appointmentTypeId,
          durationOverrideMinutes: durationOverrideMinutes ?? effectiveDurationMinutes,
          now,
        });
        throw new SchedulingRuleError(
          slotCheck.unavailableReason || "Practitioner has no scheduled shift on this date.",
          409,
          "NO_SCHEDULE_FOR_DATE",
          recs.nextBranchSlots.map((n) => n.slot),
          recs.alternateBranches
        );
      }

      // Enforce minAdvanceNoticeHours (e.g. 48h for Dr. Rajeev)
      const effectiveMinNoticeHours = Math.max(
        doctorRow.minAdvanceNoticeHours || 0,
        branchAssign?.minNoticeHours || 0
      );
      if (
        effectiveMinNoticeHours > 0 &&
        parsedStart &&
        parsedStart.getTime() < nowMs + effectiveMinNoticeHours * 3_600_000
      ) {
        const recs = await this.getSchedulingRecommendations({
          organizationId: clinicId,
          doctorId: input.doctorId,
          date: input.appointmentDate,
          branchId: input.branchId,
          appointmentTypeId: input.appointmentTypeId,
          durationOverrideMinutes: durationOverrideMinutes ?? effectiveDurationMinutes,
          now,
        });
        throw new SchedulingRuleError(
          `${doctorRow.fullName} requires at least ${effectiveMinNoticeHours} hours advance notice for scheduled visits.`,
          400,
          "ADVANCE_NOTICE_REQUIRED",
          recs.nextBranchSlots.map((n) => n.slot),
          recs.alternateBranches
        );
      }
    } else if (parsedStart) {
      // Even in legacy non-branch mode, still respect clinic-wide national holidays
      const [globalHoliday] = await db
        .select()
        .from(clinicHolidays)
        .where(
          and(
            eq(clinicHolidays.organizationId, clinicId),
            eq(clinicHolidays.holidayDate, input.appointmentDate),
            eq(clinicHolidays.isActive, true),
            isNull(clinicHolidays.branchId)
          )
        )
        .limit(1);
      if (globalHoliday) {
        throw new SchedulingRuleError(
          `Clinic is closed on ${input.appointmentDate} (${globalHoliday.name}).`,
          409,
          "HOLIDAY_CLOSED"
        );
      }
    }

    // 7. Calculate sequential token number if not supplied
    const tokenNumber = input.tokenNumber || Math.floor(Math.random() * 90 + 10);

    // 8. Atomic write with per-doctor advisory lock, block & overlap checks, partial unique index, and Transactional Outbox
    try {
      return await db.transaction(async (tx) => {
        // Serialize concurrent bookings for same (clinicId, doctorId) to prevent variable-duration overlap races
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtext(${`${clinicId}:${input.doctorId}`}))`
        );

        if (parsedStart && parsedEnd) {
          // A. Check doctor_slot_blocks
          const blockWhere = [
            eq(doctorSlotBlocks.organizationId, clinicId),
            eq(doctorSlotBlocks.doctorId, input.doctorId),
            lt(doctorSlotBlocks.startAt, parsedEnd),
            gt(doctorSlotBlocks.endAt, parsedStart),
          ];
          if (input.branchId) {
            blockWhere.push(
              or(eq(doctorSlotBlocks.branchId, input.branchId), isNull(doctorSlotBlocks.branchId))!
            );
          }
          const conflictingBlocks = await tx
            .select()
            .from(doctorSlotBlocks)
            .where(and(...blockWhere))
            .limit(1);

          if (conflictingBlocks.length > 0) {
            throw new SlotBlockedError(conflictingBlocks[0].reason || undefined);
          }

          // B. Check overlapping active appointments (catches 45m+15m buffer & variable-length overlaps!)
          const overlappingApts = await tx
            .select({
              id: appointments.id,
              timeSlot: appointments.timeSlot,
              slotStart: appointments.slotStart,
              slotEnd: appointments.slotEnd,
            })
            .from(appointments)
            .where(
              and(
                eq(appointments.organizationId, clinicId),
                eq(appointments.doctorId, input.doctorId),
                inArray(appointments.status, [
                  "pending_approval",
                  "scheduled",
                  "arrived",
                  "in_consultation",
                ]),
                lt(appointments.slotStart, parsedEnd),
                gt(
                  sql`COALESCE(${appointments.slotEnd}, ${appointments.slotStart} + (COALESCE(${appointments.durationMinutes}, 15) + COALESCE(${appointments.bufferMinutes}, 0)) * INTERVAL '1 minute')`,
                  parsedStart.toISOString()
                )
              )
            )
            .limit(1);

          if (overlappingApts.length > 0) {
            throw new SlotConflictError(
              `Dr. slot at ${input.timeSlot} (${input.appointmentDate}) overlaps an existing ${overlappingApts[0].timeSlot} booking.`
            );
          }
        }

        const [newAppointment] = await tx
          .insert(appointments)
          .values({
            organizationId: clinicId,
            branchId: input.branchId || null,
            appointmentTypeId: input.appointmentTypeId || null,
            durationMinutes: effectiveDurationMinutes,
            bufferMinutes,
            patientId: input.patientId,
            doctorId: input.doctorId,
            department: input.department.trim(),
            appointmentDate: input.appointmentDate,
            timeSlot: input.timeSlot,
            slotStart: parsedStart,
            slotEnd: parsedEnd,
            source: input.source || "WEB",
            idempotencyKey: input.idempotencyKey?.trim() || null,
            tokenNumber,
            priority: input.priority || "normal",
            chiefComplaints: input.chiefComplaints?.trim() || null,
            consultationFee: input.consultationFee || "500.00",
            status: initialStatus,
            approvalStatus,
            approvedByUserId,
            approvedAt,
            approvalNotes,
            durationOverrideMinutes,
            durationOverrideByUserId,
            durationOverrideReason,
          })
          .returning();

        // Immutable audit trail for Branch Incharge slot duration overrides
        if (durationOverrideMinutes !== null && actor) {
          await tx.insert(auditLogs).values({
            organizationId: clinicId,
            branchId: input.branchId || null,
            actorUserId: actor.userId,
            userEmail: actor.userEmail || "staff@clinic.local",
            userRole: actor.role,
            action: "SLOT_DURATION_OVERRIDE",
            module: "appointments",
            entityType: "appointment",
            entityId: newAppointment.id,
            oldData: {
              durationMinutes: appointmentTypeRow?.durationMinutes ?? null,
              bufferMinutes,
            },
            newData: {
              durationOverrideMinutes,
              bufferMinutes,
              totalOccupancyMinutes,
              reason: durationOverrideReason,
            },
          });
        }

        // Enqueue outbox event inside same transaction
        await enqueueWebhookEvent(tx, {
          organizationId: clinicId,
          eventType:
            initialStatus === "pending_approval"
              ? "appointment.pending_approval"
              : "appointment.confirmed",
          payload: {
            appointmentId: newAppointment.id,
            branchId: newAppointment.branchId,
            appointmentTypeId: newAppointment.appointmentTypeId,
            doctorId: newAppointment.doctorId,
            patientId: newAppointment.patientId,
            appointmentDate: newAppointment.appointmentDate,
            timeSlot: newAppointment.timeSlot,
            durationMinutes: newAppointment.durationMinutes,
            bufferMinutes: newAppointment.bufferMinutes,
            approvalStatus: newAppointment.approvalStatus,
            slotStart: newAppointment.slotStart ? newAppointment.slotStart.toISOString() : null,
            slotEnd: newAppointment.slotEnd ? newAppointment.slotEnd.toISOString() : null,
            source: newAppointment.source,
          },
        });

        return { appointment: newAppointment, isDuplicate: false };
      });
    } catch (err: any) {
      if (err instanceof SlotBlockedError) {
        let suggestedSlots: AvailableSlot[] = [];
        let alternateBranches: AlternateBranchRecommendation[] = [];
        try {
          suggestedSlots = await AppointmentDomainService.getAvailableSlots({
            organizationId: clinicId,
            doctorId: input.doctorId,
            date: input.appointmentDate,
            branchId: input.branchId,
            appointmentTypeId: input.appointmentTypeId,
            durationOverrideMinutes: durationOverrideMinutes ?? undefined,
            maxSlots: 3,
            filterPastSlots: true,
            now,
          });
          if (suggestedSlots.length === 0) {
            const recs = await this.getSchedulingRecommendations({
              organizationId: clinicId,
              doctorId: input.doctorId,
              date: input.appointmentDate,
              branchId: input.branchId,
              appointmentTypeId: input.appointmentTypeId,
              now,
            });
            suggestedSlots = recs.nextBranchSlots.map((n) => n.slot);
            alternateBranches = recs.alternateBranches;
          }
        } catch {
          suggestedSlots = [];
        }
        throw new SlotBlockedError(err.reason, suggestedSlots, alternateBranches);
      }

      if (err instanceof SlotConflictError) {
        let suggestedSlots: AvailableSlot[] = [];
        let alternateBranches: AlternateBranchRecommendation[] = [];
        try {
          suggestedSlots = await AppointmentDomainService.getAvailableSlots({
            organizationId: clinicId,
            doctorId: input.doctorId,
            date: input.appointmentDate,
            branchId: input.branchId,
            appointmentTypeId: input.appointmentTypeId,
            durationOverrideMinutes: durationOverrideMinutes ?? undefined,
            maxSlots: 3,
            filterPastSlots: true,
            now,
          });
          if (suggestedSlots.length === 0) {
            const recs = await this.getSchedulingRecommendations({
              organizationId: clinicId,
              doctorId: input.doctorId,
              date: input.appointmentDate,
              branchId: input.branchId,
              appointmentTypeId: input.appointmentTypeId,
              now,
            });
            suggestedSlots = recs.nextBranchSlots.map((n) => n.slot);
            alternateBranches = recs.alternateBranches;
          }
        } catch {
          suggestedSlots = [];
        }
        throw new SlotConflictError(err.message, suggestedSlots, alternateBranches);
      }

      const code = err.code || err.cause?.code;
      const detail = String(err.detail || err.message || "");

      if (code === "23505") {
        // Check if conflict was on the idempotency key index
        if (detail.includes("idempotency_key") || err.constraint?.includes("idempotency")) {
          if (input.idempotencyKey) {
            const [existing] = await db
              .select()
              .from(appointments)
              .where(
                and(
                  eq(appointments.organizationId, clinicId),
                  eq(appointments.idempotencyKey, input.idempotencyKey.trim())
                )
              )
              .limit(1);

            if (existing) {
              return { appointment: existing, isDuplicate: true };
            }
          }
        }

        // Concurrency index conflict: slot is already booked
        let suggestedSlots: AvailableSlot[] = [];
        let alternateBranches: AlternateBranchRecommendation[] = [];
        try {
          suggestedSlots = await AppointmentDomainService.getAvailableSlots({
            organizationId: clinicId,
            doctorId: input.doctorId,
            date: input.appointmentDate,
            branchId: input.branchId,
            appointmentTypeId: input.appointmentTypeId,
            maxSlots: 3,
            filterPastSlots: true,
            now,
          });
          if (suggestedSlots.length === 0) {
            const recs = await this.getSchedulingRecommendations({
              organizationId: clinicId,
              doctorId: input.doctorId,
              date: input.appointmentDate,
              branchId: input.branchId,
              appointmentTypeId: input.appointmentTypeId,
              now,
            });
            suggestedSlots = recs.nextBranchSlots.map((n) => n.slot);
            alternateBranches = recs.alternateBranches;
          }
        } catch {
          suggestedSlots = [];
        }

        if (
          detail.includes("slot_start") ||
          detail.includes("slot_concurrency") ||
          err.constraint?.includes("concurrency")
        ) {
          throw new SlotConflictError(
            `Dr. slot at ${input.timeSlot} (${input.appointmentDate}) is already booked by another patient.`,
            suggestedSlots,
            alternateBranches
          );
        }

        throw new SlotConflictError(undefined, suggestedSlots, alternateBranches);
      }

      throw err;
    }
  }

  /**
   * Alias for createAppointment satisfying bookAppointment API contract.
   */
  static async bookAppointment(
    clinicId: string,
    input: CreateAppointmentInput,
    actor?: AppointmentActorContext
  ): Promise<{ appointment: AppointmentEntity; isDuplicate?: boolean }> {
    return this.createAppointment(clinicId, input, actor);
  }

  /**
   * Explicit Doctor Approval / Rejection workflow for appointments with requiresDoctorApproval
   * (e.g. Custom Made Ocular Prosthesis pending Dr. Rajeev's explicit sign-off).
   */
  static async reviewAppointmentApproval(
    clinicId: string,
    appointmentId: string,
    input: {
      action: "APPROVE" | "REJECT";
      notes?: string | null;
      reason?: string | null;
      actor: AppointmentActorContext;
    }
  ): Promise<AppointmentEntity | null> {
    const canApprove =
      clinicRoles[input.actor.role]?.authorize({ appointment: ["approve"] }).success === true;
    if (!canApprove) {
      throw new SchedulingRuleError(
        "Insufficient permissions: only an authorized practitioner or owner may approve appointments.",
        403,
        "APPROVAL_FORBIDDEN"
      );
    }

    const existing = await this.getAppointmentById(clinicId, appointmentId);
    if (!existing) return null;

    if (existing.status !== "pending_approval" && existing.approvalStatus !== "PENDING") {
      throw new SchedulingRuleError(
        `Appointment is already in '${existing.status}' (${existing.approvalStatus}) state.`,
        409,
        "INVALID_APPROVAL_STATE"
      );
    }

    // If caller is a doctor (not owner), verify they are the assigned/preferred practitioner
    if (input.actor.role === "doctor") {
      const [actorDoc] = await db
        .select({ id: doctors.id })
        .from(doctors)
        .where(
          and(
            eq(doctors.organizationId, clinicId),
            eq(doctors.userId, input.actor.userId)
          )
        )
        .limit(1);

      if (!actorDoc || actorDoc.id !== existing.doctorId) {
        throw new SchedulingRuleError(
          "Only the assigned practitioner may approve or reject this appointment request.",
          403,
          "APPROVAL_FORBIDDEN"
        );
      }
    }

    const now = new Date();
    const isApprove = input.action === "APPROVE";

    return await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(appointments)
        .set({
          status: isApprove ? "scheduled" : "cancelled",
          approvalStatus: isApprove ? "APPROVED" : "REJECTED",
          approvedByUserId: input.actor.userId,
          approvedAt: now,
          approvalNotes: input.notes?.trim() || null,
          cancellationReason: !isApprove
            ? input.reason?.trim() || input.notes?.trim() || "Rejected by practitioner"
            : existing.cancellationReason,
          updatedAt: now,
        })
        .where(and(eq(appointments.organizationId, clinicId), eq(appointments.id, appointmentId)))
        .returning();

      await tx.insert(auditLogs).values({
        organizationId: clinicId,
        branchId: existing.branchId || null,
        actorUserId: input.actor.userId,
        userEmail: input.actor.userEmail || "doctor@clinic.local",
        userRole: input.actor.role,
        action: isApprove ? "APPOINTMENT_APPROVED" : "APPOINTMENT_REJECTED",
        module: "appointments",
        entityType: "appointment",
        entityId: appointmentId,
        oldData: { status: existing.status, approvalStatus: existing.approvalStatus },
        newData: {
          status: updated.status,
          approvalStatus: updated.approvalStatus,
          notes: input.notes?.trim() || null,
          reason: input.reason?.trim() || null,
        },
      });

      await enqueueWebhookEvent(tx, {
        organizationId: clinicId,
        eventType: isApprove ? "appointment.confirmed" : "appointment.approval_rejected",
        payload: {
          appointmentId: updated.id,
          doctorId: updated.doctorId,
          patientId: updated.patientId,
          branchId: updated.branchId,
          appointmentDate: updated.appointmentDate,
          timeSlot: updated.timeSlot,
          approvalStatus: updated.approvalStatus,
          notes: input.notes?.trim() || null,
          reason: input.reason?.trim() || null,
        },
      });

      return updated;
    });
  }

  /**
   * Reschedules an existing appointment to a new date/time with outbox notification.
   */
  static async rescheduleAppointment(
    clinicId: string,
    appointmentId: string,
    input: {
      appointmentDate: string;
      timeSlot: string;
      slotStart?: Date | string | null;
      slotEnd?: Date | string | null;
    },
    actor?: AppointmentActorContext
  ): Promise<AppointmentEntity | null> {
    return this.updateAppointment(
      clinicId,
      appointmentId,
      {
        appointmentDate: input.appointmentDate,
        timeSlot: input.timeSlot,
        slotStart: input.slotStart,
        slotEnd: input.slotEnd,
      },
      actor
    );
  }

  /**
   * Updates an existing appointment with IDOR protection, approval gating,
   * duration override permission & audit trail, and transactional outbox.
   */
  static async updateAppointment(
    clinicId: string,
    appointmentId: string,
    input: UpdateAppointmentInput,
    actor?: AppointmentActorContext
  ): Promise<AppointmentEntity | null> {
    const isRescheduling = Boolean(input.appointmentDate || input.timeSlot || input.slotStart);

    // Fetch existing appointment to guarantee accurate tenant checks, doctor association, and slot recalculation
    const existing = await AppointmentDomainService.getAppointmentById(clinicId, appointmentId);
    if (!existing) {
      return null;
    }

    // Prevent bypassing doctor approval via raw status PATCH
    if (
      existing.status === "pending_approval" &&
      input.status &&
      input.status !== "pending_approval" &&
      input.status !== "cancelled"
    ) {
      throw new SchedulingRuleError(
        "This appointment requires explicit practitioner approval before it can be confirmed or checked in.",
        409,
        "APPROVAL_REQUIRED"
      );
    }

    const updateValues: Partial<NewAppointmentEntity> = {
      updatedAt: new Date(),
    };

    if (input.appointmentDate !== undefined) updateValues.appointmentDate = input.appointmentDate;
    if (input.timeSlot !== undefined) updateValues.timeSlot = input.timeSlot;
    if (input.status !== undefined) updateValues.status = input.status;
    if (input.priority !== undefined) updateValues.priority = input.priority;
    if (input.chiefComplaints !== undefined) updateValues.chiefComplaints = input.chiefComplaints;
    if (input.consultationFee !== undefined) updateValues.consultationFee = input.consultationFee;
    if (input.isPaid !== undefined) updateValues.isPaid = input.isPaid;
    if (input.cancellationReason !== undefined) {
      updateValues.cancellationReason = input.cancellationReason;
    }

    // Handle duration override on update
    let effectiveDurationMins =
      existing.durationMinutes && existing.durationMinutes > 0 ? existing.durationMinutes : 15;
    const bufferMins = existing.bufferMinutes ?? 0;
    let durationOverrideChanged = false;

    if (
      input.durationMinutes !== undefined &&
      input.durationMinutes !== null &&
      input.durationMinutes !== existing.durationMinutes
    ) {
      const canOverride =
        actor &&
        clinicRoles[actor.role]?.authorize({ appointment: ["override_duration"] }).success === true;
      if (!canOverride) {
        throw new SchedulingRuleError(
          "Slot duration override requires Branch Incharge, Admin, or Owner permission.",
          403,
          "DURATION_OVERRIDE_FORBIDDEN"
        );
      }
      effectiveDurationMins = input.durationMinutes;
      updateValues.durationMinutes = input.durationMinutes;
      updateValues.durationOverrideMinutes = input.durationMinutes;
      updateValues.durationOverrideByUserId = actor.userId;
      updateValues.durationOverrideReason =
        input.durationOverrideReason?.trim() || "Supervisor duration override";
      durationOverrideChanged = true;
    }

    const targetDate = input.appointmentDate || existing.appointmentDate;
    const targetTime = input.timeSlot || existing.timeSlot;

    let parsedStart: Date | null = null;
    let parsedEnd: Date | null = null;

    if (input.slotStart !== undefined) {
      parsedStart = input.slotStart
        ? input.slotStart instanceof Date
          ? input.slotStart
          : new Date(input.slotStart)
        : null;
      updateValues.slotStart = parsedStart;
    }

    if (input.slotEnd !== undefined) {
      parsedEnd = input.slotEnd
        ? input.slotEnd instanceof Date
          ? input.slotEnd
          : new Date(input.slotEnd)
        : null;
      updateValues.slotEnd = parsedEnd;
    }

    if ((isRescheduling || durationOverrideChanged) && !input.slotStart) {
      let timeZone = "Asia/Kolkata";
      if (existing.branchId) {
        const [br] = await db
          .select({ timezone: branches.timezone })
          .from(branches)
          .where(eq(branches.id, existing.branchId))
          .limit(1);
        if (br?.timezone) timeZone = br.timezone;
      } else {
        const [profile] = await db
          .select({ timezone: clinicProfiles.timezone })
          .from(clinicProfiles)
          .where(eq(clinicProfiles.organizationId, clinicId))
          .limit(1);
        if (profile?.timezone) timeZone = profile.timezone;
      }

      parsedStart = localToUtc(targetDate, targetTime, timeZone);
      parsedEnd = input.slotEnd
        ? parsedEnd
        : new Date(parsedStart.getTime() + (effectiveDurationMins + bufferMins) * 60 * 1000);

      updateValues.slotStart = parsedStart;
      updateValues.slotEnd = parsedEnd;
    }

    // Enforce branch scheduling rules if rescheduling a branch-scoped appointment
    if (isRescheduling && existing.branchId) {
      const slotCheck = await this.getAvailableSlotsWithContext({
        organizationId: clinicId,
        doctorId: existing.doctorId,
        date: targetDate,
        branchId: existing.branchId,
        appointmentTypeId: existing.appointmentTypeId,
        durationOverrideMinutes: effectiveDurationMins,
        maxSlots: 50,
        filterPastSlots: false,
        enforceAdvanceNotice: false,
      });
      if (slotCheck.unavailableCode) {
        throw new SchedulingRuleError(
          slotCheck.unavailableReason || "Selected reschedule date is unavailable.",
          409,
          slotCheck.unavailableCode
        );
      }
    }

    try {
      return await db.transaction(async (tx) => {
        if ((isRescheduling || durationOverrideChanged) && parsedStart && parsedEnd) {
          await tx.execute(
            sql`SELECT pg_advisory_xact_lock(hashtext(${`${clinicId}:${existing.doctorId}`}))`
          );

          const blockWhere = [
            eq(doctorSlotBlocks.organizationId, clinicId),
            eq(doctorSlotBlocks.doctorId, existing.doctorId),
            lt(doctorSlotBlocks.startAt, parsedEnd),
            gt(doctorSlotBlocks.endAt, parsedStart),
          ];
          if (existing.branchId) {
            blockWhere.push(
              or(eq(doctorSlotBlocks.branchId, existing.branchId), isNull(doctorSlotBlocks.branchId))!
            );
          }

          const conflictingBlocks = await tx
            .select()
            .from(doctorSlotBlocks)
            .where(and(...blockWhere))
            .limit(1);

          if (conflictingBlocks.length > 0) {
            throw new SlotBlockedError(conflictingBlocks[0].reason || undefined);
          }

          const overlappingApts = await tx
            .select({ id: appointments.id, timeSlot: appointments.timeSlot })
            .from(appointments)
            .where(
              and(
                eq(appointments.organizationId, clinicId),
                eq(appointments.doctorId, existing.doctorId),
                sql`${appointments.id} <> ${appointmentId}`,
                inArray(appointments.status, [
                  "pending_approval",
                  "scheduled",
                  "arrived",
                  "in_consultation",
                ]),
                lt(appointments.slotStart, parsedEnd),
                gt(
                  sql`COALESCE(${appointments.slotEnd}, ${appointments.slotStart} + (COALESCE(${appointments.durationMinutes}, 15) + COALESCE(${appointments.bufferMinutes}, 0)) * INTERVAL '1 minute')`,
                  parsedStart.toISOString()
                )
              )
            )
            .limit(1);

          if (overlappingApts.length > 0) {
            throw new SlotConflictError(
              `Dr. slot at ${targetTime} (${targetDate}) overlaps an existing ${overlappingApts[0].timeSlot} booking.`
            );
          }
        }

        const [updated] = await tx
          .update(appointments)
          .set(updateValues)
          .where(and(eq(appointments.organizationId, clinicId), eq(appointments.id, appointmentId)))
          .returning();

        if (durationOverrideChanged && actor && updated) {
          await tx.insert(auditLogs).values({
            organizationId: clinicId,
            branchId: existing.branchId || null,
            actorUserId: actor.userId,
            userEmail: actor.userEmail || "staff@clinic.local",
            userRole: actor.role,
            action: "SLOT_DURATION_OVERRIDE",
            module: "appointments",
            entityType: "appointment",
            entityId: appointmentId,
            oldData: { durationMinutes: existing.durationMinutes },
            newData: {
              durationOverrideMinutes: effectiveDurationMins,
              reason: updateValues.durationOverrideReason,
            },
          });
        }

        if (updated && isRescheduling) {
          await enqueueWebhookEvent(tx, {
            organizationId: clinicId,
            eventType: "appointment.rescheduled",
            payload: {
              appointmentId: updated.id,
              doctorId: updated.doctorId,
              patientId: updated.patientId,
              branchId: updated.branchId,
              appointmentDate: updated.appointmentDate,
              timeSlot: updated.timeSlot,
              slotStart: updated.slotStart ? updated.slotStart.toISOString() : null,
              slotEnd: updated.slotEnd ? updated.slotEnd.toISOString() : null,
            },
          });
        }

        return updated || null;
      });
    } catch (err: any) {
      if (err instanceof SlotBlockedError) {
        let suggestedSlots: AvailableSlot[] = [];
        try {
          suggestedSlots = await AppointmentDomainService.getAvailableSlots({
            organizationId: clinicId,
            doctorId: existing.doctorId,
            date: targetDate,
            branchId: existing.branchId,
            appointmentTypeId: existing.appointmentTypeId,
            maxSlots: 3,
            filterPastSlots: true,
          });
        } catch {
          suggestedSlots = [];
        }
        throw new SlotBlockedError(err.reason, suggestedSlots);
      }

      if (err instanceof SlotConflictError) {
        let suggestedSlots: AvailableSlot[] = [];
        try {
          suggestedSlots = await AppointmentDomainService.getAvailableSlots({
            organizationId: clinicId,
            doctorId: existing.doctorId,
            date: targetDate,
            branchId: existing.branchId,
            appointmentTypeId: existing.appointmentTypeId,
            maxSlots: 3,
            filterPastSlots: true,
          });
        } catch {
          suggestedSlots = [];
        }
        throw new SlotConflictError(err.message, suggestedSlots);
      }

      const code = err.code || err.cause?.code;
      if (code === "23505") {
        let suggestedSlots: AvailableSlot[] = [];
        try {
          suggestedSlots = await AppointmentDomainService.getAvailableSlots({
            organizationId: clinicId,
            doctorId: existing.doctorId,
            date: targetDate,
            branchId: existing.branchId,
            appointmentTypeId: existing.appointmentTypeId,
            maxSlots: 3,
            filterPastSlots: true,
          });
        } catch {
          suggestedSlots = [];
        }
        throw new SlotConflictError(
          `Dr. slot at ${targetTime} (${targetDate}) is already booked by another patient.`,
          suggestedSlots
        );
      }
      throw err;
    }
  }

  /**
   * Cancels an appointment, instantly releasing the concurrency lock and enqueuing outbox event.
   */
  static async cancelAppointment(
    clinicId: string,
    appointmentId: string,
    reason?: string
  ): Promise<AppointmentEntity | null> {
    return await db.transaction(async (tx) => {
      const [cancelled] = await tx
        .update(appointments)
        .set({
          status: "cancelled",
          cancellationReason: reason?.trim() || null,
          updatedAt: new Date(),
        })
        .where(and(eq(appointments.organizationId, clinicId), eq(appointments.id, appointmentId)))
        .returning();

      if (cancelled) {
        await enqueueWebhookEvent(tx, {
          organizationId: clinicId,
          eventType: "appointment.cancelled",
          payload: {
            appointmentId: cancelled.id,
            doctorId: cancelled.doctorId,
            patientId: cancelled.patientId,
            branchId: cancelled.branchId,
            appointmentDate: cancelled.appointmentDate,
            timeSlot: cancelled.timeSlot,
            reason: cancelled.cancellationReason,
          },
        });
      }

      return cancelled || null;
    });
  }
}
