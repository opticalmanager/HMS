import "server-only";
import crypto from "node:crypto";
import { eq, and, or, desc, asc, lt, gt, lte, gte, sql, inArray, isNull, isNotNull } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { getOrSetCache } from "@/lib/server-cache";
import {
  appointments,
  appointmentReschedules,
  type AppointmentEntity,
  type NewAppointmentEntity,
  type PendingReschedulePayload,
} from "@/db/schema/appointments";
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
import { enquiryTickets, type EnquiryTicketEntity } from "@/db/schema/enquiry-tickets";
import { waitlistEntries } from "@/db/schema/waitlist";
import { opdConsultations } from "@/db/schema/clinical";
import { prescriptions } from "@/db/schema/prescriptions";
import { auditLogs } from "@/db/schema/audit";
import { carePlans } from "@/db/schema/care-plans";
import { member, user } from "@/db/schema/auth";
import { staffAccessControls } from "@/db/schema/staff";
import { staffNotifications } from "@/db/schema/notifications";
import { publishStaffNotification } from "@/lib/realtime/notification-bus";
import { clinicRoles, type ClinicRole } from "@/lib/auth-permissions";
import { isPractitionerEligibleForType } from "./appointment-type-service";
import { enqueueWebhookEvent } from "./notification-service";
import { env } from "@/lib/env";
import { WaitlistService } from "./waitlist-service";
import {
  isValidCalendarDate,
  getLocalDateString,
  diffCalendarDays,
} from "./schedule-service";

export interface AppointmentWithDetails extends AppointmentEntity {
  patientName?: string | null;
  patientPhone?: string | null;
  patientPhoneE164?: string | null;
  patientUhid?: string | null;
  patientGender?: string | null;
  patientAge?: number | null;
  patientAgeGroup?: string | null;
  patientIsFrequentRescheduler?: boolean | null;
  patientRescheduleCount90d?: number | null;
  patientSpecialRequirements?: string | null;
  patientAllergies?: string[] | string | null;
  doctorName?: string | null;
  doctorSpecialty?: string | null;
  branchName?: string | null;
  branchCode?: string | null;
  branchAddress?: string | null;
  appointmentTypeName?: string | null;
  appointmentTypeCode?: string | null;
  appointmentTypeCategory?: string | null;
  appointmentTypePreRegMode?: string | null;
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
  userName?: string;
}

/**
 * Drizzle transaction handle type, used to compose multiple domain writes
 * (e.g. recurring series) into a single atomic PostgreSQL transaction.
 */
export type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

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
  code: string;
  status = 400;
  constructor(message: string, code = "APPOINTMENT_INVALID_REF") {
    super(message);
    this.name = "AppointmentReferenceError";
    this.code = code;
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
  referralSource?: string | null;
  referringDoctorName?: string | null;
  referringClinicName?: string | null;
  referralNotes?: string | null;
  communicationConsent?: boolean;
  approveImmediately?: boolean;
  enforceAdvanceNotice?: boolean;
  isWalkIn?: boolean;
  department: string;
  appointmentDate: string; // YYYY-MM-DD
  timeSlot: string; // HH:mm
  slotStart?: Date | string | null;
  slotEnd?: Date | string | null;
  source?: "WEB" | "WHATSAPP" | "VOICE_DOGRAH";
  visitType?: "ON_CENTRE" | "TELECOMMUNICATION";
  bookingChannel?: AppointmentEntity["bookingChannel"];
  enquiryTicketId?: string | null;
  waitlistEntryId?: string | null;
  idempotencyKey?: string | null;
  tokenNumber?: number;
  priority?: "normal" | "urgent" | "emergency";
  chiefComplaints?: string | null;
  consultationFee?: string;
  seriesId?: string | null;
  sessionNumber?: number | null;
  totalSessions?: number | null;
  /** Optional per-session note for multi-session therapy / care plan appointments. */
  sessionNotes?: string | null;
  /**
   * Optional existing DRAFT care plan to schedule. When supplied to
   * createRecurringAppointments, the plan id becomes the seriesId and the plan is activated.
   */
  carePlanId?: string | null;
  /**
   * When true, do not auto-create a CRM enquiry ticket for this appointment.
   * If `enquiryTicketId` is supplied it is still linked (without mutating the ticket).
   * Used for sessions 2..N of a recurring series so one ticket covers the whole plan.
   */
  suppressEnquiryTicket?: boolean;
  /**
   * When true, skip enqueuing appointment confirmation / doctor notification outbox events.
   * Used for sessions 2..N of a recurring series to avoid notification spam.
   */
  suppressNotifications?: boolean;
  now?: Date;
}

export interface RecurringSessionInput {
  appointmentDate: string; // YYYY-MM-DD
  timeSlot: string; // HH:mm
  slotStart?: Date | string | null;
  slotEnd?: Date | string | null;
  /** Optional per-session practitioner override (defaults to the series base doctor). */
  doctorId?: string;
  /** Optional per-session appointment type override (defaults to the series base type). */
  appointmentTypeId?: string | null;
  /** Optional per-session duration override in minutes. */
  durationMinutes?: number | null;
  durationOverrideReason?: string | null;
  /** Optional per-session department override. */
  department?: string;
  /** Optional per-session note (e.g. focus area for this session). */
  sessionNotes?: string | null;
}

export interface AppointmentSeriesSummary {
  seriesId: string;
  patientId: string;
  patientName?: string | null;
  patientPhone?: string | null;
  patientUhid?: string | null;
  doctorId: string;
  doctorName?: string | null;
  branchId?: string | null;
  branchName?: string | null;
  department: string;
  appointmentTypeId?: string | null;
  appointmentTypeName?: string | null;
  totalSessions: number;
  completedSessions: number;
  cancelledSessions: number;
  upcomingSessions: number;
  firstSessionDate: string;
  lastSessionDate: string;
  nextSessionDate?: string | null;
  status: "ACTIVE" | "COMPLETED" | "CANCELLED";
  createdAt: string;
}

export interface UpdateAppointmentInput {
  appointmentDate?: string;
  timeSlot?: string;
  slotStart?: Date | string | null;
  slotEnd?: Date | string | null;
  durationMinutes?: number | null;
  durationOverrideReason?: string | null;
  cancellationReason?: string | null;
  isPatientInitiated?: boolean;
  enforceTwoHourCutoff?: boolean;
  requestApprovalIfNeeded?: boolean;
  practitionerApproved?: boolean;
  consultationNotes?: string | null;
  diagnosisSummary?: string | null;
  treatmentPlan?: string | null;
  recommendedFollowUpDate?: string | null;
  recommendedFollowUpTypeCode?: string | null;
  arrivalRecordedAt?: Date | string | null;
  now?: Date;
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
  /** Optional per-session note for multi-session therapy / care plan appointments. */
  sessionNotes?: string | null;
  callToCabin?: boolean;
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

const utcOffsetFormatterCache = new Map<string, Intl.DateTimeFormat>();
const localTimeDisplayFormatterCache = new Map<string, Intl.DateTimeFormat>();
const weekdayFormatterCache = new Map<string, Intl.DateTimeFormat>();

function getUtcOffsetFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = utcOffsetFormatterCache.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
    utcOffsetFormatterCache.set(timeZone, fmt);
  }
  return fmt;
}

export function localToUtc(dateStr: string, timeStr: string, timeZone: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  const { hour: hh, minute: mm } = parseTimeString(timeStr);
  const naiveUtc = new Date(Date.UTC(y, m - 1, d, hh, mm, 0));
  const formatter = getUtcOffsetFormatter(timeZone);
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
  let fmt = localTimeDisplayFormatterCache.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    });
    localTimeDisplayFormatterCache.set(timeZone, fmt);
  }
  return fmt.format(date);
}

export function getDayOfWeekInTimezone(dateStr: string, timeZone: string): number {
  const dt = localToUtc(dateStr, "12:00", timeZone);
  let fmt = weekdayFormatterCache.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" });
    weekdayFormatterCache.set(timeZone, fmt);
  }
  const weekdayStr = fmt.format(dt);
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
   * Resolves the clinic-level IANA timezone (defaults to Asia/Kolkata).
   * Used by API routes to compute clinic-local default calendar dates.
   */
  static async getClinicTimeZone(organizationId: string): Promise<string> {
    return getOrSetCache(`clinic:${organizationId}:timezone`, 10 * 60_000, async () => {
      const [row] = await db
        .select({ timezone: clinicProfiles.timezone })
        .from(clinicProfiles)
        .where(eq(clinicProfiles.organizationId, organizationId))
        .limit(1);
      return row?.timezone || "Asia/Kolkata";
    });
  }

  /**
   * Lists appointments strictly scoped by clinic organization with patient and doctor details.
   */
  static async listAppointments(
    clinicId: string,
    options: {
      limit?: number;
      doctorId?: string;
      branchId?: string;
      allowedBranchIds?: string[];
      patientId?: string;
      status?: string;
      appointmentDate?: string;
      startDate?: string;
      endDate?: string;
      seriesId?: string;
      sort?: "recent" | "token";
    } = {}
  ): Promise<AppointmentWithDetails[]> {
    const conditions = [eq(appointments.organizationId, clinicId)];

    if (options.seriesId) {
      conditions.push(eq(appointments.seriesId, options.seriesId));
    }

    if (options.doctorId && options.doctorId !== "all") {
      conditions.push(eq(appointments.doctorId, options.doctorId));
    }
    if (options.allowedBranchIds) {
      if (options.allowedBranchIds.length === 0) {
        return [];
      }
      if (options.branchId && options.branchId !== "all") {
        if (!options.allowedBranchIds.includes(options.branchId)) {
          return [];
        }
        conditions.push(eq(appointments.branchId, options.branchId));
      } else {
        conditions.push(inArray(appointments.branchId, options.allowedBranchIds));
      }
    } else if (options.branchId && options.branchId !== "all") {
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

    const limit = Math.max(1, Math.min(500, options.limit || 200));
    const orderClauses =
      options.sort === "token" || options.appointmentDate
        ? [asc(appointments.tokenNumber), desc(appointments.createdAt)]
        : [desc(appointments.createdAt), asc(appointments.tokenNumber)];

    const rows = await db
      .select({
        appointment: appointments,
        patientName: patients.fullName,
        patientPhone: patients.phone,
        patientUhid: patients.uhid,
        patientGender: patients.gender,
        patientAge: patients.age,
        patientAgeGroup: patients.ageGroup,
        patientIsFrequentRescheduler: patients.isFrequentRescheduler,
        patientRescheduleCount90d: patients.rescheduleCount90d,
        patientSpecialRequirements: patients.specialRequirements,
        patientAllergies: patients.allergies,
        doctorName: doctors.fullName,
        doctorSpecialty: doctors.specialty,
        branchName: branches.name,
        branchCode: branches.branchCode,
        appointmentTypeName: appointmentTypes.name,
        appointmentTypeCode: appointmentTypes.code,
        appointmentTypeCategory: appointmentTypes.category,
        appointmentTypePreRegMode: appointmentTypes.preRegMode,
        requiresDoctorApproval: appointmentTypes.requiresDoctorApproval,
      })
      .from(appointments)
      .leftJoin(patients, eq(appointments.patientId, patients.id))
      .leftJoin(doctors, eq(appointments.doctorId, doctors.id))
      .leftJoin(branches, eq(appointments.branchId, branches.id))
      .leftJoin(appointmentTypes, eq(appointments.appointmentTypeId, appointmentTypes.id))
      .where(and(...conditions))
      .orderBy(...orderClauses)
      .limit(limit);

    return rows.map((r) => ({
      ...r.appointment,
      patientName: r.patientName,
      patientPhone: r.patientPhone,
      patientUhid: r.patientUhid,
      patientGender: r.patientGender,
      patientAge: r.patientAge,
      patientAgeGroup: r.patientAgeGroup,
      patientIsFrequentRescheduler: r.patientIsFrequentRescheduler,
      patientRescheduleCount90d: r.patientRescheduleCount90d,
      patientSpecialRequirements: r.patientSpecialRequirements,
      patientAllergies: r.patientAllergies,
      doctorName: r.doctorName,
      doctorSpecialty: r.doctorSpecialty,
      branchName: r.branchName,
      branchCode: r.branchCode,
      appointmentTypeName: r.appointmentTypeName,
      appointmentTypeCode: r.appointmentTypeCode,
      appointmentTypeCategory: r.appointmentTypeCategory,
      appointmentTypePreRegMode: r.appointmentTypePreRegMode,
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
        patientPhoneE164: patients.phoneE164,
        patientUhid: patients.uhid,
        patientGender: patients.gender,
        patientAge: patients.age,
        patientAgeGroup: patients.ageGroup,
        patientIsFrequentRescheduler: patients.isFrequentRescheduler,
        patientRescheduleCount90d: patients.rescheduleCount90d,
        patientSpecialRequirements: patients.specialRequirements,
        patientAllergies: patients.allergies,
        doctorName: doctors.fullName,
        doctorSpecialty: doctors.specialty,
        branchName: branches.name,
        branchCode: branches.branchCode,
        branchAddressLine1: branches.addressLine1,
        branchCity: branches.city,
        appointmentTypeName: appointmentTypes.name,
        appointmentTypeCode: appointmentTypes.code,
        appointmentTypeCategory: appointmentTypes.category,
        appointmentTypePreRegMode: appointmentTypes.preRegMode,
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
    const branchAddress =
      [row.branchAddressLine1, row.branchCity].filter(Boolean).join(", ") || null;
    return {
      ...row.appointment,
      patientName: row.patientName,
      patientPhone: row.patientPhone,
      patientPhoneE164: row.patientPhoneE164,
      patientUhid: row.patientUhid,
      patientGender: row.patientGender,
      patientAge: row.patientAge,
      patientAgeGroup: row.patientAgeGroup,
      patientIsFrequentRescheduler: row.patientIsFrequentRescheduler,
      patientRescheduleCount90d: row.patientRescheduleCount90d,
      patientSpecialRequirements: row.patientSpecialRequirements,
      patientAllergies: row.patientAllergies,
      doctorName: row.doctorName,
      doctorSpecialty: row.doctorSpecialty,
      branchName: row.branchName,
      branchCode: row.branchCode,
      branchAddress,
      appointmentTypeName: row.appointmentTypeName,
      appointmentTypeCode: row.appointmentTypeCode,
      appointmentTypeCategory: row.appointmentTypeCategory,
      appointmentTypePreRegMode: row.appointmentTypePreRegMode,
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
  static resolveDayScheduleAndContext(params: {
    organizationId: string;
    dateStr: string;
    docRow: Pick<
      typeof doctors.$inferSelect,
      | "id"
      | "fullName"
      | "isActive"
      | "minAdvanceNoticeHours"
      | "blockedAppointmentTypeCodes"
      | "coveredAppointmentTypeCodes"
    > | null;
    clinicTimeZone: string;
    branchId?: string | null;
    branchRow: typeof branches.$inferSelect | null;
    holiday: typeof clinicHolidays.$inferSelect | null;
    docAssignments: (typeof doctorBranchAssignments.$inferSelect)[];
    appointmentTypeId?: string | null;
    appointmentTypeRow: AppointmentTypeEntity | null;
    allDoctorSchedules: (typeof doctorSchedules.$inferSelect)[];
    branchCalendars: (typeof monthlyVisitCalendars.$inferSelect)[];
    durationOverrideMinutes?: number | null;
    now: Date;
  }):
    | { unavailable: AvailableSlotsContextResult }
    | {
        ready: {
          docFullName: string;
          timeZone: string;
          scheduleList: (typeof doctorSchedules.$inferSelect)[];
          effectiveDurationMinutes: number;
          bufferMinutes: number;
          effectiveMinNoticeHours: number;
          advanceBookingWindowDays?: number;
          hasDurationOrType: boolean;
          dayStartUtc: Date;
          dayEndUtc: Date;
        };
      } {
    const {
      organizationId,
      dateStr,
      docRow,
      clinicTimeZone,
      branchId,
      branchRow,
      holiday,
      docAssignments,
      appointmentTypeId,
      appointmentTypeRow,
      allDoctorSchedules,
      branchCalendars,
      durationOverrideMinutes,
      now,
    } = params;

    if (!docRow || !docRow.isActive) {
      return {
        unavailable: {
          slots: [],
          unavailableCode: "DOCTOR_UNAVAILABLE",
          unavailableReason: "Practitioner is inactive or unavailable.",
          effectiveDurationMinutes: 15,
          bufferMinutes: 0,
          minAdvanceNoticeHours: 0,
        },
      };
    }

    let timeZone = clinicTimeZone || "Asia/Kolkata";
    let branchAssignmentMode: string | null = null;
    let isOutstationBranch = false;
    let branchAssign: typeof doctorBranchAssignments.$inferSelect | null = null;
    let advanceBookingWindowDays: number | undefined = undefined;

    if (branchId) {
      if (!branchRow || !branchRow.isActive) {
        return {
          unavailable: {
            slots: [],
            unavailableCode: "BRANCH_UNAVAILABLE",
            unavailableReason: "Selected branch is inactive or unavailable.",
            effectiveDurationMinutes: 15,
            bufferMinutes: 0,
            minAdvanceNoticeHours: docRow.minAdvanceNoticeHours || 0,
          },
        };
      }

      isOutstationBranch = branchRow.branchType === "OUTSTATION";
      advanceBookingWindowDays = branchRow.advanceBookingWindowDays;
      if (branchRow.timezone) {
        timeZone = branchRow.timezone;
      }

      if (holiday) {
        return {
          unavailable: {
            slots: [],
            unavailableCode: "HOLIDAY_CLOSED",
            unavailableReason: `${branchRow.name} is closed on ${dateStr} (${holiday.name}).`,
            effectiveDurationMinutes: 15,
            bufferMinutes: 0,
            minAdvanceNoticeHours: docRow.minAdvanceNoticeHours || 0,
            advanceBookingWindowDays,
          },
        };
      }

      const branchDayOfWeek = getDayOfWeekInTimezone(dateStr, timeZone);
      const dayKey = OPERATING_HOUR_DAY_KEYS[branchDayOfWeek];
      const dayHours = (branchRow.operatingHoursJson as OperatingHoursMap | null)?.[dayKey];
      if (dayHours && dayHours.enabled === false) {
        return {
          unavailable: {
            slots: [],
            unavailableCode: "BRANCH_CLOSED_DAY",
            unavailableReason: `${branchRow.name} is closed on ${dayKey}s.`,
            effectiveDurationMinutes: 15,
            bufferMinutes: 0,
            minAdvanceNoticeHours: docRow.minAdvanceNoticeHours || 0,
            advanceBookingWindowDays,
          },
        };
      }

      const todayLocalStr = getLocalDateString(timeZone, now);
      const daysAhead = diffCalendarDays(todayLocalStr, dateStr);
      if (daysAhead > branchRow.advanceBookingWindowDays) {
        return {
          unavailable: {
            slots: [],
            unavailableCode: "BOOKING_WINDOW_EXCEEDED",
            unavailableReason: `Bookings at ${branchRow.name} open ${branchRow.advanceBookingWindowDays} days in advance (${dateStr} is ${daysAhead} days ahead).`,
            effectiveDurationMinutes: 15,
            bufferMinutes: 0,
            minAdvanceNoticeHours: docRow.minAdvanceNoticeHours || 0,
            advanceBookingWindowDays,
          },
        };
      }

      const foundAssign = docAssignments.find((a) => a.branchId === branchId) || null;
      branchAssign = foundAssign;
      if (foundAssign) {
        if (!foundAssign.isActive || foundAssign.assignmentMode === "UNAVAILABLE") {
          return {
            unavailable: {
              slots: [],
              unavailableCode: "DOCTOR_UNAVAILABLE_AT_BRANCH",
              unavailableReason: `${docRow.fullName} is not available at ${branchRow.name}.`,
              effectiveDurationMinutes: 15,
              bufferMinutes: 0,
              minAdvanceNoticeHours: docRow.minAdvanceNoticeHours || 0,
              advanceBookingWindowDays,
            },
          };
        }
        branchAssignmentMode = foundAssign.assignmentMode;
      } else if (docAssignments.length > 0) {
        return {
          unavailable: {
            slots: [],
            unavailableCode: "DOCTOR_NOT_ASSIGNED_TO_BRANCH",
            unavailableReason: `${docRow.fullName} is not assigned to ${branchRow.name}.`,
            effectiveDurationMinutes: 15,
            bufferMinutes: 0,
            minAdvanceNoticeHours: docRow.minAdvanceNoticeHours || 0,
            advanceBookingWindowDays,
          },
        };
      }
    } else if (holiday) {
      return {
        unavailable: {
          slots: [],
          unavailableCode: "HOLIDAY_CLOSED",
          unavailableReason: `Clinic closed on ${dateStr} (${holiday.name}).`,
          effectiveDurationMinutes: 15,
          bufferMinutes: 0,
          minAdvanceNoticeHours: docRow.minAdvanceNoticeHours || 0,
        },
      };
    }

    if (appointmentTypeId) {
      if (!appointmentTypeRow) {
        return {
          unavailable: {
            slots: [],
            unavailableCode: "APPOINTMENT_TYPE_UNAVAILABLE",
            unavailableReason: "Selected appointment type is inactive or unavailable.",
            effectiveDurationMinutes: 15,
            bufferMinutes: 0,
            minAdvanceNoticeHours: docRow.minAdvanceNoticeHours || 0,
            advanceBookingWindowDays,
          },
        };
      }

      const eligible = isPractitionerEligibleForType({
        appointmentType: appointmentTypeRow,
        doctor: docRow,
        assignment: branchAssign,
        branchId: branchId ?? undefined,
      });

      if (!eligible) {
        return {
          unavailable: {
            slots: [],
            unavailableCode: "PRACTITIONER_NOT_ELIGIBLE",
            unavailableReason: `${docRow.fullName} is not eligible for ${appointmentTypeRow.name} at this branch.`,
            effectiveDurationMinutes: appointmentTypeRow.durationMinutes,
            bufferMinutes: appointmentTypeRow.bufferAfterMinutes,
            minAdvanceNoticeHours: docRow.minAdvanceNoticeHours || 0,
            advanceBookingWindowDays,
          },
        };
      }
    }

    const effectiveDurationMinutes =
      durationOverrideMinutes ??
      appointmentTypeRow?.durationMinutes ??
      15;
    const bufferMinutes = appointmentTypeRow?.bufferAfterMinutes ?? 0;
    const effectiveMinNoticeHours = Math.max(
      docRow.minAdvanceNoticeHours || 0,
      branchAssign?.minNoticeHours || 0
    );

    const dayOfWeek = getDayOfWeekInTimezone(dateStr, timeZone);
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
      const monthCal = branchCalendars.find((c) => c.calendarMonth === calendarMonth);

      if (isOutstationBranch || branchAssignmentMode === "OUTSTATION") {
        if (!monthCal || monthCal.status !== "PUBLISHED") {
          return {
            unavailable: {
              slots: [],
              unavailableCode: "CALENDAR_NOT_PUBLISHED",
              unavailableReason: `Outstation visit calendar for ${calendarMonth} is not published yet.`,
              effectiveDurationMinutes,
              bufferMinutes,
              minAdvanceNoticeHours: effectiveMinNoticeHours,
              advanceBookingWindowDays,
            },
          };
        }
        const activeEntry = (monthCal.visitDatesJson || []).find(
          (d) => d.date === dateStr && d.status === "ACTIVE"
        );
        if (!activeEntry) {
          return {
            unavailable: {
              slots: [],
              unavailableCode: "NO_VISIT_ON_DATE",
              unavailableReason: `${docRow.fullName} does not have an active outstation visit on ${dateStr}.`,
              effectiveDurationMinutes,
              bufferMinutes,
              minAdvanceNoticeHours: effectiveMinNoticeHours,
              advanceBookingWindowDays,
            },
          };
        }
        const fallbackBranchSlotDur =
          branchDaySchedules[0]?.slotDurationMins ||
          allDoctorSchedules.find((s) => s.branchId === branchId && (s.slotDurationMins ?? 0) > 0)
            ?.slotDurationMins ||
          15;
        const entryShifts =
          Array.isArray(activeEntry.shifts) && activeEntry.shifts.length > 0
            ? activeEntry.shifts
            : [
                {
                  startTime: activeEntry.startTime || "09:30",
                  endTime: activeEntry.endTime || "19:00",
                  slotDurationMins: activeEntry.slotDurationMins || fallbackBranchSlotDur,
                },
              ];
        scheduleList = entryShifts.map((sh, idx) => ({
          id: `mvc-${monthCal.id}-${dateStr}-${idx}`,
          organizationId,
          doctorId: docRow.id,
          branchId,
          dayOfWeek,
          startTime: sh.startTime,
          endTime: sh.endTime,
          slotDurationMins: sh.slotDurationMins || activeEntry.slotDurationMins || fallbackBranchSlotDur,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        }));
      } else if (branchAssignmentMode === "SCHEDULED_VISITS") {
        if (monthCal) {
          if (monthCal.status !== "PUBLISHED") {
            return {
              unavailable: {
                slots: [],
                unavailableCode: "CALENDAR_NOT_PUBLISHED",
                unavailableReason: `Visit calendar for ${calendarMonth} is not published yet.`,
                effectiveDurationMinutes,
                bufferMinutes,
                minAdvanceNoticeHours: effectiveMinNoticeHours,
                advanceBookingWindowDays,
              },
            };
          }
          const activeEntry = (monthCal.visitDatesJson || []).find(
            (d) => d.date === dateStr && d.status === "ACTIVE"
          );
          if (!activeEntry) {
            return {
              unavailable: {
                slots: [],
                unavailableCode: "NO_VISIT_ON_DATE",
                unavailableReason: `${docRow.fullName} is not scheduled to visit on ${dateStr}.`,
                effectiveDurationMinutes,
                bufferMinutes,
                minAdvanceNoticeHours: effectiveMinNoticeHours,
                advanceBookingWindowDays,
              },
            };
          }
          const fallbackBranchSlotDur =
            branchDaySchedules[0]?.slotDurationMins ||
            allDoctorSchedules.find(
              (s) => s.branchId === branchId && (s.slotDurationMins ?? 0) > 0
            )?.slotDurationMins ||
            15;
          const entryShifts =
            Array.isArray(activeEntry.shifts) && activeEntry.shifts.length > 0
              ? activeEntry.shifts
              : activeEntry.startTime && activeEntry.endTime
                ? [
                    {
                      startTime: activeEntry.startTime,
                      endTime: activeEntry.endTime,
                      slotDurationMins: activeEntry.slotDurationMins || fallbackBranchSlotDur,
                    },
                  ]
                : [];
          scheduleList =
            entryShifts.length > 0
              ? entryShifts.map((sh, idx) => ({
                  id: `mvc-${monthCal.id}-${dateStr}-${idx}`,
                  organizationId,
                  doctorId: docRow.id,
                  branchId,
                  dayOfWeek,
                  startTime: sh.startTime,
                  endTime: sh.endTime,
                  slotDurationMins:
                    sh.slotDurationMins || activeEntry.slotDurationMins || fallbackBranchSlotDur,
                  isActive: true,
                  createdAt: now,
                  updatedAt: now,
                }))
              : branchDaySchedules;
        } else if (branchCalendars.length > 0) {
          return {
            unavailable: {
              slots: [],
              unavailableCode: "CALENDAR_NOT_PUBLISHED",
              unavailableReason: `Scheduled visit calendar for ${calendarMonth} has not been published yet.`,
              effectiveDurationMinutes,
              bufferMinutes,
              minAdvanceNoticeHours: effectiveMinNoticeHours,
              advanceBookingWindowDays,
            },
          };
        } else {
          scheduleList = branchDaySchedules;
        }
      } else if (branchAssignmentMode === "ON_DEMAND") {
        if (monthCal && monthCal.status === "PUBLISHED") {
          const activeEntry = (monthCal.visitDatesJson || []).find(
            (d) => d.date === dateStr && d.status === "ACTIVE"
          );
          if (activeEntry) {
            const fallbackBranchSlotDur =
              branchDaySchedules[0]?.slotDurationMins ||
              allDoctorSchedules.find(
                (s) => s.branchId === branchId && (s.slotDurationMins ?? 0) > 0
              )?.slotDurationMins ||
              15;
            const entryShifts =
              Array.isArray(activeEntry.shifts) && activeEntry.shifts.length > 0
                ? activeEntry.shifts
                : [
                    {
                      startTime: activeEntry.startTime || "09:30",
                      endTime: activeEntry.endTime || "19:00",
                      slotDurationMins: activeEntry.slotDurationMins || fallbackBranchSlotDur,
                    },
                  ];
            scheduleList = entryShifts.map((sh, idx) => ({
              id: `mvc-${monthCal.id}-${dateStr}-${idx}`,
              organizationId,
              doctorId: docRow.id,
              branchId,
              dayOfWeek,
              startTime: sh.startTime,
              endTime: sh.endTime,
              slotDurationMins:
                sh.slotDurationMins || activeEntry.slotDurationMins || fallbackBranchSlotDur,
              isActive: true,
              createdAt: now,
              updatedAt: now,
            }));
          } else {
            scheduleList = [];
          }
        } else {
          scheduleList = branchDaySchedules;
        }
      } else {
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
            doctorId: docRow.id,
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
            doctorId: docRow.id,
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
          unavailable: {
            slots: [],
            unavailableCode: "NO_SCHEDULE_FOR_DATE",
            unavailableReason: `${docRow.fullName} has no scheduled shift on ${dateStr}.`,
            effectiveDurationMinutes,
            bufferMinutes,
            minAdvanceNoticeHours: effectiveMinNoticeHours,
            advanceBookingWindowDays,
          },
        };
      }
    }

    const scheduleSlotDuration =
      scheduleList.find((s) => (s.slotDurationMins ?? 0) > 0)?.slotDurationMins ?? 15;
    const resolvedEffectiveDurationMinutes =
      durationOverrideMinutes ??
      appointmentTypeRow?.durationMinutes ??
      scheduleSlotDuration;

    const dayStartUtc = localToUtc(dateStr, "00:00", timeZone);
    const dayEndUtc = new Date(dayStartUtc.getTime() + 24 * 60 * 60 * 1000);

    return {
      ready: {
        docFullName: docRow.fullName,
        timeZone,
        scheduleList,
        effectiveDurationMinutes: resolvedEffectiveDurationMinutes,
        bufferMinutes,
        effectiveMinNoticeHours,
        advanceBookingWindowDays,
        hasDurationOrType: Boolean(appointmentTypeRow || durationOverrideMinutes),
        dayStartUtc,
        dayEndUtc,
      },
    };
  }

  static evaluateSlotsAgainstOccupancy(params: {
    ready: {
      docFullName: string;
      timeZone: string;
      scheduleList: (typeof doctorSchedules.$inferSelect)[];
      effectiveDurationMinutes: number;
      bufferMinutes: number;
      effectiveMinNoticeHours: number;
      advanceBookingWindowDays?: number;
      hasDurationOrType: boolean;
    };
    dateStr: string;
    slotBlocks: Array<{ branchId: string | null; startAt: Date; endAt: Date }>;
    activeAppointments: Array<{
      id: string;
      appointmentDate: string;
      timeSlot: string;
      slotStart: Date | null;
      slotEnd: Date | null;
      durationMinutes: number | null;
      bufferMinutes: number;
    }>;
    maxSlots: number;
    filterPast: boolean;
    enforceAdvanceNotice: boolean;
    nowMs: number;
  }): AvailableSlotsContextResult {
    const {
      ready,
      dateStr,
      slotBlocks,
      activeAppointments,
      maxSlots,
      filterPast,
      enforceAdvanceNotice,
      nowMs,
    } = params;
    const {
      docFullName,
      timeZone,
      scheduleList,
      effectiveDurationMinutes,
      bufferMinutes,
      effectiveMinNoticeHours,
      advanceBookingWindowDays,
      hasDurationOrType,
    } = ready;

    const availableSlots: AvailableSlot[] = [];
    let filteredByNoticeCount = 0;

    for (const sched of scheduleList) {
      const stepMins = sched.slotDurationMins || 15;
      const requiredDurationMins = hasDurationOrType ? effectiveDurationMinutes : stepMins;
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

        if (filterPast && slotStart.getTime() <= nowMs) {
          continue;
        }

        if (
          enforceAdvanceNotice &&
          effectiveMinNoticeHours > 0 &&
          slotStart.getTime() < nowMs + effectiveMinNoticeHours * 3_600_000
        ) {
          filteredByNoticeCount++;
          continue;
        }

        const isBlocked = slotBlocks.some((b) => b.startAt < slotEnd && b.endAt > slotStart);
        if (isBlocked) {
          continue;
        }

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
        unavailableReason: `${docFullName} requires at least ${effectiveMinNoticeHours} hours advance notice.`,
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

    const [y, m, d] = dateStr.split("-").map(Number);
    const utcMidnightMs = Date.UTC(y, m - 1, d, 0, 0, 0);
    const wideStartUtc = new Date(utcMidnightMs - 14 * 3_600_000);
    const wideEndUtc = new Date(utcMidnightMs + 38 * 3_600_000);

    const blockConditions = [
      eq(doctorSlotBlocks.organizationId, organizationId),
      eq(doctorSlotBlocks.doctorId, doctorId),
      lt(doctorSlotBlocks.startAt, wideEndUtc),
      gt(doctorSlotBlocks.endAt, wideStartUtc),
    ];

    // Single parallel DB batch (1 network RTT instead of 2 sequential batches / 10 sequential queries)
    const [
      docRows,
      profileRows,
      branchRows,
      holidayRows,
      docAssignments,
      appointmentTypeRows,
      allDoctorSchedules,
      branchCalendars,
      wideSlotBlocks,
      activeAppointments,
    ] = await Promise.all([
      db
        .select()
        .from(doctors)
        .where(and(eq(doctors.organizationId, organizationId), eq(doctors.id, doctorId)))
        .limit(1),
      db
        .select({ timezone: clinicProfiles.timezone })
        .from(clinicProfiles)
        .where(eq(clinicProfiles.organizationId, organizationId))
        .limit(1),
      branchId
        ? db
            .select()
            .from(branches)
            .where(and(eq(branches.organizationId, organizationId), eq(branches.id, branchId)))
            .limit(1)
        : Promise.resolve([]),
      branchId
        ? db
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
            .limit(1)
        : db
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
            .limit(1),
      branchId
        ? db
            .select()
            .from(doctorBranchAssignments)
            .where(
              and(
                eq(doctorBranchAssignments.organizationId, organizationId),
                eq(doctorBranchAssignments.doctorId, doctorId)
              )
            )
        : Promise.resolve([]),
      appointmentTypeId
        ? db
            .select()
            .from(appointmentTypes)
            .where(
              and(
                eq(appointmentTypes.organizationId, organizationId),
                eq(appointmentTypes.id, appointmentTypeId),
                eq(appointmentTypes.isActive, true)
              )
            )
            .limit(1)
        : Promise.resolve([]),
      db
        .select()
        .from(doctorSchedules)
        .where(
          and(
            eq(doctorSchedules.organizationId, organizationId),
            eq(doctorSchedules.doctorId, doctorId),
            eq(doctorSchedules.isActive, true)
          )
        )
        .orderBy(doctorSchedules.startTime),
      branchId
        ? db
            .select()
            .from(monthlyVisitCalendars)
            .where(
              and(
                eq(monthlyVisitCalendars.organizationId, organizationId),
                eq(monthlyVisitCalendars.doctorId, doctorId),
                eq(monthlyVisitCalendars.branchId, branchId)
              )
            )
        : Promise.resolve([]),
      db.select().from(doctorSlotBlocks).where(and(...blockConditions)),
      db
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
            isNull(appointments.therapyStationNumber),
            inArray(appointments.status, [
              "pending_approval",
              "scheduled",
              "arrived",
              "in_consultation",
            ]),
            or(
              eq(appointments.appointmentDate, dateStr),
              and(
                lt(appointments.slotStart, wideEndUtc),
                gt(appointments.slotEnd, wideStartUtc)
              )
            )
          )
        ),
    ]);

    const resolution = this.resolveDayScheduleAndContext({
      organizationId,
      dateStr,
      docRow: docRows[0] ?? null,
      clinicTimeZone: profileRows[0]?.timezone || "Asia/Kolkata",
      branchId,
      branchRow: branchRows[0] ?? null,
      holiday: holidayRows[0] ?? null,
      docAssignments,
      appointmentTypeId,
      appointmentTypeRow: appointmentTypeRows[0] ?? null,
      allDoctorSchedules,
      branchCalendars,
      durationOverrideMinutes: options.durationOverrideMinutes,
      now,
    });

    if ("unavailable" in resolution) {
      return resolution.unavailable;
    }

    const { ready } = resolution;
    const { dayStartUtc, dayEndUtc } = ready;
    const slotBlocks = wideSlotBlocks.filter(
      (b) => b.startAt < dayEndUtc && b.endAt > dayStartUtc
    );

    return this.evaluateSlotsAgainstOccupancy({
      ready,
      dateStr,
      slotBlocks,
      activeAppointments,
      maxSlots,
      filterPast,
      enforceAdvanceNotice,
      nowMs,
    });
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
   * High-performance multi-date slot + matrix loader.
   * Executes ONE parallel DB batch across the entire date range [minDate, maxDate]
   * and evaluates open slots + full slot matrix in memory per date.
   */
  static async getSlotsAndMatrixBatch(options: {
    organizationId: string;
    doctorId: string;
    dates: string[];
    branchId?: string | null;
    appointmentTypeId?: string | null;
    durationOverrideMinutes?: number | null;
    maxSlots?: number;
    includeMatrix?: boolean;
    enforceAdvanceNotice?: boolean;
    now?: Date;
  }): Promise<
    Record<
      string,
      AvailableSlotsContextResult & {
        matrixSlots?: Array<{
          timeSlot: string;
          slotStart: string;
          slotEnd: string;
          localDisplay: string;
          status: "AVAILABLE" | "BOOKED" | "BLOCKED" | "PAST" | "RESTRICTED";
          unavailableLabel: string | null;
        }>;
      }
    >
  > {
    const { organizationId, doctorId, branchId, appointmentTypeId } = options;
    const maxSlots = Math.max(1, Math.min(50, options.maxSlots ?? 50));
    const enforceAdvanceNotice = options.enforceAdvanceNotice ?? true;
    const includeMatrix = options.includeMatrix ?? false;
    const now = options.now ?? new Date();
    const nowMs = now.getTime();

    const uniqueDates = Array.from(
      new Set(options.dates.map((d) => String(d).trim()).filter((d) => isValidCalendarDate(d)))
    ).sort();

    const output: Record<
      string,
      AvailableSlotsContextResult & {
        matrixSlots?: Array<{
          timeSlot: string;
          slotStart: string;
          slotEnd: string;
          localDisplay: string;
          status: "AVAILABLE" | "BOOKED" | "BLOCKED" | "PAST" | "RESTRICTED";
          unavailableLabel: string | null;
        }>;
      }
    > = {};

    if (uniqueDates.length === 0) {
      return output;
    }

    const minDate = uniqueDates[0];
    const maxDate = uniqueDates[uniqueDates.length - 1];
    const [minY, minM, minD] = minDate.split("-").map(Number);
    const [maxY, maxM, maxD] = maxDate.split("-").map(Number);
    const wideStartUtc = new Date(Date.UTC(minY, minM - 1, minD, 0, 0, 0) - 14 * 3_600_000);
    const wideEndUtc = new Date(Date.UTC(maxY, maxM - 1, maxD, 0, 0, 0) + 38 * 3_600_000);

    const [
      docRows,
      profileRows,
      branchRows,
      holidayRows,
      docAssignments,
      appointmentTypeRows,
      allDoctorSchedules,
      branchCalendars,
      wideSlotBlocks,
      activeAppointments,
    ] = await Promise.all([
      db
        .select()
        .from(doctors)
        .where(and(eq(doctors.organizationId, organizationId), eq(doctors.id, doctorId)))
        .limit(1),
      db
        .select({ timezone: clinicProfiles.timezone })
        .from(clinicProfiles)
        .where(eq(clinicProfiles.organizationId, organizationId))
        .limit(1),
      branchId
        ? db
            .select()
            .from(branches)
            .where(and(eq(branches.organizationId, organizationId), eq(branches.id, branchId)))
            .limit(1)
        : Promise.resolve([]),
      branchId
        ? db
            .select()
            .from(clinicHolidays)
            .where(
              and(
                eq(clinicHolidays.organizationId, organizationId),
                inArray(clinicHolidays.holidayDate, uniqueDates),
                eq(clinicHolidays.isActive, true),
                or(eq(clinicHolidays.branchId, branchId), isNull(clinicHolidays.branchId))!
              )
            )
        : db
            .select()
            .from(clinicHolidays)
            .where(
              and(
                eq(clinicHolidays.organizationId, organizationId),
                inArray(clinicHolidays.holidayDate, uniqueDates),
                eq(clinicHolidays.isActive, true),
                isNull(clinicHolidays.branchId)
              )
            ),
      branchId
        ? db
            .select()
            .from(doctorBranchAssignments)
            .where(
              and(
                eq(doctorBranchAssignments.organizationId, organizationId),
                eq(doctorBranchAssignments.doctorId, doctorId)
              )
            )
        : Promise.resolve([]),
      appointmentTypeId
        ? db
            .select()
            .from(appointmentTypes)
            .where(
              and(
                eq(appointmentTypes.organizationId, organizationId),
                eq(appointmentTypes.id, appointmentTypeId),
                eq(appointmentTypes.isActive, true)
              )
            )
            .limit(1)
        : Promise.resolve([]),
      db
        .select()
        .from(doctorSchedules)
        .where(
          and(
            eq(doctorSchedules.organizationId, organizationId),
            eq(doctorSchedules.doctorId, doctorId),
            eq(doctorSchedules.isActive, true)
          )
        )
        .orderBy(doctorSchedules.startTime),
      branchId
        ? db
            .select()
            .from(monthlyVisitCalendars)
            .where(
              and(
                eq(monthlyVisitCalendars.organizationId, organizationId),
                eq(monthlyVisitCalendars.doctorId, doctorId),
                eq(monthlyVisitCalendars.branchId, branchId)
              )
            )
        : Promise.resolve([]),
      db
        .select()
        .from(doctorSlotBlocks)
        .where(
          and(
            eq(doctorSlotBlocks.organizationId, organizationId),
            eq(doctorSlotBlocks.doctorId, doctorId),
            lt(doctorSlotBlocks.startAt, wideEndUtc),
            gt(doctorSlotBlocks.endAt, wideStartUtc)
          )
        ),
      db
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
            isNull(appointments.therapyStationNumber),
            inArray(appointments.status, [
              "pending_approval",
              "scheduled",
              "arrived",
              "in_consultation",
            ]),
            or(
              inArray(appointments.appointmentDate, uniqueDates),
              and(
                lt(appointments.slotStart, wideEndUtc),
                gt(appointments.slotEnd, wideStartUtc)
              )
            )
          )
        ),
    ]);

    const clinicTimeZone = profileRows[0]?.timezone || "Asia/Kolkata";
    const todayStr = getLocalDateString(clinicTimeZone, now);
    const holidayByDate = new Map<string, (typeof holidayRows)[number]>();
    for (const h of holidayRows) {
      if (!holidayByDate.has(h.holidayDate)) {
        holidayByDate.set(h.holidayDate, h);
      }
    }

    for (const dateStr of uniqueDates) {
      const resolution = this.resolveDayScheduleAndContext({
        organizationId,
        dateStr,
        docRow: docRows[0] ?? null,
        clinicTimeZone,
        branchId,
        branchRow: branchRows[0] ?? null,
        holiday: holidayByDate.get(dateStr) ?? null,
        docAssignments,
        appointmentTypeId,
        appointmentTypeRow: appointmentTypeRows[0] ?? null,
        allDoctorSchedules,
        branchCalendars,
        durationOverrideMinutes: options.durationOverrideMinutes,
        now,
      });

      if ("unavailable" in resolution) {
        output[dateStr] = {
          ...resolution.unavailable,
          ...(includeMatrix ? { matrixSlots: [] } : {}),
        };
        continue;
      }

      const { ready } = resolution;
      const { dayStartUtc, dayEndUtc, timeZone, scheduleList, effectiveDurationMinutes, bufferMinutes, hasDurationOrType } = ready;
      const dayBlocks = wideSlotBlocks.filter(
        (b) => b.startAt < dayEndUtc && b.endAt > dayStartUtc
      );

      const contextResult = this.evaluateSlotsAgainstOccupancy({
        ready,
        dateStr,
        slotBlocks: dayBlocks,
        activeAppointments,
        maxSlots,
        filterPast: dateStr === todayStr,
        enforceAdvanceNotice,
        nowMs,
      });

      if (!includeMatrix) {
        output[dateStr] = contextResult;
        continue;
      }

      const openByTimeSlot = new Map(contextResult.slots.map((s) => [s.timeSlot, s]));
      const seenTimes = new Set<string>();
      const matrixSlots: NonNullable<(typeof output)[string]["matrixSlots"]> = [];

      for (const sched of scheduleList) {
        const stepMins = sched.slotDurationMins || 15;
        const requiredDurationMins = hasDurationOrType ? effectiveDurationMinutes : stepMins;
        const totalOccupiedMins = requiredDurationMins + bufferMinutes;
        const startMins = parseMinutes(sched.startTime);
        const endMins = parseMinutes(sched.endTime);

        for (let cur = startMins; cur + totalOccupiedMins <= endMins; cur += stepMins) {
          const slotTimeStr = formatMinutes(cur);
          if (seenTimes.has(slotTimeStr)) continue;
          seenTimes.add(slotTimeStr);

          const openMatch = openByTimeSlot.get(slotTimeStr);
          const slotStart = localToUtc(dateStr, slotTimeStr, timeZone);
          const slotEnd = new Date(slotStart.getTime() + totalOccupiedMins * 60 * 1000);

          let status: "AVAILABLE" | "BOOKED" | "BLOCKED" | "PAST" | "RESTRICTED" = "AVAILABLE";
          let unavailableLabel: string | null = null;

          if (!openMatch) {
            const matchedApt = activeAppointments.find((apt) => {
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

            const matchedBlock = matchedApt
              ? null
              : dayBlocks.find((b) => b.startAt < slotEnd && b.endAt > slotStart);

            if (matchedApt) {
              status = "BOOKED";
              unavailableLabel = "Booked";
            } else if (matchedBlock) {
              status = "BLOCKED";
              unavailableLabel = "Blocked";
            } else if (slotStart.getTime() <= nowMs) {
              status = "PAST";
              unavailableLabel = "Past";
            } else {
              status = "RESTRICTED";
              unavailableLabel =
                contextResult.unavailableCode === "ADVANCE_NOTICE_REQUIRED"
                  ? "Notice Window"
                  : "Unavailable";
            }
          }

          const [hStr, mStr] = slotTimeStr.split(":");
          const h = Number(hStr);
          const period = h >= 12 ? "PM" : "AM";
          const h12 = h % 12 === 0 ? 12 : h % 12;
          const localDisplay =
            openMatch?.localDisplay ||
            (Number.isNaN(h) ? slotTimeStr : `${h12}:${mStr || "00"} ${period}`);

          matrixSlots.push({
            timeSlot: slotTimeStr,
            slotStart: openMatch?.slotStart || slotStart.toISOString(),
            slotEnd: openMatch?.slotEnd || slotEnd.toISOString(),
            localDisplay,
            status,
            unavailableLabel,
          });
        }
      }

      output[dateStr] = {
        ...contextResult,
        matrixSlots,
      };
    }

    return output;
  }

  /**
   * Returns the complete date-wise slot matrix for a doctor (AVAILABLE, BOOKED, BLOCKED, PAST),
   * unifying cross-centre blocks and cross-centre bookings into a single source of truth.
   */
  static async getDoctorDateSlotMatrix(options: {
    organizationId: string;
    doctorId: string;
    date: string;
    branchId?: string | null;
    durationOverrideMinutes?: number | null;
    now?: Date;
  }): Promise<{
    doctorExists: boolean;
    date: string;
    branchId: string | null;
    timeZone: string;
    effectiveDurationMinutes: number;
    unavailableCode: string | null;
    unavailableReason: string | null;
    summary: {
      total: number;
      available: number;
      booked: number;
      blocked: number;
      past: number;
    };
    activeBlocks: Array<{
      id: string;
      branchId: string | null;
      startAt: string;
      endAt: string;
      reason: string | null;
      createdVia: string;
    }>;
    slots: Array<{
      timeSlot: string;
      slotStart: string;
      slotEnd: string;
      status: "AVAILABLE" | "BOOKED" | "BLOCKED" | "PAST";
      block: {
        id: string;
        branchId: string | null;
        reason: string | null;
        createdVia: string;
        startAt: string;
        endAt: string;
      } | null;
      appointment: {
        id: string;
        patientId: string;
        patientName: string;
        patientUhid: string | null;
        tokenNumber: number | null;
        status: string;
        branchId: string | null;
        branchName: string | null;
        branchCode: string | null;
        chiefComplaints: string | null;
      } | null;
    }>;
  }> {
    const { organizationId, doctorId, date: dateStr, branchId } = options;
    const now = options.now ?? new Date();
    const nowMs = now.getTime();

    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      return {
        doctorExists: true,
        date: dateStr,
        branchId: branchId ?? null,
        timeZone: "Asia/Kolkata",
        effectiveDurationMinutes: 15,
        unavailableCode: "INVALID_DATE",
        unavailableReason: "Invalid date format (expected YYYY-MM-DD)",
        summary: { total: 0, available: 0, booked: 0, blocked: 0, past: 0 },
        activeBlocks: [],
        slots: [],
      };
    }

    const [y, m, d] = dateStr.split("-").map(Number);
    const utcMidnightMs = Date.UTC(y, m - 1, d, 0, 0, 0);
    const wideStartUtc = new Date(utcMidnightMs - 14 * 3_600_000);
    const wideEndUtc = new Date(utcMidnightMs + 38 * 3_600_000);

    const [
      docRows,
      profileRows,
      branchRows,
      holidayRows,
      docAssignments,
      allDoctorSchedules,
      branchCalendars,
      wideSlotBlocks,
      activeAppointments,
    ] = await Promise.all([
      db
        .select()
        .from(doctors)
        .where(and(eq(doctors.organizationId, organizationId), eq(doctors.id, doctorId)))
        .limit(1),
      db
        .select({ timezone: clinicProfiles.timezone })
        .from(clinicProfiles)
        .where(eq(clinicProfiles.organizationId, organizationId))
        .limit(1),
      branchId
        ? db
            .select()
            .from(branches)
            .where(and(eq(branches.organizationId, organizationId), eq(branches.id, branchId)))
            .limit(1)
        : Promise.resolve([]),
      db
        .select()
        .from(clinicHolidays)
        .where(
          and(
            eq(clinicHolidays.organizationId, organizationId),
            eq(clinicHolidays.holidayDate, dateStr),
            branchId
              ? or(eq(clinicHolidays.branchId, branchId), isNull(clinicHolidays.branchId))!
              : isNull(clinicHolidays.branchId)
          )
        )
        .limit(1),
      db
        .select()
        .from(doctorBranchAssignments)
        .where(
          and(
            eq(doctorBranchAssignments.organizationId, organizationId),
            eq(doctorBranchAssignments.doctorId, doctorId)
          )
        ),
      db
        .select()
        .from(doctorSchedules)
        .where(
          and(
            eq(doctorSchedules.organizationId, organizationId),
            eq(doctorSchedules.doctorId, doctorId),
            eq(doctorSchedules.isActive, true)
          )
        ),
      branchId
        ? db
            .select()
            .from(monthlyVisitCalendars)
            .where(
              and(
                eq(monthlyVisitCalendars.organizationId, organizationId),
                eq(monthlyVisitCalendars.doctorId, doctorId),
                eq(monthlyVisitCalendars.branchId, branchId),
                eq(monthlyVisitCalendars.calendarMonth, dateStr.slice(0, 7)),
                eq(monthlyVisitCalendars.status, "PUBLISHED")
              )
            )
            .limit(1)
        : Promise.resolve([]),
      db
        .select()
        .from(doctorSlotBlocks)
        .where(
          and(
            eq(doctorSlotBlocks.organizationId, organizationId),
            eq(doctorSlotBlocks.doctorId, doctorId),
            lt(doctorSlotBlocks.startAt, wideEndUtc),
            gt(doctorSlotBlocks.endAt, wideStartUtc)
          )
        ),
      db
        .select({
          id: appointments.id,
          patientId: appointments.patientId,
          patientName: patients.fullName,
          patientUhid: patients.uhid,
          tokenNumber: appointments.tokenNumber,
          status: appointments.status,
          branchId: appointments.branchId,
          branchName: branches.name,
          branchCode: branches.branchCode,
          chiefComplaints: appointments.chiefComplaints,
          appointmentDate: appointments.appointmentDate,
          timeSlot: appointments.timeSlot,
          slotStart: appointments.slotStart,
          slotEnd: appointments.slotEnd,
          durationMinutes: appointments.durationMinutes,
          bufferMinutes: appointments.bufferMinutes,
        })
        .from(appointments)
        .innerJoin(patients, eq(appointments.patientId, patients.id))
        .leftJoin(branches, eq(appointments.branchId, branches.id))
        .where(
          and(
            eq(appointments.organizationId, organizationId),
            eq(appointments.doctorId, doctorId),
            isNull(appointments.therapyStationNumber),
            inArray(appointments.status, [
              "pending_approval",
              "scheduled",
              "arrived",
              "in_consultation",
              "completed",
            ]),
            or(
              eq(appointments.appointmentDate, dateStr),
              and(
                lt(appointments.slotStart, wideEndUtc),
                gt(appointments.slotEnd, wideStartUtc)
              )
            )
          )
        ),
    ]);

    const doctorExists = Boolean(docRows[0]);
    const clinicTimeZone = profileRows[0]?.timezone || "Asia/Kolkata";
    const resolution = this.resolveDayScheduleAndContext({
      organizationId,
      dateStr,
      docRow: docRows[0] ?? null,
      clinicTimeZone,
      branchId,
      branchRow: branchRows[0] ?? null,
      holiday: holidayRows[0] ?? null,
      docAssignments,
      appointmentTypeRow: null,
      allDoctorSchedules,
      branchCalendars,
      durationOverrideMinutes: options.durationOverrideMinutes,
      now,
    });

    if ("unavailable" in resolution) {
      const u = resolution.unavailable;
      return {
        doctorExists,
        date: dateStr,
        branchId: branchId ?? null,
        timeZone: clinicTimeZone,
        effectiveDurationMinutes: u.effectiveDurationMinutes,
        unavailableCode: u.unavailableCode ?? null,
        unavailableReason: u.unavailableReason ?? null,
        summary: { total: 0, available: 0, booked: 0, blocked: 0, past: 0 },
        activeBlocks: [],
        slots: [],
      };
    }

    const { ready } = resolution;
    const { timeZone, scheduleList, effectiveDurationMinutes, bufferMinutes, hasDurationOrType, dayStartUtc, dayEndUtc } = ready;
    const dayBlocks = wideSlotBlocks.filter(
      (b) => b.startAt < dayEndUtc && b.endAt > dayStartUtc
    );

    const matrixSlots: Array<{
      timeSlot: string;
      slotStart: string;
      slotEnd: string;
      status: "AVAILABLE" | "BOOKED" | "BLOCKED" | "PAST";
      block: {
        id: string;
        branchId: string | null;
        reason: string | null;
        createdVia: string;
        startAt: string;
        endAt: string;
      } | null;
      appointment: {
        id: string;
        patientId: string;
        patientName: string;
        patientUhid: string | null;
        tokenNumber: number | null;
        status: string;
        branchId: string | null;
        branchName: string | null;
        branchCode: string | null;
        chiefComplaints: string | null;
      } | null;
    }> = [];

    const summary = { total: 0, available: 0, booked: 0, blocked: 0, past: 0 };
    const seenTimes = new Set<string>();

    for (const sched of scheduleList) {
      const stepMins = sched.slotDurationMins || 15;
      const requiredDurationMins = hasDurationOrType ? effectiveDurationMinutes : stepMins;
      const totalOccupiedMins = requiredDurationMins + bufferMinutes;
      const startMins = parseMinutes(sched.startTime);
      const endMins = parseMinutes(sched.endTime);

      for (let cur = startMins; cur + totalOccupiedMins <= endMins; cur += stepMins) {
        const slotTimeStr = formatMinutes(cur);
        if (seenTimes.has(slotTimeStr)) continue;
        seenTimes.add(slotTimeStr);

        const slotStart = localToUtc(dateStr, slotTimeStr, timeZone);
        const slotEnd = new Date(slotStart.getTime() + totalOccupiedMins * 60 * 1000);

        const matchedApt = activeAppointments.find((apt) => {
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

        const matchedBlock = dayBlocks.find(
          (b) => b.startAt < slotEnd && b.endAt > slotStart
        );

        let status: "AVAILABLE" | "BOOKED" | "BLOCKED" | "PAST" = "AVAILABLE";
        if (matchedApt) {
          status = "BOOKED";
          summary.booked++;
        } else if (matchedBlock) {
          status = "BLOCKED";
          summary.blocked++;
        } else if (slotStart.getTime() <= nowMs) {
          status = "PAST";
          summary.past++;
        } else {
          status = "AVAILABLE";
          summary.available++;
        }

        summary.total++;
        matrixSlots.push({
          timeSlot: slotTimeStr,
          slotStart: slotStart.toISOString(),
          slotEnd: slotEnd.toISOString(),
          status,
          block: matchedBlock
            ? {
                id: matchedBlock.id,
                branchId: matchedBlock.branchId,
                reason: matchedBlock.reason,
                createdVia: matchedBlock.createdVia,
                startAt: matchedBlock.startAt.toISOString(),
                endAt: matchedBlock.endAt.toISOString(),
              }
            : null,
          appointment: matchedApt
            ? {
                id: matchedApt.id,
                patientId: matchedApt.patientId,
                patientName: matchedApt.patientName,
                patientUhid: matchedApt.patientUhid,
                tokenNumber: matchedApt.tokenNumber,
                status: matchedApt.status,
                branchId: matchedApt.branchId,
                branchName: matchedApt.branchName,
                branchCode: matchedApt.branchCode,
                chiefComplaints: matchedApt.chiefComplaints,
              }
            : null,
        });
      }
    }

    return {
      doctorExists,
      date: dateStr,
      branchId: branchId ?? null,
      timeZone,
      effectiveDurationMinutes,
      unavailableCode: null,
      unavailableReason: null,
      summary,
      activeBlocks: dayBlocks.map((b) => ({
        id: b.id,
        branchId: b.branchId,
        startAt: b.startAt.toISOString(),
        endAt: b.endAt.toISOString(),
        reason: b.reason,
        createdVia: b.createdVia,
      })),
      slots: matrixSlots,
    };
  }

  /**
   * Computes next 3 open slots at the branch and alternate branch availability when a slot/date is blocked or unavailable.
   * Batches all metadata and 14-day / alternate-branch occupancy queries into 2 parallel DB round-trips.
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
    const nowMs = now.getTime();
    const nextBranchSlots: SchedulingRecommendations["nextBranchSlots"] = [];
    const alternateBranches: AlternateBranchRecommendation[] = [];

    if (!isValidCalendarDate(date)) {
      return { nextBranchSlots, alternateBranches };
    }

    // Batch 1: fetch clinic profile, active branches, active doctors, assignments & appointmentType in parallel
    const [profileRows, allBranches, allDocs, allAssigns, typeRows] = await Promise.all([
      db
        .select({ timezone: clinicProfiles.timezone })
        .from(clinicProfiles)
        .where(eq(clinicProfiles.organizationId, organizationId))
        .limit(1),
      db
        .select()
        .from(branches)
        .where(and(eq(branches.organizationId, organizationId), eq(branches.isActive, true)))
        .orderBy(asc(branches.createdAt)),
      db
        .select()
        .from(doctors)
        .where(and(eq(doctors.organizationId, organizationId), eq(doctors.isActive, true))),
      db
        .select()
        .from(doctorBranchAssignments)
        .where(eq(doctorBranchAssignments.organizationId, organizationId)),
      appointmentTypeId
        ? db
            .select()
            .from(appointmentTypes)
            .where(
              and(
                eq(appointmentTypes.organizationId, organizationId),
                eq(appointmentTypes.id, appointmentTypeId),
                eq(appointmentTypes.isActive, true)
              )
            )
            .limit(1)
        : Promise.resolve([]),
    ]);

    const clinicTimeZone = profileRows[0]?.timezone || "Asia/Kolkata";
    const typeRow = typeRows[0] ?? null;
    const requestedDoc = allDocs.find((d) => d.id === doctorId) ?? null;
    const requestedBranch = branchId ? allBranches.find((b) => b.id === branchId) ?? null : null;

    // Determine candidate dates for same-branch lookahead (Loop 1)
    const sameBranchCandidateDates: string[] = [];
    if (requestedBranch && requestedDoc) {
      const reqDocAssigns = allAssigns.filter((a) => a.doctorId === requestedDoc.id);
      const reqAssign = reqDocAssigns.find((a) => a.branchId === requestedBranch.id) ?? null;
      const canUseTypeHere =
        !appointmentTypeId ||
        (typeRow !== null &&
          isPractitionerEligibleForType({
            appointmentType: typeRow,
            doctor: requestedDoc,
            assignment: reqAssign,
            branchId: requestedBranch.id,
          }));
      const assignActiveHere =
        reqAssign
          ? reqAssign.isActive && reqAssign.assignmentMode !== "UNAVAILABLE"
          : reqDocAssigns.length === 0;

      if (canUseTypeHere && assignActiveHere) {
        const horizon = Math.min(requestedBranch.advanceBookingWindowDays || 14, 14);
        const [y, m, d] = date.split("-").map(Number);
        for (let offset = 0; offset <= horizon; offset++) {
          const dt = new Date(Date.UTC(y, m - 1, d + offset));
          sameBranchCandidateDates.push(dt.toISOString().split("T")[0]);
        }
      }
    }

    // Determine eligible (altBranch, cand) pairs for alternate-branch lookahead (Loop 2)
    const otherBranches = allBranches.filter((b) => {
      if (branchId && b.id === branchId) return false;
      if (typeRow && typeRow.allowedBranchIds.length > 0 && !typeRow.allowedBranchIds.includes(b.id)) {
        return false;
      }
      return true;
    });

    const candidateDocsOrdered = [
      ...allDocs.filter((d) => d.id === doctorId),
      ...allDocs.filter((d) => d.id !== doctorId),
    ];

    const altPairsByBranch = new Map<
      string,
      { branch: typeof branches.$inferSelect; candidates: (typeof doctors.$inferSelect)[] }
    >();
    const neededDocIdSet = new Set<string>();
    if (sameBranchCandidateDates.length > 0 && requestedDoc) {
      neededDocIdSet.add(requestedDoc.id);
    }

    for (const altBranch of otherBranches) {
      const altTz = altBranch.timezone || clinicTimeZone;
      const altDow = getDayOfWeekInTimezone(date, altTz);
      const altDayKey = OPERATING_HOUR_DAY_KEYS[altDow];
      const altDayHours = (altBranch.operatingHoursJson as OperatingHoursMap | null)?.[altDayKey];
      if (altDayHours && altDayHours.enabled === false) continue;

      const altTodayStr = getLocalDateString(altTz, now);
      if (diffCalendarDays(altTodayStr, date) > altBranch.advanceBookingWindowDays) continue;

      const validCands: (typeof doctors.$inferSelect)[] = [];
      for (const cand of candidateDocsOrdered) {
        const docAssigns = allAssigns.filter((a) => a.doctorId === cand.id);
        const assign = docAssigns.find((a) => a.branchId === altBranch.id) || null;
        if (appointmentTypeId && !typeRow) continue;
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
        } else if (!assign && docAssigns.length > 0) {
          continue;
        }
        validCands.push(cand);
        neededDocIdSet.add(cand.id);
      }
      if (validCands.length > 0) {
        altPairsByBranch.set(altBranch.id, { branch: altBranch, candidates: validCands });
      }
    }

    const neededDocIds = Array.from(neededDocIdSet);
    if (neededDocIds.length === 0) {
      return { nextBranchSlots, alternateBranches };
    }

    const maxDate =
      sameBranchCandidateDates.length > 0
        ? sameBranchCandidateDates[sameBranchCandidateDates.length - 1]
        : date;
    const minUtc = new Date(localToUtc(date, "00:00", clinicTimeZone).getTime() - 24 * 3_600_000);
    const maxUtc = new Date(localToUtc(maxDate, "00:00", clinicTimeZone).getTime() + 48 * 3_600_000);

    // Batch 2: fetch all holidays, schedules, monthly calendars, slot blocks, and active appointments in 1 parallel RTT
    const [allHolidays, allSchedules, allCalendars, allBlocks, allActiveAppointments] =
      await Promise.all([
        db
          .select()
          .from(clinicHolidays)
          .where(
            and(
              eq(clinicHolidays.organizationId, organizationId),
              eq(clinicHolidays.isActive, true),
              gte(clinicHolidays.holidayDate, date),
              lte(clinicHolidays.holidayDate, maxDate)
            )
          ),
        db
          .select()
          .from(doctorSchedules)
          .where(
            and(
              eq(doctorSchedules.organizationId, organizationId),
              inArray(doctorSchedules.doctorId, neededDocIds),
              eq(doctorSchedules.isActive, true)
            )
          )
          .orderBy(doctorSchedules.startTime),
        db
          .select()
          .from(monthlyVisitCalendars)
          .where(
            and(
              eq(monthlyVisitCalendars.organizationId, organizationId),
              inArray(monthlyVisitCalendars.doctorId, neededDocIds)
            )
          ),
        db
          .select()
          .from(doctorSlotBlocks)
          .where(
            and(
              eq(doctorSlotBlocks.organizationId, organizationId),
              inArray(doctorSlotBlocks.doctorId, neededDocIds),
              lt(doctorSlotBlocks.startAt, maxUtc),
              gt(doctorSlotBlocks.endAt, minUtc)
            )
          ),
        db
          .select({
            id: appointments.id,
            doctorId: appointments.doctorId,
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
              inArray(appointments.doctorId, neededDocIds),
              isNull(appointments.therapyStationNumber),
              inArray(appointments.status, [
                "pending_approval",
                "scheduled",
                "arrived",
                "in_consultation",
              ]),
              or(
                and(
                  gte(appointments.appointmentDate, date),
                  lte(appointments.appointmentDate, maxDate)
                ),
                and(
                  lt(appointments.slotStart, maxUtc),
                  gt(appointments.slotEnd, minUtc)
                )
              )
            )
          ),
      ]);

    // Index fetched rows by doctorId for O(1) lookup in memory
    const assignsByDoc = new Map<string, (typeof doctorBranchAssignments.$inferSelect)[]>();
    for (const a of allAssigns) {
      const list = assignsByDoc.get(a.doctorId) ?? [];
      list.push(a);
      assignsByDoc.set(a.doctorId, list);
    }
    const schedulesByDoc = new Map<string, (typeof doctorSchedules.$inferSelect)[]>();
    for (const s of allSchedules) {
      const list = schedulesByDoc.get(s.doctorId) ?? [];
      list.push(s);
      schedulesByDoc.set(s.doctorId, list);
    }
    const calendarsByDocBranch = new Map<string, (typeof monthlyVisitCalendars.$inferSelect)[]>();
    for (const c of allCalendars) {
      const key = `${c.doctorId}:${c.branchId}`;
      const list = calendarsByDocBranch.get(key) ?? [];
      list.push(c);
      calendarsByDocBranch.set(key, list);
    }
    const blocksByDoc = new Map<string, (typeof doctorSlotBlocks.$inferSelect)[]>();
    for (const b of allBlocks) {
      const list = blocksByDoc.get(b.doctorId) ?? [];
      list.push(b);
      blocksByDoc.set(b.doctorId, list);
    }
    const apptsByDoc = new Map<string, typeof allActiveAppointments>();
    for (const apt of allActiveAppointments) {
      const list = apptsByDoc.get(apt.doctorId) ?? [];
      list.push(apt);
      apptsByDoc.set(apt.doctorId, list);
    }

    // 1. Evaluate same branch across next 14 days in memory
    if (requestedBranch && requestedDoc && sameBranchCandidateDates.length > 0) {
      const docAssigns = assignsByDoc.get(requestedDoc.id) ?? [];
      const docSchedules = schedulesByDoc.get(requestedDoc.id) ?? [];
      const docBranchCals =
        calendarsByDocBranch.get(`${requestedDoc.id}:${requestedBranch.id}`) ?? [];
      const docBlocks = (blocksByDoc.get(requestedDoc.id) ?? []).filter(
        (b) => b.branchId === requestedBranch.id || b.branchId === null
      );
      const docAppts = apptsByDoc.get(requestedDoc.id) ?? [];

      for (const candidateDate of sameBranchCandidateDates) {
        if (nextBranchSlots.length >= 3) break;

        const holiday =
          allHolidays.find(
            (h) =>
              h.holidayDate === candidateDate &&
              (h.branchId === requestedBranch.id || h.branchId === null)
          ) ?? null;

        const res = this.resolveDayScheduleAndContext({
          organizationId,
          dateStr: candidateDate,
          docRow: requestedDoc,
          clinicTimeZone,
          branchId: requestedBranch.id,
          branchRow: requestedBranch,
          holiday,
          docAssignments: docAssigns,
          appointmentTypeId,
          appointmentTypeRow: typeRow,
          allDoctorSchedules: docSchedules,
          branchCalendars: docBranchCals,
          durationOverrideMinutes,
          now,
        });

        if ("unavailable" in res) continue;

        const dayBlocks = docBlocks.filter(
          (b) => b.startAt < res.ready.dayEndUtc && b.endAt > res.ready.dayStartUtc
        );
        const slotRes = this.evaluateSlotsAgainstOccupancy({
          ready: res.ready,
          dateStr: candidateDate,
          slotBlocks: dayBlocks,
          activeAppointments: docAppts,
          maxSlots: 3 - nextBranchSlots.length,
          filterPast: true,
          enforceAdvanceNotice: true,
          nowMs,
        });

        for (const slot of slotRes.slots) {
          if (nextBranchSlots.length >= 3) break;
          nextBranchSlots.push({
            date: candidateDate,
            doctorId,
            doctorName: requestedDoc.fullName || "Practitioner",
            slot,
          });
        }
      }
    }

    // 2. Evaluate alternate active branches in memory
    for (const altBranch of otherBranches) {
      if (alternateBranches.length >= 2) break;
      const entry = altPairsByBranch.get(altBranch.id);
      if (!entry) continue;

      const holiday =
        allHolidays.find(
          (h) => h.holidayDate === date && (h.branchId === altBranch.id || h.branchId === null)
        ) ?? null;

      for (const cand of entry.candidates) {
        const docAssigns = assignsByDoc.get(cand.id) ?? [];
        const docSchedules = schedulesByDoc.get(cand.id) ?? [];
        const docBranchCals = calendarsByDocBranch.get(`${cand.id}:${altBranch.id}`) ?? [];
        const docBlocks = (blocksByDoc.get(cand.id) ?? []).filter(
          (b) => b.branchId === altBranch.id || b.branchId === null
        );
        const docAppts = apptsByDoc.get(cand.id) ?? [];

        const res = this.resolveDayScheduleAndContext({
          organizationId,
          dateStr: date,
          docRow: cand,
          clinicTimeZone,
          branchId: altBranch.id,
          branchRow: altBranch,
          holiday,
          docAssignments: docAssigns,
          appointmentTypeId,
          appointmentTypeRow: typeRow,
          allDoctorSchedules: docSchedules,
          branchCalendars: docBranchCals,
          durationOverrideMinutes,
          now,
        });

        if ("unavailable" in res) continue;

        const dayBlocks = docBlocks.filter(
          (b) => b.startAt < res.ready.dayEndUtc && b.endAt > res.ready.dayStartUtc
        );
        const slotRes = this.evaluateSlotsAgainstOccupancy({
          ready: res.ready,
          dateStr: date,
          slotBlocks: dayBlocks,
          activeAppointments: docAppts,
          maxSlots: 3,
          filterPast: true,
          enforceAdvanceNotice: true,
          nowMs,
        });

        if (slotRes.slots.length > 0) {
          alternateBranches.push({
            branchId: altBranch.id,
            branchName: altBranch.name,
            branchCode: altBranch.branchCode,
            doctorId: cand.id,
            doctorName: cand.fullName,
            date,
            slots: slotRes.slots,
          });
          break;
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
    actor?: AppointmentActorContext,
    existingTx?: DbTransaction
  ): Promise<{ appointment: AppointmentEntity; isDuplicate?: boolean }> {
    const now = input.now ?? new Date();
    const nowMs = now.getTime();

    const trimmedKey = input.idempotencyKey?.trim() || null;
    const providedEnquiryTicketId = input.enquiryTicketId?.trim() || null;
    const providedWaitlistEntryId = input.waitlistEntryId?.trim() || null;

    // 1-3. Single parallel DB round-trip for idempotency, entity validation, timezone, and schedule metadata
    const [
      existingIdempotentRows,
      patientRows,
      doctorRows,
      branchRows,
      docAssignments,
      appointmentTypeRows,
      ticketRows,
      wlRows,
      profileRows,
      holidayRows,
      allDoctorSchedules,
      branchCalendars,
    ] = await Promise.all([
      trimmedKey
        ? db
            .select()
            .from(appointments)
            .where(
              and(
                eq(appointments.organizationId, clinicId),
                eq(appointments.idempotencyKey, trimmedKey)
              )
            )
            .limit(1)
        : Promise.resolve([]),
      db
        .select({
          id: patients.id,
          fullName: patients.fullName,
          phone: patients.phone,
          phoneE164: patients.phoneE164,
          communicationConsent: patients.communicationConsent,
          referralSource: patients.referralSource,
          referringDoctorName: patients.referringDoctorName,
        })
        .from(patients)
        .where(and(eq(patients.organizationId, clinicId), eq(patients.id, input.patientId)))
        .limit(1),
      db
        .select()
        .from(doctors)
        .where(and(eq(doctors.organizationId, clinicId), eq(doctors.id, input.doctorId)))
        .limit(1),
      input.branchId
        ? db
            .select()
            .from(branches)
            .where(and(eq(branches.organizationId, clinicId), eq(branches.id, input.branchId)))
            .limit(1)
        : Promise.resolve([]),
      input.branchId
        ? db
            .select()
            .from(doctorBranchAssignments)
            .where(
              and(
                eq(doctorBranchAssignments.organizationId, clinicId),
                eq(doctorBranchAssignments.doctorId, input.doctorId)
              )
            )
        : Promise.resolve([]),
      input.appointmentTypeId
        ? db
            .select()
            .from(appointmentTypes)
            .where(
              and(
                eq(appointmentTypes.organizationId, clinicId),
                eq(appointmentTypes.id, input.appointmentTypeId)
              )
            )
            .limit(1)
        : Promise.resolve([]),
      providedEnquiryTicketId
        ? db
            .select({ id: enquiryTickets.id })
            .from(enquiryTickets)
            .where(
              and(
                eq(enquiryTickets.organizationId, clinicId),
                eq(enquiryTickets.id, providedEnquiryTicketId)
              )
            )
            .limit(1)
        : Promise.resolve([]),
      providedWaitlistEntryId
        ? db
            .select({ id: waitlistEntries.id })
            .from(waitlistEntries)
            .where(
              and(
                eq(waitlistEntries.organizationId, clinicId),
                eq(waitlistEntries.id, providedWaitlistEntryId)
              )
            )
            .limit(1)
        : Promise.resolve([]),
      db
        .select({ timezone: clinicProfiles.timezone })
        .from(clinicProfiles)
        .where(eq(clinicProfiles.organizationId, clinicId))
        .limit(1),
      input.branchId
        ? db
            .select()
            .from(clinicHolidays)
            .where(
              and(
                eq(clinicHolidays.organizationId, clinicId),
                eq(clinicHolidays.holidayDate, input.appointmentDate),
                eq(clinicHolidays.isActive, true),
                or(eq(clinicHolidays.branchId, input.branchId), isNull(clinicHolidays.branchId))!
              )
            )
            .limit(1)
        : db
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
            .limit(1),
      input.branchId || input.appointmentTypeId
        ? db
            .select()
            .from(doctorSchedules)
            .where(
              and(
                eq(doctorSchedules.organizationId, clinicId),
                eq(doctorSchedules.doctorId, input.doctorId),
                eq(doctorSchedules.isActive, true)
              )
            )
            .orderBy(doctorSchedules.startTime)
        : Promise.resolve([]),
      input.branchId
        ? db
            .select()
            .from(monthlyVisitCalendars)
            .where(
              and(
                eq(monthlyVisitCalendars.organizationId, clinicId),
                eq(monthlyVisitCalendars.doctorId, input.doctorId),
                eq(monthlyVisitCalendars.branchId, input.branchId)
              )
            )
        : Promise.resolve([]),
    ]);

    if (existingIdempotentRows[0]) {
      return { appointment: existingIdempotentRows[0], isDuplicate: true };
    }

    const patientRow = patientRows[0];
    if (!patientRow) {
      throw new AppointmentReferenceError("Selected patient does not belong to this clinic.");
    }

    // SOP Page 6: Booking cannot be confirmed without communication consent if explicitly declined/missing
    if (
      input.communicationConsent === false ||
      (input.communicationConsent !== true && patientRow.communicationConsent === false)
    ) {
      throw new SchedulingRuleError(
        "WhatsApp/SMS/Email communication consent is required before confirming an appointment.",
        400,
        "COMMUNICATION_CONSENT_REQUIRED"
      );
    }

    const resolvedReferralSource = input.referralSource ?? patientRow.referralSource ?? null;
    const resolvedReferringDoctorName =
      input.referringDoctorName?.trim() || patientRow.referringDoctorName?.trim() || null;

    if (resolvedReferralSource === "DOCTOR_REFERRAL" && !resolvedReferringDoctorName) {
      throw new SchedulingRuleError(
        "Referring Doctor Name is mandatory when Referral Source is Doctor Referral.",
        400,
        "REFERRING_DOCTOR_REQUIRED"
      );
    }

    const effectiveHasReferral = Boolean(
      input.hasReferral || resolvedReferralSource === "DOCTOR_REFERRAL"
    );

    const doctorRow = doctorRows[0];
    if (!doctorRow || !doctorRow.isActive) {
      throw new AppointmentReferenceError("Selected practitioner is inactive or does not belong to this clinic.");
    }

    let branchRow: typeof branches.$inferSelect | null = null;
    let branchAssign: typeof doctorBranchAssignments.$inferSelect | null = null;

    if (input.branchId) {
      const br = branchRows[0];
      if (!br) {
        throw new AppointmentReferenceError("Selected branch does not belong to this clinic.");
      }
      if (!br.isActive) {
        throw new SchedulingRuleError("Selected branch is currently inactive.", 400, "BRANCH_INACTIVE");
      }
      branchRow = br;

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
      const at = appointmentTypeRows[0];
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

    if (providedEnquiryTicketId && !ticketRows[0]) {
      throw new AppointmentReferenceError("Selected enquiry ticket does not belong to this clinic.");
    }

    if (providedWaitlistEntryId && !wlRows[0]) {
      throw new AppointmentReferenceError("Selected waitlist entry does not belong to this clinic.");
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
          !effectiveHasReferral
        ) {
          throw new SchedulingRuleError(
            `${appointmentTypeRow.name} requires either an existing patient record or a referral.`,
            400,
            "REFERRAL_OR_EXISTING_REQUIRED"
          );
        }
      }

      if (appointmentTypeRow.requiresReferral && !effectiveHasReferral) {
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

      // Doctor Approval workflow applies only to non-walk-in bookings (e.g. WhatsApp, online, phone)
      const isWalkInBooking =
        Boolean(input.isWalkIn) || input.bookingChannel === "WALK_IN";

      if (appointmentTypeRow.requiresDoctorApproval && !isWalkInBooking) {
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

    // 5. Resolve clinic/branch timezone for slot normalization
    const clinicTimeZone = profileRows[0]?.timezone || "Asia/Kolkata";
    const timeZone = branchRow?.timezone || clinicTimeZone;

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

    // 6. In-memory branch-aware scheduling rules enforcement (uses single-batch metadata above)
    if (branchRow || appointmentTypeRow) {
      const resolution = this.resolveDayScheduleAndContext({
        organizationId: clinicId,
        dateStr: input.appointmentDate,
        docRow: doctorRow,
        clinicTimeZone,
        branchId: input.branchId,
        branchRow,
        holiday: holidayRows[0] ?? null,
        docAssignments,
        appointmentTypeId: input.appointmentTypeId,
        appointmentTypeRow,
        allDoctorSchedules,
        branchCalendars,
        durationOverrideMinutes: durationOverrideMinutes ?? effectiveDurationMinutes,
        now,
      });

      if ("unavailable" in resolution) {
        const unavailableCode = resolution.unavailable.unavailableCode;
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
          resolution.unavailable.unavailableReason ||
            (unavailableCode === "NO_SCHEDULE_FOR_DATE"
              ? "Practitioner has no scheduled shift on this date."
              : "Selected date is unavailable for booking."),
          unavailableCode === "BOOKING_WINDOW_EXCEEDED" ? 400 : 409,
          unavailableCode || "SCHEDULING_RULE_VIOLATION",
          recs.nextBranchSlots.map((n) => n.slot),
          recs.alternateBranches
        );
      }

      // Enforce minAdvanceNoticeHours (e.g. 48h for Dr. Rajeev)
      const enforceNotice = input.enforceAdvanceNotice ?? true;
      const effectiveMinNoticeHours = Math.max(
        doctorRow.minAdvanceNoticeHours || 0,
        branchAssign?.minNoticeHours || 0
      );
      if (
        enforceNotice &&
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
    } else if (parsedStart && holidayRows[0]) {
      throw new SchedulingRuleError(
        `Clinic is closed on ${input.appointmentDate} (${holidayRows[0].name}).`,
        409,
        "HOLIDAY_CLOSED"
      );
    }

    // 7 & 8. Atomic write with date-scoped token lock + per-doctor advisory lock, sequential token,
    // block/overlap checks, and Transactional Outbox
    const runInsert = async (tx: DbTransaction) => {
        // Serialize daily token assignment for (clinicId, appointmentDate) before the doctor lock
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtext(${`${clinicId}:token:${input.appointmentDate}`}))`
        );
        // Serialize concurrent bookings for same (clinicId, doctorId) to prevent variable-duration overlap races
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtext(${`${clinicId}:${input.doctorId}`}))`
        );

        const blockPromise =
          parsedStart && parsedEnd
            ? (() => {
                const blockWhere = [
                  eq(doctorSlotBlocks.organizationId, clinicId),
                  eq(doctorSlotBlocks.doctorId, input.doctorId),
                  lt(doctorSlotBlocks.startAt, parsedEnd),
                  gt(doctorSlotBlocks.endAt, parsedStart),
                ];
                return tx.select().from(doctorSlotBlocks).where(and(...blockWhere)).limit(1);
              })()
            : Promise.resolve([]);

        const overlapPromise =
          parsedStart && parsedEnd
            ? tx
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
                    isNull(appointments.therapyStationNumber),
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
                .limit(1)
            : Promise.resolve([]);

        const maxTokenPromise = input.tokenNumber
          ? Promise.resolve([])
          : tx
              .select({
                maxToken: sql<number>`COALESCE(MAX(${appointments.tokenNumber}), 0)::int`,
              })
              .from(appointments)
              .where(
                and(
                  eq(appointments.organizationId, clinicId),
                  eq(appointments.appointmentDate, input.appointmentDate)
                )
              );

        const [conflictingBlocks, overlappingApts, maxTokenRows] = await Promise.all([
          blockPromise,
          overlapPromise,
          maxTokenPromise,
        ]);

        if (conflictingBlocks.length > 0) {
          throw new SlotBlockedError(conflictingBlocks[0].reason || undefined);
        }

        if (overlappingApts.length > 0) {
          throw new SlotConflictError(
            `Dr. slot at ${input.timeSlot} (${input.appointmentDate}) overlaps an existing ${overlappingApts[0].timeSlot} booking.`
          );
        }

        const tokenNumber = input.tokenNumber || Number(maxTokenRows[0]?.maxToken || 0) + 1;
        const preVisitRequired = appointmentTypeRow?.preRegMode === "REQUIRED";
        const preVisitFormStatus: AppointmentEntity["preVisitFormStatus"] = preVisitRequired
          ? "PENDING"
          : "NOT_REQUIRED";
        const preVisitFormToken = preVisitRequired ? crypto.randomUUID() : null;
        const isConfirmedImmediately = initialStatus === "scheduled";
        const confirmedAt = isConfirmedImmediately ? now : null;
        const confirmationSentAt = isConfirmedImmediately ? now : null;
        const arrivalRecordedAt: Date | null = null;
        const confirmationChannelsJson = isConfirmedImmediately
          ? ["WHATSAPP", "SMS", "EMAIL"]
          : [];
        const resolvedBookingChannel =
          input.bookingChannel ||
          (input.isWalkIn ? "WALK_IN" : undefined) ||
          input.source ||
          "WEB";

        const preAssignedApptId = crypto.randomUUID();
        const preAssignedTicketId = providedEnquiryTicketId ?? crypto.randomUUID();

        const [finalAppointment] = await tx
          .insert(appointments)
          .values({
            id: preAssignedApptId,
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
            visitType: input.visitType === "TELECOMMUNICATION" ? "TELECOMMUNICATION" : "ON_CENTRE",
            bookingChannel: resolvedBookingChannel,
            enquiryTicketId:
              input.suppressEnquiryTicket && !providedEnquiryTicketId
                ? null
                : preAssignedTicketId,
            waitlistEntryId: providedWaitlistEntryId,
            idempotencyKey: trimmedKey,
            tokenNumber,
            priority: input.priority || "normal",
            chiefComplaints: input.chiefComplaints?.trim() || null,
            consultationFee:
              input.consultationFee && parseFloat(input.consultationFee) > 0
                ? input.consultationFee
                : doctorRow.consultationFee || "0.00",
            seriesId: input.seriesId || null,
            sessionNumber: input.sessionNumber ?? null,
            totalSessions: input.totalSessions ?? null,
            sessionNotes: input.sessionNotes?.trim() || null,
            status: initialStatus,
            approvalStatus,
            approvedByUserId,
            approvedAt,
            approvalNotes,
            arrivalRecordedAt,
            durationOverrideMinutes,
            durationOverrideByUserId,
            durationOverrideReason,
            hasReferral: effectiveHasReferral,
            referralSource: resolvedReferralSource,
            referringDoctorName: resolvedReferringDoctorName,
            referringClinicName: input.referringClinicName?.trim() || null,
            referralNotes: input.referralNotes?.trim() || null,
            communicationConsent: input.communicationConsent ?? true,
            confirmedAt,
            confirmationSentAt,
            confirmationChannelsJson,
            preVisitFormStatus,
            preVisitFormToken,
          })
          .returning();

        // SOP Step 1: Every enquiry/booking must have a linked CRM enquiry ticket (no bookings outside the system)
        const postInsertOps: Promise<unknown>[] = [];

        if (input.branchId) {
          postInsertOps.push(
            tx
              .update(patients)
              .set({ branchId: input.branchId, updatedAt: now })
              .where(
                and(
                  eq(patients.organizationId, clinicId),
                  eq(patients.id, input.patientId),
                  isNull(patients.branchId)
                )
              )
          );
        }

        if (providedEnquiryTicketId) {
          if (!input.suppressEnquiryTicket) {
            postInsertOps.push(
              tx
                .update(enquiryTickets)
                .set({
                  status: "CONVERTED",
                  patientId: input.patientId,
                  appointmentId: finalAppointment.id,
                  updatedAt: now,
                })
                .where(
                  and(
                    eq(enquiryTickets.organizationId, clinicId),
                    eq(enquiryTickets.id, providedEnquiryTicketId)
                  )
                )
            );
          }
        } else if (!input.suppressEnquiryTicket) {
          const validReferralSources: ReadonlySet<string> = new Set([
            "WALK_IN",
            "WHATSAPP",
            "PHONE",
            "WEBSITE",
            "GOOGLE",
            "JUSTDIAL",
            "DOCTOR_REFERRAL",
            "SOCIAL_MEDIA",
          ]);
          const enquiryReferralSource =
            resolvedReferralSource && validReferralSources.has(resolvedReferralSource)
              ? (resolvedReferralSource as EnquiryTicketEntity["referralSource"])
              : null;
          const enquiryChannel: EnquiryTicketEntity["channel"] =
            resolvedBookingChannel === "WEB" ? "WALK_IN" : resolvedBookingChannel;

          postInsertOps.push(
            tx.insert(enquiryTickets).values({
              id: preAssignedTicketId,
              organizationId: clinicId,
              branchId: input.branchId || null,
              ticketNumber: `ENQ-${now.getUTCFullYear()}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`,
              channel: enquiryChannel,
              patientId: input.patientId,
              patientName: patientRow.fullName,
              phone: patientRow.phone,
              phoneE164: patientRow.phoneE164 || null,
              preferredAppointmentTypeId: input.appointmentTypeId || null,
              preferredDoctorId: input.doctorId,
              preferredDate: input.appointmentDate,
              chiefComplaint: input.chiefComplaints?.trim() || null,
              referralSource: enquiryReferralSource,
              referringDoctorName: resolvedReferringDoctorName,
              status: "CONVERTED",
              isAfterHours: false,
              isMissedCall: false,
              appointmentId: finalAppointment.id,
              waitlistEntryId: providedWaitlistEntryId,
              createdByUserId: actor?.userId || null,
              notes: "Auto-created CRM enquiry ticket on direct booking (SOP Step 1).",
              createdAt: now,
              updatedAt: now,
            })
          );
        }

        // Persist explicit opt-in consent on patient master if previously false/unset
        if (input.communicationConsent === true && patientRow.communicationConsent !== true) {
          postInsertOps.push(
            tx
              .update(patients)
              .set({
                communicationConsent: true,
                communicationConsentAt: now,
                updatedAt: now,
              })
              .where(and(eq(patients.organizationId, clinicId), eq(patients.id, input.patientId)))
          );
        }

        // Immutable audit trail for Branch Incharge slot duration overrides
        if (durationOverrideMinutes !== null && actor) {
          postInsertOps.push(
            tx.insert(auditLogs).values({
              organizationId: clinicId,
              branchId: input.branchId || null,
              actorUserId: actor.userId,
              userEmail: actor.userEmail || "staff@clinic.local",
              userRole: actor.role,
              action: "SLOT_DURATION_OVERRIDE",
              module: "appointments",
              entityType: "appointment",
              entityId: finalAppointment.id,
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
            })
          );
        }

        const branchAddress = branchRow
          ? [branchRow.addressLine1, branchRow.city].filter(Boolean).join(", ") || null
          : null;
        const appBaseUrl = env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
        const mapsLink = branchAddress
          ? `https://maps.google.com/?q=${encodeURIComponent(branchAddress)}`
          : null;
        const formLink =
          preVisitRequired && preVisitFormToken
            ? `${appBaseUrl}/appointments?preVisitAppointmentId=${finalAppointment.id}&token=${encodeURIComponent(preVisitFormToken)}`
            : null;
        const senderWabaPhone = branchRow?.wabaPhoneNumber || branchRow?.phone || undefined;

        // Step 8: Enqueue multi-channel confirmation (WhatsApp + SMS + Email simultaneously, SMS fallback)
        const resolvedTz = branchRow?.timezone || profileRows[0]?.timezone || "Asia/Kolkata";
        const formattedStart12 = finalAppointment.slotStart
          ? formatLocalDisplay(finalAppointment.slotStart, resolvedTz)
          : null;
        const formattedEnd12 = finalAppointment.slotEnd
          ? formatLocalDisplay(finalAppointment.slotEnd, resolvedTz)
          : null;
        const timeRange =
          formattedStart12 && formattedEnd12
            ? `${formattedStart12} - ${formattedEnd12}`
            : finalAppointment.timeSlot;

        if (!input.suppressNotifications) postInsertOps.push(
          enqueueWebhookEvent(tx, {
            organizationId: clinicId,
            eventType:
              initialStatus === "pending_approval"
                ? "appointment.pending_approval"
                : "appointment.confirmed",
            payload: {
              appointmentId: finalAppointment.id,
              enquiryTicketId: finalAppointment.enquiryTicketId,
              branchId: finalAppointment.branchId,
              branchCode: branchRow?.branchCode ?? null,
              branchName: branchRow?.name ?? null,
              branchPhone: branchRow?.phone ?? null,
              addressLine1: branchRow?.addressLine1 ?? null,
              addressLine2: branchRow?.addressLine2 ?? null,
              city: branchRow?.city ?? null,
              pincode: branchRow?.pincode ?? null,
              branchAddress,
              mapsLink,
              formLink,
              senderWabaPhone,
              senderBranchCode: branchRow?.branchCode ?? null,
              appointmentTypeId: finalAppointment.appointmentTypeId,
              appointmentTypeName: appointmentTypeRow?.name ?? null,
              medicalReason: appointmentTypeRow?.name ?? finalAppointment.department,
              visitCategory: finalAppointment.seriesId ? "Service (Follow-ups)" : "Consultation",
              seriesId: finalAppointment.seriesId ?? null,
              sessionNumber: finalAppointment.sessionNumber ?? null,
              totalSessions: finalAppointment.totalSessions ?? null,
              department: finalAppointment.department,
              doctorId: finalAppointment.doctorId,
              doctorName: doctorRow.fullName,
              patientId: finalAppointment.patientId,
              patientName: patientRow.fullName,
              recipientPhone: patientRow.phoneE164,
              appointmentDate: finalAppointment.appointmentDate,
              timeSlot: finalAppointment.timeSlot,
              timeSlotEnd: formattedEnd12,
              timeRange,
              tokenNumber: finalAppointment.tokenNumber,
              durationMinutes: finalAppointment.durationMinutes,
              bufferMinutes: finalAppointment.bufferMinutes,
              approvalStatus: finalAppointment.approvalStatus,
              slotStart: finalAppointment.slotStart ? finalAppointment.slotStart.toISOString() : null,
              slotEnd: finalAppointment.slotEnd ? finalAppointment.slotEnd.toISOString() : null,
              source: finalAppointment.source,
              bookingChannel: finalAppointment.bookingChannel,
              channels: isConfirmedImmediately ? ["WHATSAPP", "SMS", "EMAIL"] : ["WHATSAPP"],
              smsFallbackOnWhatsAppFailure: true,
              preVisitFormRequired: preVisitRequired,
              preVisitFormToken,
              preVisitInstructions: preVisitRequired
                ? "Please complete the digital pre-visit patient history form prior to your appointment."
                : "Arrive 10 minutes before your scheduled slot.",
            },
          })
        );

        const doctorNotifyPhone = doctorRow.whatsappPhone || doctorRow.phoneE164 || null;
        if (!input.suppressNotifications && isConfirmedImmediately && doctorNotifyPhone) {
          postInsertOps.push(
            enqueueWebhookEvent(tx, {
              organizationId: clinicId,
              eventType: "appointment.doctor_notified",
              payload: {
                appointmentId: finalAppointment.id,
                recipientRole: "DOCTOR",
                recipientName: doctorRow.fullName,
                recipientPhone: doctorNotifyPhone,
                doctorId: finalAppointment.doctorId,
                doctorName: doctorRow.fullName,
                patientId: finalAppointment.patientId,
                patientName: patientRow.fullName,
                patientPhone: patientRow.phoneE164,
                branchId: finalAppointment.branchId,
                branchCode: branchRow?.branchCode ?? null,
                branchName: branchRow?.name ?? null,
                appointmentDate: finalAppointment.appointmentDate,
                timeSlot: finalAppointment.timeSlot,
                timeRange,
                tokenNumber: finalAppointment.tokenNumber,
                department: finalAppointment.department,
                chiefComplaints: finalAppointment.chiefComplaints ?? null,
                isWalkIn: finalAppointment.bookingChannel === "WALK_IN",
                approvalStatus: finalAppointment.approvalStatus,
                senderWabaPhone,
                channels: ["WHATSAPP"],
              },
            })
          );
        }

        await Promise.all(postInsertOps);

        return { appointment: finalAppointment, isDuplicate: false };
    };

    try {
      if (existingTx) {
        return await runInsert(existingTx);
      }
      return await db.transaction(runInsert);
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

        // Daily token uniqueness index conflict (should be prevented by the date-scoped advisory lock)
        if (
          detail.includes("org_date_token") ||
          detail.includes("token_number") ||
          err.constraint?.includes("org_date_token")
        ) {
          throw new SchedulingRuleError(
            "Token number conflict for this appointment date. Please retry booking.",
            409,
            "TOKEN_CONFLICT"
          );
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
   * Schedules a recurring Care Plan / Therapy session series in PostgreSQL.
   * Pre-validates every session date & slot (including per-session doctor / appointment type
   * overrides) before writing, and rolls back created rows if a concurrent slot collision
   * occurs mid-series. Only the first session creates the CRM enquiry ticket and enqueues
   * confirmation / doctor notifications; sessions 2..N link to the same ticket silently.
   */
  static async createRecurringAppointments(
    clinicId: string,
    baseInput: Omit<CreateAppointmentInput, "appointmentDate" | "timeSlot" | "slotStart" | "slotEnd">,
    sessions: RecurringSessionInput[],
    actor?: AppointmentActorContext
  ): Promise<{ seriesId: string; appointments: AppointmentEntity[]; isDuplicate: boolean }> {
    if (!sessions || sessions.length < 2 || sessions.length > 30) {
      throw new AppointmentReferenceError(
        "Recurring care plan must include between 2 and 30 sessions.",
        "INVALID_SERIES_COUNT"
      );
    }

    // Ensure no duplicate date+time+doctor within the same request
    const seenKeys = new Set<string>();
    for (const s of sessions) {
      const k = `${s.appointmentDate}|${s.timeSlot}|${s.doctorId || baseInput.doctorId}`;
      if (seenKeys.has(k)) {
        throw new AppointmentReferenceError(
          `Duplicate session date & time in schedule (${s.appointmentDate} at ${s.timeSlot}).`,
          "DUPLICATE_SESSION_DATE"
        );
      }
      seenKeys.add(k);
    }

    // Optional: schedule an existing DRAFT care plan (e.g. created from an OPD therapy prescription)
    const { carePlanId: requestedCarePlanId, ...seriesBaseInput } = baseInput;
    let existingCarePlan: typeof carePlans.$inferSelect | null = null;
    if (requestedCarePlanId) {
      const [cp] = await db
        .select()
        .from(carePlans)
        .where(
          and(eq(carePlans.organizationId, clinicId), eq(carePlans.id, requestedCarePlanId))
        )
        .limit(1);
      if (!cp) {
        throw new AppointmentReferenceError(
          "Selected care plan does not belong to this clinic.",
          "CARE_PLAN_NOT_FOUND"
        );
      }
      if (cp.patientId !== baseInput.patientId) {
        throw new AppointmentReferenceError(
          "Selected care plan belongs to a different patient.",
          "CARE_PLAN_PATIENT_MISMATCH"
        );
      }
      const [existingSession] = await db
        .select({ id: appointments.id })
        .from(appointments)
        .where(
          and(
            eq(appointments.organizationId, clinicId),
            eq(appointments.seriesId, requestedCarePlanId)
          )
        )
        .limit(1);
      if (existingSession) {
        throw new SchedulingRuleError(
          "This care plan already has scheduled sessions. Use Extend Plan to add more sessions.",
          409,
          "CARE_PLAN_ALREADY_SCHEDULED"
        );
      }
      existingCarePlan = cp;
    }

    // Pre-validate every session against live doctor schedule, blocks, holidays & bookings
    for (let i = 0; i < sessions.length; i++) {
      const s = sessions[i];
      const sessionDoctorId = s.doctorId || baseInput.doctorId;
      const sessionTypeId =
        s.appointmentTypeId !== undefined ? s.appointmentTypeId : baseInput.appointmentTypeId;
      const sessionDuration =
        s.durationMinutes !== undefined ? s.durationMinutes : baseInput.durationMinutes;

      const ctx = await this.getAvailableSlotsWithContext({
        organizationId: clinicId,
        doctorId: sessionDoctorId,
        date: s.appointmentDate,
        branchId: baseInput.branchId,
        appointmentTypeId: sessionTypeId,
        durationOverrideMinutes: sessionDuration ?? undefined,
        maxSlots: 200,
        filterPastSlots: true,
        now: baseInput.now,
      });

      const match = ctx.slots.find((slot) => slot.timeSlot === s.timeSlot);
      if (!match) {
        throw new SlotConflictError(
          `Session #${i + 1} (${s.appointmentDate} at ${s.timeSlot}) is unavailable${
            ctx.unavailableReason ? `: ${ctx.unavailableReason}` : "."
          } Please pick an open slot for that date.`,
          ctx.slots.slice(0, 4)
        );
      }
      s.slotStart = match.slotStart;
      s.slotEnd = match.slotEnd;
    }

    const seriesId = requestedCarePlanId || crypto.randomUUID();
    const totalSessions = sessions.length;
    const sortedDates = Array.from(new Set(sessions.map((s) => s.appointmentDate))).sort();

    // Single atomic transaction: acquire date-scoped token locks in deterministic sorted order
    // before inserting any session, so a mid-series race rolls back the entire series cleanly
    // (including enquiry tickets, outbox events, and audit rows).
    return await db.transaction(async (tx) => {
      for (const dateStr of sortedDates) {
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtext(${`${clinicId}:token:${dateStr}`}))`
        );
      }

      const created: AppointmentEntity[] = [];
      let effectiveSeriesId: string = seriesId;
      let seriesTicketId: string | null = seriesBaseInput.enquiryTicketId?.trim() || null;
      let isDuplicateSeries = false;

      for (let i = 0; i < sessions.length; i++) {
        const s = sessions[i];
        const isFirst = i === 0;
        const res = await this.createAppointment(
          clinicId,
          {
            ...seriesBaseInput,
            doctorId: s.doctorId || seriesBaseInput.doctorId,
            appointmentTypeId:
              s.appointmentTypeId !== undefined
                ? s.appointmentTypeId
                : seriesBaseInput.appointmentTypeId,
            durationMinutes:
              s.durationMinutes !== undefined
                ? s.durationMinutes
                : seriesBaseInput.durationMinutes,
            durationOverrideReason:
              s.durationOverrideReason !== undefined
                ? s.durationOverrideReason
                : seriesBaseInput.durationOverrideReason,
            department: s.department?.trim() || seriesBaseInput.department,
            appointmentDate: s.appointmentDate,
            timeSlot: s.timeSlot,
            slotStart: s.slotStart,
            slotEnd: s.slotEnd,
            seriesId,
            sessionNumber: i + 1,
            totalSessions,
            sessionNotes: s.sessionNotes?.trim() || seriesBaseInput.sessionNotes?.trim() || null,
            idempotencyKey: seriesBaseInput.idempotencyKey
              ? `${seriesBaseInput.idempotencyKey}-s${i + 1}`
              : `${seriesId}-s${i + 1}`,
            enquiryTicketId: isFirst ? seriesTicketId : null,
            suppressEnquiryTicket: !isFirst,
            suppressNotifications: !isFirst,
          },
          actor,
          tx
        );

        if (isFirst) {
          isDuplicateSeries = Boolean(res.isDuplicate);
          if (res.isDuplicate && res.appointment.seriesId) {
            effectiveSeriesId = res.appointment.seriesId;
          }
          seriesTicketId = res.appointment.enquiryTicketId ?? seriesTicketId;
        }
        created.push(res.appointment);
      }

      // Link sessions 2..N to the single series enquiry ticket inside the same transaction.
      // (The ticket is uncommitted until this transaction commits, so it cannot be passed into
      // createAppointment's separate-connection validation query for later sessions.)
      if (seriesTicketId) {
        await tx
          .update(appointments)
          .set({ enquiryTicketId: seriesTicketId })
          .where(
            and(
              eq(appointments.organizationId, clinicId),
              eq(appointments.seriesId, effectiveSeriesId),
              isNull(appointments.enquiryTicketId)
            )
          );
        for (const apt of created) {
          if (!apt.enquiryTicketId) apt.enquiryTicketId = seriesTicketId;
        }
      }

      // First-class Care Plan row (id = seriesId) created/activated in the same transaction
      const now = seriesBaseInput.now ?? new Date();
      const sessionDates = sessions.map((s) => s.appointmentDate).sort();
      const startDate = sessionDates[0];
      const endDate = sessionDates[sessionDates.length - 1];
      const firstDoctorId = sessions[0].doctorId || seriesBaseInput.doctorId;
      const firstTypeId =
        sessions[0].appointmentTypeId !== undefined
          ? sessions[0].appointmentTypeId
          : seriesBaseInput.appointmentTypeId;

      if (existingCarePlan && !isDuplicateSeries) {
        await tx
          .update(carePlans)
          .set({
            status: "ACTIVE",
            totalSessions,
            completedSessions: 0,
            cancelledSessions: 0,
            startDate,
            endDate,
            branchId: seriesBaseInput.branchId || existingCarePlan.branchId,
            doctorId: firstDoctorId,
            appointmentTypeId: firstTypeId ?? existingCarePlan.appointmentTypeId,
            department: seriesBaseInput.department || existingCarePlan.department,
            enquiryTicketId: seriesTicketId ?? existingCarePlan.enquiryTicketId,
            updatedAt: now,
          })
          .where(
            and(eq(carePlans.organizationId, clinicId), eq(carePlans.id, effectiveSeriesId))
          );
      } else {
        let typeName: string | null = null;
        if (firstTypeId) {
          const [typeRow] = await tx
            .select({ name: appointmentTypes.name })
            .from(appointmentTypes)
            .where(
              and(
                eq(appointmentTypes.organizationId, clinicId),
                eq(appointmentTypes.id, firstTypeId)
              )
            )
            .limit(1);
          typeName = typeRow?.name ?? null;
        }
        await tx
          .insert(carePlans)
          .values({
            id: effectiveSeriesId,
            organizationId: clinicId,
            branchId: seriesBaseInput.branchId || null,
            patientId: seriesBaseInput.patientId,
            doctorId: firstDoctorId,
            appointmentTypeId: firstTypeId || null,
            department: seriesBaseInput.department,
            planName: typeName
              ? `${typeName} Care Plan`
              : `${seriesBaseInput.department} Care Plan`,
            status: "ACTIVE",
            totalSessions,
            completedSessions: 0,
            cancelledSessions: 0,
            startDate,
            endDate,
            source: "DIRECT",
            enquiryTicketId: seriesTicketId,
            createdByUserId: actor?.userId ?? null,
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoNothing();
      }

      return { seriesId: effectiveSeriesId, appointments: created, isDuplicate: isDuplicateSeries };
    });
  }

  private static buildSeriesSummary(rows: AppointmentWithDetails[]): AppointmentSeriesSummary | null {
    if (rows.length === 0) return null;
    const sorted = [...rows].sort((a, b) => {
      const an = a.sessionNumber ?? 0;
      const bn = b.sessionNumber ?? 0;
      if (an !== bn) return an - bn;
      return a.appointmentDate.localeCompare(b.appointmentDate);
    });
    const first = sorted[0];
    const totalSessions = Math.max(
      sorted.length,
      ...sorted.map((r) => r.totalSessions ?? 0),
      ...sorted.map((r) => r.sessionNumber ?? 0)
    );
    const completedSessions = sorted.filter((r) => r.status === "completed").length;
    const cancelledSessions = sorted.filter((r) => r.status === "cancelled").length;
    const upcomingRows = sorted.filter((r) =>
      ["pending_approval", "scheduled", "arrived", "in_consultation"].includes(r.status)
    );
    const status: AppointmentSeriesSummary["status"] =
      upcomingRows.length > 0 ? "ACTIVE" : completedSessions > 0 ? "COMPLETED" : "CANCELLED";
    return {
      seriesId: first.seriesId ?? "",
      patientId: first.patientId,
      patientName: first.patientName ?? null,
      patientPhone: first.patientPhone ?? null,
      patientUhid: first.patientUhid ?? null,
      doctorId: first.doctorId,
      doctorName: first.doctorName ?? null,
      branchId: first.branchId ?? null,
      branchName: first.branchName ?? null,
      department: first.department,
      appointmentTypeId: first.appointmentTypeId ?? null,
      appointmentTypeName: first.appointmentTypeName ?? null,
      totalSessions,
      completedSessions,
      cancelledSessions,
      upcomingSessions: upcomingRows.length,
      firstSessionDate: sorted[0].appointmentDate,
      lastSessionDate: sorted[sorted.length - 1].appointmentDate,
      nextSessionDate: upcomingRows.length > 0 ? upcomingRows[0].appointmentDate : null,
      status,
      createdAt:
        first.createdAt instanceof Date ? first.createdAt.toISOString() : String(first.createdAt),
    };
  }

  /**
   * Recomputes and persists care plan progress counters from the live session rows.
   * Called inside the same transaction whenever a series session is created, updated,
   * cancelled or extended so the care_plans row stays in sync.
   */
  private static async syncCarePlanProgress(
    tx: DbTransaction,
    clinicId: string,
    seriesId: string,
    now: Date
  ): Promise<void> {
    const rows = await tx
      .select({
        status: appointments.status,
        appointmentDate: appointments.appointmentDate,
        sessionNumber: appointments.sessionNumber,
        totalSessions: appointments.totalSessions,
      })
      .from(appointments)
      .where(and(eq(appointments.organizationId, clinicId), eq(appointments.seriesId, seriesId)));
    if (rows.length === 0) return;

    const completedSessions = rows.filter((r) => r.status === "completed").length;
    const cancelledSessions = rows.filter((r) => r.status === "cancelled").length;
    const upcomingSessions = rows.filter((r) =>
      ["pending_approval", "scheduled", "arrived", "in_consultation"].includes(r.status)
    ).length;
    const totalSessions = Math.max(
      rows.length,
      ...rows.map((r) => r.totalSessions ?? 0),
      ...rows.map((r) => r.sessionNumber ?? 0)
    );
    const dates = rows.map((r) => r.appointmentDate).sort();
    const status =
      upcomingSessions > 0 ? "ACTIVE" : completedSessions > 0 ? "COMPLETED" : "CANCELLED";

    await tx
      .update(carePlans)
      .set({
        status,
        totalSessions,
        completedSessions,
        cancelledSessions,
        startDate: dates[0],
        endDate: dates[dates.length - 1],
        updatedAt: now,
      })
      .where(and(eq(carePlans.organizationId, clinicId), eq(carePlans.id, seriesId)));
  }

  /**
   * Lists recurring therapy / care plan series summaries for the active clinic organization.
   * Every query is tenant-scoped and optionally branch-scoped.
   */
  static async listSeries(
    clinicId: string,
    options: {
      patientId?: string;
      doctorId?: string;
      branchId?: string;
      allowedBranchIds?: string[];
      status?: "ACTIVE" | "COMPLETED" | "CANCELLED";
      limit?: number;
    } = {}
  ): Promise<AppointmentSeriesSummary[]> {
    const conditions = [
      eq(appointments.organizationId, clinicId),
      isNotNull(appointments.seriesId),
    ];
    if (options.patientId) conditions.push(eq(appointments.patientId, options.patientId));
    if (options.doctorId && options.doctorId !== "all") {
      conditions.push(eq(appointments.doctorId, options.doctorId));
    }
    if (options.allowedBranchIds) {
      if (options.allowedBranchIds.length === 0) return [];
      if (options.branchId && options.branchId !== "all") {
        if (!options.allowedBranchIds.includes(options.branchId)) return [];
        conditions.push(eq(appointments.branchId, options.branchId));
      } else {
        conditions.push(inArray(appointments.branchId, options.allowedBranchIds));
      }
    } else if (options.branchId && options.branchId !== "all") {
      conditions.push(eq(appointments.branchId, options.branchId));
    }

    const rows = await db
      .select({
        appointment: appointments,
        patientName: patients.fullName,
        patientPhone: patients.phone,
        patientUhid: patients.uhid,
        doctorName: doctors.fullName,
        branchName: branches.name,
        appointmentTypeName: appointmentTypes.name,
      })
      .from(appointments)
      .leftJoin(patients, eq(appointments.patientId, patients.id))
      .leftJoin(doctors, eq(appointments.doctorId, doctors.id))
      .leftJoin(branches, eq(appointments.branchId, branches.id))
      .leftJoin(appointmentTypes, eq(appointments.appointmentTypeId, appointmentTypes.id))
      .where(and(...conditions))
      .orderBy(asc(appointments.appointmentDate), asc(appointments.sessionNumber))
      .limit(5000);

    const grouped = new Map<string, AppointmentWithDetails[]>();
    for (const row of rows) {
      const sid = row.appointment.seriesId;
      if (!sid) continue;
      const mapped: AppointmentWithDetails = {
        ...row.appointment,
        patientName: row.patientName,
        patientPhone: row.patientPhone,
        patientUhid: row.patientUhid,
        doctorName: row.doctorName,
        branchName: row.branchName,
        appointmentTypeName: row.appointmentTypeName,
      };
      const list = grouped.get(sid);
      if (list) list.push(mapped);
      else grouped.set(sid, [mapped]);
    }

    const summaries: AppointmentSeriesSummary[] = [];
    for (const seriesRows of grouped.values()) {
      const summary = this.buildSeriesSummary(seriesRows);
      if (!summary) continue;
      if (options.status && summary.status !== options.status) continue;
      summaries.push(summary);
    }

    const statusOrder: Record<AppointmentSeriesSummary["status"], number> = {
      ACTIVE: 0,
      COMPLETED: 1,
      CANCELLED: 2,
    };
    summaries.sort((a, b) => {
      if (a.status !== b.status) return statusOrder[a.status] - statusOrder[b.status];
      const aDate = a.nextSessionDate || a.lastSessionDate;
      const bDate = b.nextSessionDate || b.lastSessionDate;
      return bDate.localeCompare(aDate);
    });

    const limit = Math.max(1, Math.min(200, options.limit || 100));
    return summaries.slice(0, limit);
  }

  /**
   * Loads a single recurring series with its summary and all session rows (tenant + branch scoped).
   */
  static async getSeriesById(
    clinicId: string,
    seriesId: string,
    options: { allowedBranchIds?: string[] } = {}
  ): Promise<{
    seriesId: string;
    summary: AppointmentSeriesSummary;
    appointments: AppointmentWithDetails[];
  } | null> {
    const rows = await this.listAppointments(clinicId, {
      seriesId,
      allowedBranchIds: options.allowedBranchIds,
      limit: 500,
    });
    if (rows.length === 0) return null;
    const summary = this.buildSeriesSummary(rows);
    if (!summary) return null;
    const sorted = [...rows].sort((a, b) => {
      const an = a.sessionNumber ?? 0;
      const bn = b.sessionNumber ?? 0;
      if (an !== bn) return an - bn;
      return a.appointmentDate.localeCompare(b.appointmentDate);
    });
    return { seriesId, summary, appointments: sorted };
  }

  /**
   * Cancels all cancellable sessions in a recurring series (optionally from a given date).
   * Completed / no-show / already-cancelled sessions are preserved and session numbers stay stable
   * (gaps are allowed). Frees each slot for waitlist auto-cascade and emits one series cancellation event.
   */
  static async cancelSeries(
    clinicId: string,
    seriesId: string,
    input: { reason?: string | null; fromDate?: string | null; now?: Date } = {},
    actor?: AppointmentActorContext
  ): Promise<{
    seriesId: string;
    cancelledAppointments: AppointmentEntity[];
    skippedCount: number;
  } | null> {
    const now = input.now ?? new Date();
    const reason = input.reason?.trim() || "Therapy plan series cancelled";

    return await db.transaction(async (tx) => {
      const existingRows = await tx
        .select()
        .from(appointments)
        .where(and(eq(appointments.organizationId, clinicId), eq(appointments.seriesId, seriesId)))
        .orderBy(asc(appointments.sessionNumber));

      if (existingRows.length === 0) return null;

      const cancellable = existingRows.filter((row) => {
        if (row.status === "completed" || row.status === "cancelled" || row.status === "no_show") {
          return false;
        }
        if (input.fromDate && row.appointmentDate < input.fromDate) return false;
        return true;
      });

      if (cancellable.length === 0) {
        throw new SchedulingRuleError(
          "No upcoming sessions are available to cancel in this therapy plan.",
          409,
          "NO_CANCELLABLE_SESSIONS"
        );
      }

      const cancelled: AppointmentEntity[] = [];
      for (const row of cancellable) {
        const [updated] = await tx
          .update(appointments)
          .set({ status: "cancelled", cancellationReason: reason, updatedAt: now })
          .where(and(eq(appointments.organizationId, clinicId), eq(appointments.id, row.id)))
          .returning();
        if (updated) cancelled.push(updated);

        if (row.branchId && row.slotStart && row.slotEnd) {
          await WaitlistService.triggerCascadeForFreedSlot(tx, clinicId, {
            branchId: row.branchId,
            doctorId: row.doctorId,
            appointmentDate: row.appointmentDate,
            timeSlot: row.timeSlot,
            slotStart: row.slotStart,
            slotEnd: row.slotEnd,
            freedFromAppointmentId: row.id,
            now,
          });
        }
      }

      const [pat] = await tx
        .select({ fullName: patients.fullName, phoneE164: patients.phoneE164 })
        .from(patients)
        .where(
          and(eq(patients.organizationId, clinicId), eq(patients.id, existingRows[0].patientId))
        )
        .limit(1);

      await enqueueWebhookEvent(tx, {
        organizationId: clinicId,
        eventType: "appointment.series_cancelled",
        payload: {
          seriesId,
          patientId: existingRows[0].patientId,
          patientName: pat?.fullName ?? null,
          recipientPhone: pat?.phoneE164 ?? null,
          doctorId: existingRows[0].doctorId,
          branchId: existingRows[0].branchId,
          cancelledCount: cancelled.length,
          cancelledSessionNumbers: cancelled.map((c) => c.sessionNumber),
          reason,
          channels: ["WHATSAPP"],
        },
      });

      if (actor) {
        await tx.insert(auditLogs).values({
          organizationId: clinicId,
          branchId: existingRows[0].branchId || null,
          actorUserId: actor.userId,
          userEmail: actor.userEmail || "staff@clinic.local",
          userRole: actor.role,
          action: "SERIES_CANCELLED",
          module: "appointments",
          entityType: "appointment_series",
          entityId: seriesId,
          oldData: { cancelledSessionNumbers: cancellable.map((r) => r.sessionNumber) },
          newData: { reason, cancelledCount: cancelled.length, fromDate: input.fromDate ?? null },
        });
      }

      await this.syncCarePlanProgress(tx, clinicId, seriesId, now);

      return {
        seriesId,
        cancelledAppointments: cancelled,
        skippedCount: existingRows.length - cancellable.length,
      };
    });
  }

  /**
   * Reschedules one or more sessions of a recurring series. Every target slot is pre-validated
   * against live schedules/blocks before any write; each session is then updated atomically via
   * updateAppointment (token reassignment, continuity approval, audit, outbox, waitlist cascade).
   */
  static async rescheduleSeries(
    clinicId: string,
    seriesId: string,
    input: {
      sessions: Array<{
        appointmentId: string;
        appointmentDate: string;
        timeSlot: string;
        slotStart?: Date | string | null;
        slotEnd?: Date | string | null;
      }>;
      reason?: string | null;
      practitionerApproved?: boolean;
      requestApprovalIfNeeded?: boolean;
      now?: Date;
    },
    actor?: AppointmentActorContext
  ): Promise<{ seriesId: string; rescheduled: AppointmentEntity[] } | null> {
    if (!input.sessions || input.sessions.length === 0) {
      throw new AppointmentReferenceError(
        "At least one session must be provided to reschedule a therapy plan.",
        "INVALID_SERIES_RESCHEDULE"
      );
    }

    const existing = await this.listAppointments(clinicId, { seriesId, limit: 500 });
    if (existing.length === 0) return null;
    const byId = new Map(existing.map((a) => [a.id, a]));
    const now = input.now ?? new Date();

    for (const s of input.sessions) {
      const apt = byId.get(s.appointmentId);
      if (!apt) {
        throw new AppointmentReferenceError(
          `Session ${s.appointmentId} does not belong to this therapy plan.`,
          "SESSION_NOT_IN_SERIES"
        );
      }
      if (apt.status === "completed" || apt.status === "cancelled" || apt.status === "no_show") {
        throw new SchedulingRuleError(
          `Session #${apt.sessionNumber ?? "?"} is ${apt.status} and cannot be rescheduled.`,
          409,
          "INVALID_APPOINTMENT_STATUS"
        );
      }
    }

    // Pre-validate every target slot before mutating any session
    for (const s of input.sessions) {
      const apt = byId.get(s.appointmentId)!;
      const ctx = await this.getAvailableSlotsWithContext({
        organizationId: clinicId,
        doctorId: apt.doctorId,
        date: s.appointmentDate,
        branchId: apt.branchId,
        appointmentTypeId: apt.appointmentTypeId,
        durationOverrideMinutes: apt.durationMinutes ?? undefined,
        maxSlots: 200,
        filterPastSlots: false,
        enforceAdvanceNotice: false,
        now,
      });
      const match = ctx.slots.find((slot) => slot.timeSlot === s.timeSlot);
      if (!match) {
        throw new SlotConflictError(
          `Session #${apt.sessionNumber ?? "?"} (${s.appointmentDate} at ${s.timeSlot}) is unavailable${
            ctx.unavailableReason ? `: ${ctx.unavailableReason}` : "."
          }`,
          ctx.slots.slice(0, 4)
        );
      }
      s.slotStart = match.slotStart;
      s.slotEnd = match.slotEnd;
    }

    const rescheduled: AppointmentEntity[] = [];
    for (const s of input.sessions) {
      const updated = await this.updateAppointment(
        clinicId,
        s.appointmentId,
        {
          appointmentDate: s.appointmentDate,
          timeSlot: s.timeSlot,
          slotStart: s.slotStart,
          slotEnd: s.slotEnd,
          cancellationReason: input.reason ?? undefined,
          practitionerApproved: input.practitionerApproved,
          requestApprovalIfNeeded: input.requestApprovalIfNeeded,
          now,
        },
        actor
      );
      if (updated) rescheduled.push(updated);
    }

    return { seriesId, rescheduled };
  }

  /**
   * Appends new sessions to an existing recurring series. Session numbering continues from the
   * highest existing sessionNumber (gaps from cancellations are preserved) and totalSessions is
   * updated on every session row so `Session n/N` stays accurate. Only the first newly added
   * session enqueues a confirmation notification; all new sessions link to the series enquiry ticket.
   */
  static async extendSeries(
    clinicId: string,
    seriesId: string,
    input: { sessions: RecurringSessionInput[]; now?: Date },
    actor?: AppointmentActorContext
  ): Promise<{ seriesId: string; added: AppointmentEntity[]; totalSessions: number } | null> {
    if (!input.sessions || input.sessions.length === 0) {
      throw new AppointmentReferenceError(
        "At least one new session is required to extend a therapy plan.",
        "INVALID_SERIES_EXTEND"
      );
    }
    if (input.sessions.length > 30) {
      throw new AppointmentReferenceError(
        "A therapy plan can be extended by at most 30 sessions at a time.",
        "INVALID_SERIES_COUNT"
      );
    }

    const existing = await this.listAppointments(clinicId, { seriesId, limit: 500 });
    if (existing.length === 0) return null;
    const sortedExisting = [...existing].sort(
      (a, b) => (a.sessionNumber ?? 0) - (b.sessionNumber ?? 0)
    );
    const anchor = sortedExisting[0];
    const maxSessionNumber = Math.max(0, ...sortedExisting.map((a) => a.sessionNumber ?? 0));
    const existingTotal = Math.max(
      maxSessionNumber,
      ...sortedExisting.map((a) => a.totalSessions ?? 0),
      sortedExisting.length
    );
    const newTotal = existingTotal + input.sessions.length;
    const seriesTicketId = sortedExisting.find((a) => a.enquiryTicketId)?.enquiryTicketId ?? null;
    const now = input.now ?? new Date();

    const seenKeys = new Set<string>();
    for (const s of input.sessions) {
      const k = `${s.appointmentDate}|${s.timeSlot}|${s.doctorId || anchor.doctorId}`;
      if (seenKeys.has(k)) {
        throw new AppointmentReferenceError(
          `Duplicate session date & time in extension (${s.appointmentDate} at ${s.timeSlot}).`,
          "DUPLICATE_SESSION_DATE"
        );
      }
      seenKeys.add(k);
    }

    for (const s of input.sessions) {
      const sessionDoctorId = s.doctorId || anchor.doctorId;
      const sessionTypeId =
        s.appointmentTypeId !== undefined ? s.appointmentTypeId : anchor.appointmentTypeId;
      const sessionDuration =
        s.durationMinutes !== undefined ? s.durationMinutes : anchor.durationMinutes;
      const ctx = await this.getAvailableSlotsWithContext({
        organizationId: clinicId,
        doctorId: sessionDoctorId,
        date: s.appointmentDate,
        branchId: anchor.branchId,
        appointmentTypeId: sessionTypeId,
        durationOverrideMinutes: sessionDuration ?? undefined,
        maxSlots: 200,
        filterPastSlots: true,
        now,
      });
      const match = ctx.slots.find((slot) => slot.timeSlot === s.timeSlot);
      if (!match) {
        throw new SlotConflictError(
          `New session (${s.appointmentDate} at ${s.timeSlot}) is unavailable${
            ctx.unavailableReason ? `: ${ctx.unavailableReason}` : "."
          }`,
          ctx.slots.slice(0, 4)
        );
      }
      s.slotStart = match.slotStart;
      s.slotEnd = match.slotEnd;
    }

    const sortedDates = Array.from(new Set(input.sessions.map((s) => s.appointmentDate))).sort();

    return await db.transaction(async (tx) => {
      for (const dateStr of sortedDates) {
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtext(${`${clinicId}:token:${dateStr}`}))`
        );
      }

      const added: AppointmentEntity[] = [];
      let nextSessionNumber = maxSessionNumber + 1;
      for (let i = 0; i < input.sessions.length; i++) {
        const s = input.sessions[i];
        const sessionNumber = nextSessionNumber++;
        const res = await this.createAppointment(
          clinicId,
          {
            patientId: anchor.patientId,
            doctorId: s.doctorId || anchor.doctorId,
            branchId: anchor.branchId,
            appointmentTypeId:
              s.appointmentTypeId !== undefined ? s.appointmentTypeId : anchor.appointmentTypeId,
            durationMinutes:
              s.durationMinutes !== undefined ? s.durationMinutes : anchor.durationMinutes,
            durationOverrideReason:
              s.durationOverrideReason !== undefined
                ? s.durationOverrideReason
                : anchor.durationOverrideReason,
            hasReferral: anchor.hasReferral,
            referralSource: anchor.referralSource,
            referringDoctorName: anchor.referringDoctorName,
            referringClinicName: anchor.referringClinicName,
            referralNotes: anchor.referralNotes,
            communicationConsent: anchor.communicationConsent,
            isWalkIn: anchor.bookingChannel === "WALK_IN",
            department: s.department?.trim() || anchor.department,
            appointmentDate: s.appointmentDate,
            timeSlot: s.timeSlot,
            slotStart: s.slotStart,
            slotEnd: s.slotEnd,
            source: anchor.source,
            visitType: anchor.visitType || "ON_CENTRE",
            bookingChannel: anchor.bookingChannel,
            enquiryTicketId: seriesTicketId,
            priority: anchor.priority,
            chiefComplaints: anchor.chiefComplaints,
            consultationFee: anchor.consultationFee,
            seriesId,
            sessionNumber,
            totalSessions: newTotal,
            sessionNotes: s.sessionNotes?.trim() || null,
            idempotencyKey: `${seriesId}-s${sessionNumber}`,
            suppressEnquiryTicket: true,
            suppressNotifications: i > 0,
            now,
          },
          actor,
          tx
        );
        added.push(res.appointment);
      }

      await tx
        .update(appointments)
        .set({ totalSessions: newTotal, updatedAt: now })
        .where(and(eq(appointments.organizationId, clinicId), eq(appointments.seriesId, seriesId)));

      if (actor) {
        await tx.insert(auditLogs).values({
          organizationId: clinicId,
          branchId: anchor.branchId || null,
          actorUserId: actor.userId,
          userEmail: actor.userEmail || "staff@clinic.local",
          userRole: actor.role,
          action: "SERIES_EXTENDED",
          module: "appointments",
          entityType: "appointment_series",
          entityId: seriesId,
          oldData: { totalSessions: existingTotal, maxSessionNumber },
          newData: {
            totalSessions: newTotal,
            addedSessionNumbers: added.map((a) => a.sessionNumber),
          },
        });
      }

      await this.syncCarePlanProgress(tx, clinicId, seriesId, now);

      return { seriesId, added, totalSessions: newTotal };
    });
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
          confirmedAt: isApprove ? now : existing.confirmedAt,
          confirmationSentAt: isApprove ? now : existing.confirmationSentAt,
          confirmationChannelsJson: isApprove
            ? ["WHATSAPP", "SMS", "EMAIL"]
            : existing.confirmationChannelsJson,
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
          doctorName: existing.doctorName ?? null,
          patientId: updated.patientId,
          patientName: existing.patientName ?? null,
          recipientPhone: existing.patientPhoneE164 ?? null,
          branchId: updated.branchId,
          branchCode: existing.branchCode ?? null,
          branchName: existing.branchName ?? null,
          branchAddress: existing.branchAddress ?? null,
          appointmentDate: updated.appointmentDate,
          timeSlot: updated.timeSlot,
          tokenNumber: updated.tokenNumber,
          department: updated.department,
          approvalStatus: updated.approvalStatus,
          channels: isApprove ? ["WHATSAPP", "SMS", "EMAIL"] : ["WHATSAPP"],
          smsFallbackOnWhatsAppFailure: isApprove,
          notes: input.notes?.trim() || null,
          reason: input.reason?.trim() || null,
        },
      });

      if (isApprove) {
        const [docContact] = await tx
          .select({
            fullName: doctors.fullName,
            whatsappPhone: doctors.whatsappPhone,
            phoneE164: doctors.phoneE164,
          })
          .from(doctors)
          .where(
            and(
              eq(doctors.organizationId, clinicId),
              eq(doctors.id, updated.doctorId)
            )
          )
          .limit(1);

        const doctorNotifyPhone = docContact?.whatsappPhone || docContact?.phoneE164 || null;
        if (doctorNotifyPhone) {
          await enqueueWebhookEvent(tx, {
            organizationId: clinicId,
            eventType: "appointment.doctor_notified",
            payload: {
              appointmentId: updated.id,
              recipientRole: "DOCTOR",
              recipientName: docContact?.fullName || existing.doctorName || null,
              recipientPhone: doctorNotifyPhone,
              doctorId: updated.doctorId,
              doctorName: docContact?.fullName || existing.doctorName || null,
              patientId: updated.patientId,
              patientName: existing.patientName ?? null,
              patientPhone: existing.patientPhoneE164 ?? null,
              branchId: updated.branchId,
              branchCode: existing.branchCode ?? null,
              branchName: existing.branchName ?? null,
              branchAddress: existing.branchAddress ?? null,
              appointmentDate: updated.appointmentDate,
              timeSlot: updated.timeSlot,
              tokenNumber: updated.tokenNumber,
              department: updated.department,
              chiefComplaints: updated.chiefComplaints ?? null,
              approvalStatus: updated.approvalStatus,
              notes: input.notes?.trim() || null,
              channels: ["WHATSAPP"],
            },
          });
        }
      }

      if (!isApprove && existing.branchId && existing.slotStart && existing.slotEnd) {
        await WaitlistService.triggerCascadeForFreedSlot(tx, clinicId, {
          branchId: existing.branchId,
          doctorId: existing.doctorId,
          appointmentDate: existing.appointmentDate,
          timeSlot: existing.timeSlot,
          slotStart: existing.slotStart,
          slotEnd: existing.slotEnd,
          freedFromAppointmentId: existing.id,
          now,
        });
      }

      return updated;
    });
  }

  /**
   * Helper: records a reschedule in appointment_reschedules and updates patient 90-day
   * Frequent Reschedule tag (>= 3 reschedules in rolling 90 days per SOP Page 7).
   */
  private static async recordRescheduleAndUpdatePatientFlag(
    tx: typeof db | any,
    clinicId: string,
    params: {
      appointmentId: string;
      patientId: string;
      oldDate: string;
      oldTimeSlot: string;
      newDate: string;
      newTimeSlot: string;
      isLateReschedule: boolean;
      requiresPractitionerApproval: boolean;
      approvedByUserId?: string | null;
      initiatedByUserId?: string | null;
      reason?: string | null;
      now: Date;
    }
  ): Promise<{ rescheduleCount90d: number; isFrequentRescheduler: boolean }> {
    await tx.insert(appointmentReschedules).values({
      organizationId: clinicId,
      appointmentId: params.appointmentId,
      patientId: params.patientId,
      oldDate: params.oldDate,
      oldTimeSlot: params.oldTimeSlot,
      newDate: params.newDate,
      newTimeSlot: params.newTimeSlot,
      isLateReschedule: params.isLateReschedule,
      requiresPractitionerApproval: params.requiresPractitionerApproval,
      approvedByUserId: params.approvedByUserId ?? null,
      initiatedByUserId: params.initiatedByUserId ?? null,
      reason: params.reason ?? null,
    });

    const ninetyDaysAgo = new Date(params.now.getTime() - 90 * 24 * 60 * 60 * 1000);
    const rows = await tx
      .select({ id: appointmentReschedules.id })
      .from(appointmentReschedules)
      .where(
        and(
          eq(appointmentReschedules.organizationId, clinicId),
          eq(appointmentReschedules.patientId, params.patientId),
          gte(appointmentReschedules.createdAt, ninetyDaysAgo)
        )
      );

    const count90d = rows.length;
    const isFrequent = count90d >= 3;

    const [pat] = await tx
      .select({
        isFrequentRescheduler: patients.isFrequentRescheduler,
        frequentRescheduleFlaggedAt: patients.frequentRescheduleFlaggedAt,
      })
      .from(patients)
      .where(and(eq(patients.organizationId, clinicId), eq(patients.id, params.patientId)))
      .limit(1);

    await tx
      .update(patients)
      .set({
        rescheduleCount90d: count90d,
        isFrequentRescheduler: isFrequent,
        frequentRescheduleFlaggedAt:
          isFrequent && !pat?.frequentRescheduleFlaggedAt
            ? params.now
            : pat?.frequentRescheduleFlaggedAt ?? null,
        updatedAt: params.now,
      })
      .where(and(eq(patients.organizationId, clinicId), eq(patients.id, params.patientId)));

    return { rescheduleCount90d: count90d, isFrequentRescheduler: isFrequent };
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
      isPatientInitiated?: boolean;
      enforceTwoHourCutoff?: boolean;
      requestApprovalIfNeeded?: boolean;
      practitionerApproved?: boolean;
      reason?: string | null;
      now?: Date;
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
        isPatientInitiated: input.isPatientInitiated,
        enforceTwoHourCutoff: input.enforceTwoHourCutoff,
        requestApprovalIfNeeded: input.requestApprovalIfNeeded,
        practitionerApproved: input.practitionerApproved,
        cancellationReason: input.reason ?? undefined,
        now: input.now,
      },
      actor
    );
  }

  /**
   * Practitioner / Owner review for a pending Therapy or Rehabilitation reschedule request.
   */
  static async reviewRescheduleApproval(
    clinicId: string,
    appointmentId: string,
    input: {
      action: "APPROVE" | "REJECT";
      notes?: string | null;
      actor: AppointmentActorContext;
      now?: Date;
    }
  ): Promise<AppointmentEntity | null> {
    const canApprove =
      clinicRoles[input.actor.role]?.authorize({ appointment: ["approve"] }).success === true;
    if (!canApprove) {
      throw new SchedulingRuleError(
        "Insufficient permissions: only the treating practitioner or owner may approve Therapy/Rehab rescheduling.",
        403,
        "PRACTITIONER_RESCHEDULE_APPROVAL_REQUIRED"
      );
    }

    const existing = await this.getAppointmentById(clinicId, appointmentId);
    if (!existing) return null;

    if (
      existing.status === "cancelled" ||
      existing.status === "completed" ||
      existing.status === "no_show"
    ) {
      throw new SchedulingRuleError(
        `Cannot review reschedule for an appointment in '${existing.status}' status.`,
        409,
        "INVALID_APPOINTMENT_STATUS"
      );
    }

    if (
      existing.rescheduleApprovalStatus !== "PENDING" ||
      !existing.pendingRescheduleJson
    ) {
      throw new SchedulingRuleError(
        "No pending reschedule request exists for this appointment.",
        409,
        "NO_PENDING_RESCHEDULE"
      );
    }

    if (input.actor.role === "doctor") {
      const [actorDoc] = await db
        .select({ id: doctors.id })
        .from(doctors)
        .where(and(eq(doctors.organizationId, clinicId), eq(doctors.userId, input.actor.userId)))
        .limit(1);
      if (!actorDoc || actorDoc.id !== existing.doctorId) {
        throw new SchedulingRuleError(
          "Only the treating practitioner may approve or reject this therapy/rehab reschedule.",
          403,
          "PRACTITIONER_RESCHEDULE_APPROVAL_REQUIRED"
        );
      }
    }

    const now = input.now ?? new Date();
    const pending = existing.pendingRescheduleJson;

    if (input.action === "REJECT") {
      return await db.transaction(async (tx) => {
        const [updated] = await tx
          .update(appointments)
          .set({
            rescheduleApprovalStatus: "REJECTED",
            pendingRescheduleJson: null,
            rescheduleApprovedByUserId: input.actor.userId,
            rescheduleApprovedAt: now,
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
          action: "THERAPY_RESCHEDULE_REJECTED",
          module: "appointments",
          entityType: "appointment",
          entityId: appointmentId,
          newData: { pending, notes: input.notes?.trim() || null },
        });

        await enqueueWebhookEvent(tx, {
          organizationId: clinicId,
          eventType: "appointment.reschedule_rejected",
          payload: {
            appointmentId: updated.id,
            patientId: updated.patientId,
            patientName: existing.patientName ?? null,
            recipientPhone: existing.patientPhoneE164 ?? null,
            doctorId: updated.doctorId,
            branchId: updated.branchId,
            notes: input.notes?.trim() || null,
          },
        });

        return updated;
      });
    }

    // APPROVE: delegate to updateAppointment with practitionerApproved: true
    return await this.updateAppointment(
      clinicId,
      appointmentId,
      {
        appointmentDate: pending.appointmentDate,
        timeSlot: pending.timeSlot,
        slotStart: pending.slotStart,
        slotEnd: pending.slotEnd,
        practitionerApproved: true,
        cancellationReason: pending.reason ?? input.notes ?? undefined,
        now,
      },
      input.actor
    );
  }

  /**
   * Step 9: Submit digital pre-visit patient history form.
   */
  static async submitPreVisitForm(
    clinicId: string,
    appointmentId: string,
    input: {
      token?: string | null;
      data: Record<string, unknown>;
      actor?: AppointmentActorContext;
      now?: Date;
    }
  ): Promise<AppointmentEntity | null> {
    const now = input.now ?? new Date();
    const existing = await this.getAppointmentById(clinicId, appointmentId);
    if (!existing) return null;

    if (input.token && existing.preVisitFormToken && input.token !== existing.preVisitFormToken) {
      throw new SchedulingRuleError("Invalid pre-visit form token.", 403, "INVALID_FORM_TOKEN");
    }

    return await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(appointments)
        .set({
          preVisitFormStatus: "SUBMITTED",
          preVisitFormSubmittedAt: now,
          preVisitFormDataJson: input.data,
          updatedAt: now,
        })
        .where(and(eq(appointments.organizationId, clinicId), eq(appointments.id, appointmentId)))
        .returning();

      if (input.actor) {
        await tx.insert(auditLogs).values({
          organizationId: clinicId,
          branchId: existing.branchId || null,
          actorUserId: input.actor.userId,
          userEmail: input.actor.userEmail || "staff@clinic.local",
          userRole: input.actor.role,
          action: "PRE_VISIT_FORM_SUBMITTED",
          module: "appointments",
          entityType: "appointment",
          entityId: appointmentId,
          newData: { preVisitFormStatus: "SUBMITTED" },
        });
      }

      return updated || null;
    });
  }

  /**
   * Step 12: Reception check-in with <5 minute SLA tracking & practitioner CRM alert.
   */
  static async checkInAppointment(
    clinicId: string,
    appointmentId: string,
    input: {
      arrivalRecordedAt?: Date | string | null;
      now?: Date;
    } = {},
    actor?: AppointmentActorContext
  ): Promise<{
    appointment: AppointmentEntity;
    checkInWaitMinutes: number;
    slaBreached: boolean;
    frequentRescheduleAlert: boolean;
  } | null> {
    const now = input.now ?? new Date();
    const arrivalAt = input.arrivalRecordedAt
      ? input.arrivalRecordedAt instanceof Date
        ? input.arrivalRecordedAt
        : new Date(input.arrivalRecordedAt)
      : now;

    const existing = await this.getAppointmentById(clinicId, appointmentId);
    if (!existing) return null;

    if (existing.status === "pending_approval") {
      throw new SchedulingRuleError(
        "This appointment requires explicit practitioner approval before check-in.",
        409,
        "APPROVAL_REQUIRED"
      );
    }

    const waitMins = Math.max(0, Math.round((now.getTime() - arrivalAt.getTime()) / 60_000));
    const slaBreached = waitMins > 5;

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(appointments)
        .set({
          status: "arrived",
          arrivalRecordedAt: arrivalAt,
          checkInCompletedAt: now,
          checkInWaitMinutes: waitMins,
          updatedAt: now,
        })
        .where(and(eq(appointments.organizationId, clinicId), eq(appointments.id, appointmentId)))
        .returning();

      await enqueueWebhookEvent(tx, {
        organizationId: clinicId,
        eventType: "appointment.patient_arrived",
        payload: {
          appointmentId: row.id,
          branchId: row.branchId,
          doctorId: row.doctorId,
          patientId: row.patientId,
          tokenNumber: row.tokenNumber,
          checkInWaitMinutes: waitMins,
          slaBreached,
        },
      });

      if (actor) {
        await tx.insert(auditLogs).values({
          organizationId: clinicId,
          branchId: existing.branchId || null,
          actorUserId: actor.userId,
          userEmail: actor.userEmail || "reception@clinic.local",
          userRole: actor.role,
          action: "PATIENT_CHECKED_IN",
          module: "appointments",
          entityType: "appointment",
          entityId: appointmentId,
          newData: {
            checkInWaitMinutes: waitMins,
            slaBreached,
            frequentRescheduleAlert: Boolean(existing.patientIsFrequentRescheduler),
          },
        });
      }

      return row;
    });

    return {
      appointment: updated,
      checkInWaitMinutes: waitMins,
      slaBreached,
      frequentRescheduleAlert: Boolean(existing.patientIsFrequentRescheduler),
    };
  }

  /**
   * Steps 13 & 14: Mandatory consultation notes closure, Thank You + Rx dispatch,
   * 24-hour feedback survey scheduling, and optional follow-up auto-pre-scheduling.
   */
  static async completeConsultation(
    clinicId: string,
    appointmentId: string,
    input: {
      consultationNotes?: string | null;
      diagnosisSummary?: string | null;
      treatmentPlan?: string | null;
      recommendedFollowUpDate?: string | null;
      recommendedFollowUpTypeCode?: string | null;
      autoScheduleFollowUp?: boolean;
      now?: Date;
    },
    actor?: AppointmentActorContext
  ): Promise<{
    appointment: AppointmentEntity;
    followUpAppointment: AppointmentEntity | null;
  } | null> {
    const now = input.now ?? new Date();
    const existing = await this.getAppointmentById(clinicId, appointmentId);
    if (!existing) return null;

    const updated = await this.updateAppointment(
      clinicId,
      appointmentId,
      {
        status: "completed",
        consultationNotes: input.consultationNotes,
        diagnosisSummary: input.diagnosisSummary,
        treatmentPlan: input.treatmentPlan,
        recommendedFollowUpDate: input.recommendedFollowUpDate,
        recommendedFollowUpTypeCode: input.recommendedFollowUpTypeCode,
        now,
      },
      actor
    );

    if (!updated) return null;

    let followUpAppointment: AppointmentEntity | null = null;
    if (input.autoScheduleFollowUp && input.recommendedFollowUpDate) {
      let followUpTypeId: string | null = existing.appointmentTypeId || null;
      let followUpDepartment = existing.department;

      // Resolve explicit or inferred follow-up appointment type (supporting both test & seeded Visual Eyez codes)
      const requestedCode = input.recommendedFollowUpTypeCode?.trim();
      const candidateCodes: string[] = [];
      if (requestedCode) {
        candidateCodes.push(requestedCode);
        if (requestedCode === "FOLLOW_UP_VT") candidateCodes.push("FOLLOWUP_VT");
        if (requestedCode === "FOLLOWUP_VT") candidateCodes.push("FOLLOW_UP_VT");
        if (requestedCode === "FOLLOW_UP_CL_MYOPIA") candidateCodes.push("FOLLOWUP_CL_MYOPIA");
        if (requestedCode === "FOLLOWUP_CL_MYOPIA") candidateCodes.push("FOLLOW_UP_CL_MYOPIA");
      } else if (
        existing.appointmentTypeCode === "MYOPIA_MGMT" ||
        existing.appointmentTypeCode === "SPECIALTY_CONTACT_LENS" ||
        existing.appointmentTypeCode === "SPECIALTY_CL"
      ) {
        candidateCodes.push("FOLLOWUP_CL_MYOPIA", "FOLLOW_UP_CL_MYOPIA");
      } else if (
        existing.appointmentTypeCategory === "THERAPY" ||
        existing.appointmentTypeCode === "VISION_THERAPY" ||
        existing.appointmentTypeCode === "AMBLYOPIA_THERAPY"
      ) {
        candidateCodes.push("FOLLOWUP_VT", "FOLLOW_UP_VT");
      }

      if (candidateCodes.length > 0) {
        const matchingFollowUpTypes = await db
          .select()
          .from(appointmentTypes)
          .where(
            and(
              eq(appointmentTypes.organizationId, clinicId),
              inArray(appointmentTypes.code, candidateCodes),
              eq(appointmentTypes.isActive, true)
            )
          );
        const ft =
          candidateCodes
            .map((code) => matchingFollowUpTypes.find((row) => row.code === code))
            .find(Boolean) ?? matchingFollowUpTypes[0];
        if (ft) {
          followUpTypeId = ft.id;
          followUpDepartment = ft.name;
        }
      }

      const openSlots = await this.getAvailableSlots({
        organizationId: clinicId,
        doctorId: existing.doctorId,
        date: input.recommendedFollowUpDate,
        branchId: existing.branchId,
        appointmentTypeId: followUpTypeId,
        maxSlots: 3,
        filterPastSlots: true,
        enforceAdvanceNotice: false,
        now,
      });

      if (openSlots.length > 0) {
        const chosen = openSlots[0];
        const createdFollowUp = await this.createAppointment(
          clinicId,
          {
            patientId: existing.patientId,
            doctorId: existing.doctorId,
            branchId: existing.branchId,
            appointmentTypeId: followUpTypeId,
            department: followUpDepartment,
            appointmentDate: input.recommendedFollowUpDate,
            timeSlot: chosen.timeSlot,
            slotStart: chosen.slotStart,
            slotEnd: chosen.slotEnd,
            source: "WEB",
            bookingChannel: existing.bookingChannel || "WEB",
            idempotencyKey: `followup:${existing.id}:${input.recommendedFollowUpDate}`,
            chiefComplaints: `Follow-up from ${existing.appointmentDate}`,
            enforceAdvanceNotice: false,
            now,
          },
          actor
        );
        followUpAppointment = createdFollowUp.appointment;

        await db
          .update(appointments)
          .set({ followUpAppointmentId: followUpAppointment.id, updatedAt: now })
          .where(and(eq(appointments.organizationId, clinicId), eq(appointments.id, updated.id)));
      }
    }

    return {
      appointment: updated,
      followUpAppointment,
    };
  }

  /**
   * Updates an existing appointment with IDOR protection, approval gating,
   * 2-hour late-reschedule cutoff, Therapy/Rehab continuity approval,
   * mandatory consultation notes guard, duration override audit trail,
   * waitlist auto-cascade on freed slots, and transactional outbox.
   */
  static async updateAppointment(
    clinicId: string,
    appointmentId: string,
    input: UpdateAppointmentInput,
    actor?: AppointmentActorContext
  ): Promise<AppointmentEntity | null> {
    const now = input.now ?? new Date();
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

    const parsedInputSlotStart =
      input.slotStart !== undefined && input.slotStart !== null
        ? input.slotStart instanceof Date
          ? input.slotStart
          : new Date(input.slotStart)
        : null;
    const slotStartActuallyChanged =
      parsedInputSlotStart !== null &&
      (!existing.slotStart || parsedInputSlotStart.getTime() !== existing.slotStart.getTime());

    const slotActuallyChanged =
      isRescheduling &&
      ((input.appointmentDate !== undefined && input.appointmentDate !== existing.appointmentDate) ||
        (input.timeSlot !== undefined && input.timeSlot !== existing.timeSlot) ||
        slotStartActuallyChanged);

    // Step 13: Mandatory CRM consultation notes before closing appointment as 'completed'
    if (input.status === "completed") {
      const hasInlineNotes = Boolean(
        input.consultationNotes?.trim() ||
          input.diagnosisSummary?.trim() ||
          input.treatmentPlan?.trim() ||
          existing.consultationNotes?.trim() ||
          existing.diagnosisSummary?.trim() ||
          existing.treatmentPlan?.trim()
      );
      if (!hasInlineNotes) {
        const [linkedConsult] = await db
          .select({ id: opdConsultations.id })
          .from(opdConsultations)
          .where(
            and(
              eq(opdConsultations.organizationId, clinicId),
              eq(opdConsultations.appointmentId, appointmentId)
            )
          )
          .limit(1);
        const [linkedRx] = await db
          .select({ id: prescriptions.id })
          .from(prescriptions)
          .where(
            and(
              eq(prescriptions.organizationId, clinicId),
              eq(prescriptions.appointmentId, appointmentId)
            )
          )
          .limit(1);
        if (!linkedConsult && !linkedRx) {
          throw new SchedulingRuleError(
            "CRM consultation notes, diagnosis, or treatment plan are mandatory before closing an appointment.",
            400,
            "CONSULTATION_NOTES_REQUIRED"
          );
        }
      }
    }

    // SOP Page 7: Rescheduling within 2 hours of slotStart is treated as a late cancellation; slot released to waitlist immediately
    if (
      slotActuallyChanged &&
      (input.isPatientInitiated || input.enforceTwoHourCutoff) &&
      existing.slotStart &&
      existing.slotStart.getTime() - now.getTime() < 2 * 60 * 60 * 1000
    ) {
      return await db.transaction(async (tx) => {
        const [lateCancelled] = await tx
          .update(appointments)
          .set({
            status: "cancelled",
            isLateCancellation: true,
            cancellationReason:
              input.cancellationReason?.trim() ||
              "Late reschedule (<2h before slot) treated as late cancellation",
            updatedAt: now,
          })
          .where(and(eq(appointments.organizationId, clinicId), eq(appointments.id, appointmentId)))
          .returning();

        await this.recordRescheduleAndUpdatePatientFlag(tx, clinicId, {
          appointmentId: existing.id,
          patientId: existing.patientId,
          oldDate: existing.appointmentDate,
          oldTimeSlot: existing.timeSlot,
          newDate: input.appointmentDate || existing.appointmentDate,
          newTimeSlot: input.timeSlot || existing.timeSlot,
          isLateReschedule: true,
          requiresPractitionerApproval: false,
          initiatedByUserId: actor?.userId || null,
          reason: lateCancelled.cancellationReason,
          now,
        });

        await enqueueWebhookEvent(tx, {
          organizationId: clinicId,
          eventType: "appointment.late_cancellation",
          payload: {
            appointmentId: lateCancelled.id,
            branchId: lateCancelled.branchId,
            branchCode: existing.branchCode ?? null,
            branchName: existing.branchName ?? null,
            doctorId: lateCancelled.doctorId,
            patientId: lateCancelled.patientId,
            patientName: existing.patientName ?? null,
            recipientPhone: existing.patientPhoneE164 ?? null,
            appointmentDate: lateCancelled.appointmentDate,
            timeSlot: lateCancelled.timeSlot,
            reason: lateCancelled.cancellationReason,
          },
        });

        if (existing.branchId && existing.slotStart && existing.slotEnd) {
          await WaitlistService.triggerCascadeForFreedSlot(tx, clinicId, {
            branchId: existing.branchId,
            doctorId: existing.doctorId,
            appointmentDate: existing.appointmentDate,
            timeSlot: existing.timeSlot,
            slotStart: existing.slotStart,
            slotEnd: existing.slotEnd,
            freedFromAppointmentId: existing.id,
            now,
          });
        }

        return lateCancelled;
      });
    }

    const updateValues: Partial<NewAppointmentEntity> = {
      updatedAt: now,
    };

    if (input.appointmentDate !== undefined) updateValues.appointmentDate = input.appointmentDate;
    if (input.timeSlot !== undefined) updateValues.timeSlot = input.timeSlot;
    if (input.status !== undefined) {
      updateValues.status = input.status;
    } else if (input.callToCabin && existing.status === "arrived") {
      updateValues.status = "in_consultation";
    }
    if (input.priority !== undefined) updateValues.priority = input.priority;
    if (input.chiefComplaints !== undefined) updateValues.chiefComplaints = input.chiefComplaints;
    if (input.consultationFee !== undefined) updateValues.consultationFee = input.consultationFee;
    if (input.isPaid !== undefined) updateValues.isPaid = input.isPaid;
    if (input.sessionNotes !== undefined) {
      updateValues.sessionNotes = input.sessionNotes?.trim() || null;
    }
    if (input.cancellationReason !== undefined && !slotActuallyChanged) {
      updateValues.cancellationReason = input.cancellationReason;
    }
    if (input.consultationNotes !== undefined) {
      updateValues.consultationNotes = input.consultationNotes?.trim() || null;
    }
    if (input.diagnosisSummary !== undefined) {
      updateValues.diagnosisSummary = input.diagnosisSummary?.trim() || null;
    }
    if (input.treatmentPlan !== undefined) {
      updateValues.treatmentPlan = input.treatmentPlan?.trim() || null;
    }
    if (input.recommendedFollowUpDate !== undefined) {
      updateValues.recommendedFollowUpDate = input.recommendedFollowUpDate || null;
    }
    if (input.recommendedFollowUpTypeCode !== undefined) {
      updateValues.recommendedFollowUpTypeCode = input.recommendedFollowUpTypeCode || null;
    }

    if (input.status === "arrived" && existing.status !== "arrived") {
      const arrivalAt = input.arrivalRecordedAt
        ? input.arrivalRecordedAt instanceof Date
          ? input.arrivalRecordedAt
          : new Date(input.arrivalRecordedAt)
        : now;
      updateValues.arrivalRecordedAt = arrivalAt;
      updateValues.checkInCompletedAt = now;
      updateValues.checkInWaitMinutes = Math.max(
        0,
        Math.round((now.getTime() - arrivalAt.getTime()) / 60_000)
      );
    }

    // The first time the patient is called in. The waiting-time report counts up to here.
    if (input.status === "in_consultation" && !existing.calledAt) {
      updateValues.calledAt = now;
    }

    if (input.status === "completed" && existing.status !== "completed") {
      updateValues.completedAt = now;
      updateValues.thankYouSentAt = now;
      updateValues.feedbackSurveyDueAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    }

    if (input.status === "no_show" && existing.status !== "no_show") {
      updateValues.noShowFlaggedAt = now;
      updateValues.noShowOutreachSentAt = now;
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

    // SOP Page 7: Therapy / Rehabilitation session rescheduling must be approved by treating practitioner
    const requiresContinuityApproval =
      slotActuallyChanged &&
      (existing.appointmentTypeCategory === "THERAPY" ||
        existing.appointmentTypeCategory === "REHABILITATION");

    if (requiresContinuityApproval) {
      let isPractitionerAuthorized = Boolean(
        input.practitionerApproved &&
          actor &&
          clinicRoles[actor.role]?.authorize({ appointment: ["approve"] }).success
      );

      if (!isPractitionerAuthorized && actor) {
        if (actor.role === "owner") {
          isPractitionerAuthorized = true;
        } else if (actor.role === "doctor") {
          const [actorDoc] = await db
            .select({ id: doctors.id })
            .from(doctors)
            .where(and(eq(doctors.organizationId, clinicId), eq(doctors.userId, actor.userId)))
            .limit(1);
          if (actorDoc && actorDoc.id === existing.doctorId) {
            isPractitionerAuthorized = true;
          }
        }
      }

      if (!isPractitionerAuthorized) {
        if (input.requestApprovalIfNeeded) {
          const pendingPayload: PendingReschedulePayload = {
            appointmentDate: targetDate,
            timeSlot: targetTime,
            slotStart: parsedStart ? parsedStart.toISOString() : null,
            slotEnd: parsedEnd ? parsedEnd.toISOString() : null,
            requestedByUserId: actor?.userId ?? null,
            requestedAt: now.toISOString(),
            reason: input.cancellationReason?.trim() || null,
          };

          return await db.transaction(async (tx) => {
            const [pendingRow] = await tx
              .update(appointments)
              .set({
                rescheduleApprovalStatus: "PENDING",
                pendingRescheduleJson: pendingPayload,
                updatedAt: now,
              })
              .where(
                and(eq(appointments.organizationId, clinicId), eq(appointments.id, appointmentId))
              )
              .returning();

            await enqueueWebhookEvent(tx, {
              organizationId: clinicId,
              eventType: "appointment.reschedule_approval_requested",
              payload: {
                appointmentId: pendingRow.id,
                branchId: pendingRow.branchId,
                doctorId: pendingRow.doctorId,
                patientId: pendingRow.patientId,
                pendingReschedule: pendingPayload,
              },
            });

            return pendingRow;
          });
        }

        throw new SchedulingRuleError(
          "Therapy / Rehabilitation session rescheduling must be approved by the treating practitioner to protect treatment continuity.",
          403,
          "PRACTITIONER_RESCHEDULE_APPROVAL_REQUIRED"
        );
      }

      updateValues.rescheduleApprovalStatus = "APPROVED";
      updateValues.pendingRescheduleJson = null;
      updateValues.rescheduleApprovedByUserId = actor?.userId ?? null;
      updateValues.rescheduleApprovedAt = now;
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
        now,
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
      const updatedAppointment = await db.transaction(async (tx) => {
        const targetDateForLock = input.appointmentDate || existing.appointmentDate;
        const dateChanged = Boolean(
          input.appointmentDate && input.appointmentDate !== existing.appointmentDate
        );

        if (dateChanged) {
          await tx.execute(
            sql`SELECT pg_advisory_xact_lock(hashtext(${`${clinicId}:token:${targetDateForLock}`}))`
          );
        }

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
                isNull(appointments.therapyStationNumber),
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

        // Re-read the appointment inside the transaction to guard against concurrent updates
        const [freshExisting] = await tx
          .select({
            id: appointments.id,
            appointmentDate: appointments.appointmentDate,
            tokenNumber: appointments.tokenNumber,
          })
          .from(appointments)
          .where(and(eq(appointments.organizationId, clinicId), eq(appointments.id, appointmentId)))
          .limit(1);

        if (!freshExisting) {
          return null;
        }

        // Rescheduling to a different calendar date reassigns a fresh daily token for that date
        if (dateChanged && input.appointmentDate) {
          const [maxTokenRow] = await tx
            .select({
              maxToken: sql<number>`COALESCE(MAX(${appointments.tokenNumber}), 0)::int`,
            })
            .from(appointments)
            .where(
              and(
                eq(appointments.organizationId, clinicId),
                eq(appointments.appointmentDate, input.appointmentDate)
              )
            );
          updateValues.tokenNumber = Number(maxTokenRow?.maxToken || 0) + 1;
        }

        if (slotActuallyChanged) {
          updateValues.rescheduleCount = (existing.rescheduleCount || 0) + 1;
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

        if (updated && slotActuallyChanged) {
          await this.recordRescheduleAndUpdatePatientFlag(tx, clinicId, {
            appointmentId: updated.id,
            patientId: updated.patientId,
            oldDate: existing.appointmentDate,
            oldTimeSlot: existing.timeSlot,
            newDate: updated.appointmentDate,
            newTimeSlot: updated.timeSlot,
            isLateReschedule: false,
            requiresPractitionerApproval: requiresContinuityApproval,
            approvedByUserId: requiresContinuityApproval ? actor?.userId ?? null : null,
            initiatedByUserId: actor?.userId ?? null,
            reason: input.cancellationReason ?? null,
            now,
          });

          await enqueueWebhookEvent(tx, {
            organizationId: clinicId,
            eventType: "appointment.rescheduled",
            payload: {
              appointmentId: updated.id,
              doctorId: updated.doctorId,
              doctorName: existing.doctorName ?? null,
              patientId: updated.patientId,
              patientName: existing.patientName ?? null,
              recipientPhone: existing.patientPhoneE164 ?? null,
              branchId: updated.branchId,
              branchCode: existing.branchCode ?? null,
              branchName: existing.branchName ?? null,
              appointmentDate: updated.appointmentDate,
              timeSlot: updated.timeSlot,
              tokenNumber: updated.tokenNumber,
              slotStart: updated.slotStart ? updated.slotStart.toISOString() : null,
              slotEnd: updated.slotEnd ? updated.slotEnd.toISOString() : null,
              reason: input.cancellationReason ?? null,
              channels: ["WHATSAPP", "SMS", "EMAIL"],
              smsFallbackOnWhatsAppFailure: true,
            },
          });

          const [reschedDoc] = await tx
            .select({
              fullName: doctors.fullName,
              whatsappPhone: doctors.whatsappPhone,
              phoneE164: doctors.phoneE164,
            })
            .from(doctors)
            .where(and(eq(doctors.organizationId, clinicId), eq(doctors.id, updated.doctorId)))
            .limit(1);
          const reschedDocPhone = reschedDoc?.whatsappPhone || reschedDoc?.phoneE164 || null;
          if (reschedDocPhone) {
            await enqueueWebhookEvent(tx, {
              organizationId: clinicId,
              eventType: "appointment.doctor_rescheduled",
              payload: {
                appointmentId: updated.id,
                recipientRole: "DOCTOR",
                recipientName: reschedDoc?.fullName || existing.doctorName || null,
                recipientPhone: reschedDocPhone,
                doctorId: updated.doctorId,
                doctorName: reschedDoc?.fullName || existing.doctorName || null,
                patientId: updated.patientId,
                patientName: existing.patientName ?? null,
                patientPhone: existing.patientPhoneE164 ?? null,
                branchId: updated.branchId,
                branchCode: existing.branchCode ?? null,
                branchName: existing.branchName ?? null,
                appointmentDate: updated.appointmentDate,
                timeSlot: updated.timeSlot,
                oldDate: existing.appointmentDate,
                oldTimeSlot: existing.timeSlot,
                tokenNumber: updated.tokenNumber,
                reason: input.cancellationReason ?? null,
                channels: ["WHATSAPP"],
              },
            });
          }

          // Release the old vacated slot to waitlist immediately
          if (existing.branchId && existing.slotStart && existing.slotEnd) {
            await WaitlistService.triggerCascadeForFreedSlot(tx, clinicId, {
              branchId: existing.branchId,
              doctorId: existing.doctorId,
              appointmentDate: existing.appointmentDate,
              timeSlot: existing.timeSlot,
              slotStart: existing.slotStart,
              slotEnd: existing.slotEnd,
              freedFromAppointmentId: existing.id,
              now,
            });
          }
        }

        if (updated && input.status === "arrived" && existing.status !== "arrived") {
          await enqueueWebhookEvent(tx, {
            organizationId: clinicId,
            eventType: "appointment.patient_arrived",
            payload: {
              appointmentId: updated.id,
              branchId: updated.branchId,
              branchCode: existing.branchCode ?? null,
              branchName: existing.branchName ?? null,
              doctorId: updated.doctorId,
              doctorName: existing.doctorName ?? null,
              patientId: updated.patientId,
              patientName: existing.patientName ?? null,
              recipientPhone: existing.patientPhoneE164 ?? null,
              appointmentDate: updated.appointmentDate,
              timeSlot: updated.timeSlot,
              tokenNumber: updated.tokenNumber,
              checkInWaitMinutes: updated.checkInWaitMinutes ?? 0,
              channels: ["WHATSAPP"],
            },
          });
        }

        if (updated && input.status === "completed" && existing.status !== "completed") {
          await enqueueWebhookEvent(tx, {
            organizationId: clinicId,
            eventType: "appointment.post_visit_thank_you",
            payload: {
              appointmentId: updated.id,
              branchId: updated.branchId,
              branchCode: existing.branchCode ?? null,
              branchName: existing.branchName ?? null,
              doctorId: updated.doctorId,
              patientId: updated.patientId,
              patientName: existing.patientName ?? null,
              recipientPhone: existing.patientPhoneE164 ?? null,
              feedbackSurveyDueAt: updated.feedbackSurveyDueAt?.toISOString() ?? null,
              channels: ["WHATSAPP"],
            },
          });
        }

        if (updated && input.status === "no_show" && existing.status !== "no_show") {
          await enqueueWebhookEvent(tx, {
            organizationId: clinicId,
            eventType: "appointment.no_show_reschedule_offer",
            payload: {
              appointmentId: updated.id,
              branchId: updated.branchId,
              branchCode: existing.branchCode ?? null,
              branchName: existing.branchName ?? null,
              doctorId: updated.doctorId,
              patientId: updated.patientId,
              patientName: existing.patientName ?? null,
              recipientPhone: existing.patientPhoneE164 ?? null,
              appointmentDate: updated.appointmentDate,
              timeSlot: updated.timeSlot,
              channels: ["WHATSAPP"],
            },
          });

          if (existing.branchId && existing.slotStart && existing.slotEnd) {
            await WaitlistService.triggerCascadeForFreedSlot(tx, clinicId, {
              branchId: existing.branchId,
              doctorId: existing.doctorId,
              appointmentDate: existing.appointmentDate,
              timeSlot: existing.timeSlot,
              slotStart: existing.slotStart,
              slotEnd: existing.slotEnd,
              freedFromAppointmentId: existing.id,
              now,
            });
          }
        }

        if (updated && input.status === "cancelled" && existing.status !== "cancelled") {
          await enqueueWebhookEvent(tx, {
            organizationId: clinicId,
            eventType: "appointment.cancelled",
            payload: {
              appointmentId: updated.id,
              doctorId: updated.doctorId,
              doctorName: existing.doctorName ?? null,
              patientId: updated.patientId,
              patientName: existing.patientName ?? null,
              recipientPhone: existing.patientPhoneE164 ?? null,
              branchId: updated.branchId,
              branchCode: existing.branchCode ?? null,
              branchName: existing.branchName ?? null,
              appointmentDate: updated.appointmentDate,
              timeSlot: updated.timeSlot,
              reason: updated.cancellationReason,
              channels: ["WHATSAPP"],
            },
          });

          const [cancelDoc] = await tx
            .select({
              fullName: doctors.fullName,
              whatsappPhone: doctors.whatsappPhone,
              phoneE164: doctors.phoneE164,
            })
            .from(doctors)
            .where(and(eq(doctors.organizationId, clinicId), eq(doctors.id, updated.doctorId)))
            .limit(1);
          const cancelDocPhone = cancelDoc?.whatsappPhone || cancelDoc?.phoneE164 || null;
          if (cancelDocPhone) {
            await enqueueWebhookEvent(tx, {
              organizationId: clinicId,
              eventType: "appointment.doctor_cancelled",
              payload: {
                appointmentId: updated.id,
                recipientRole: "DOCTOR",
                recipientName: cancelDoc?.fullName || existing.doctorName || null,
                recipientPhone: cancelDocPhone,
                doctorId: updated.doctorId,
                doctorName: cancelDoc?.fullName || existing.doctorName || null,
                patientId: updated.patientId,
                patientName: existing.patientName ?? null,
                patientPhone: existing.patientPhoneE164 ?? null,
                branchId: updated.branchId,
                branchCode: existing.branchCode ?? null,
                branchName: existing.branchName ?? null,
                appointmentDate: updated.appointmentDate,
                timeSlot: updated.timeSlot,
                reason: updated.cancellationReason,
                channels: ["WHATSAPP"],
              },
            });
          }

          if (existing.branchId && existing.slotStart && existing.slotEnd) {
            await WaitlistService.triggerCascadeForFreedSlot(tx, clinicId, {
              branchId: existing.branchId,
              doctorId: existing.doctorId,
              appointmentDate: existing.appointmentDate,
              timeSlot: existing.timeSlot,
              slotStart: existing.slotStart,
              slotEnd: existing.slotEnd,
              freedFromAppointmentId: existing.id,
              now,
            });
          }
        }

        if (updated && existing.seriesId) {
          await this.syncCarePlanProgress(tx, clinicId, existing.seriesId, now);
        }

        return updated || null;
      });

      if (updatedAppointment) {
        const justArrived =
          updatedAppointment.status === "arrived" && existing.status !== "arrived";
        const calledToCabin =
          input.callToCabin === true ||
          (updatedAppointment.status === "in_consultation" &&
            existing.status !== "in_consultation");

        if (justArrived || calledToCabin) {
          try {
            const patientLabel = existing.patientName || "Patient";
            const tokenStr = updatedAppointment.tokenNumber
              ? ` (Token #${updatedAppointment.tokenNumber})`
              : "";
            const branchLabel = existing.branchName || "Clinic";
            const docLabel = existing.doctorName || "Doctor";

            let senderUserId = actor?.userId || "";
            let senderName = actor?.userName || actor?.userEmail || "Clinic Staff";
            const senderRole = actor?.role || "staff";

            if (!senderUserId) {
              const [fallbackSender] = await db
                .select({
                  userId: member.userId,
                  name: user.name,
                  email: user.email,
                })
                .from(member)
                .innerJoin(user, eq(member.userId, user.id))
                .where(eq(member.organizationId, clinicId))
                .limit(1);
              if (fallbackSender) {
                senderUserId = fallbackSender.userId;
                senderName = fallbackSender.name || fallbackSender.email || senderName;
              }
            }

            if (senderUserId) {
              const orgMembers = await db
                .select({
                  userId: member.userId,
                  role: member.role,
                  dataScopeMode: staffAccessControls.dataScopeMode,
                  allowedBranchIds: staffAccessControls.allowedBranchIds,
                  loginEnabled: staffAccessControls.loginEnabled,
                })
                .from(member)
                .leftJoin(
                  staffAccessControls,
                  and(
                    eq(staffAccessControls.organizationId, member.organizationId),
                    eq(staffAccessControls.memberId, member.id)
                  )
                )
                .where(eq(member.organizationId, clinicId));

              const matchesBranch = (row: (typeof orgMembers)[number]) => {
                if (row.loginEnabled === false) return false;
                if (
                  !updatedAppointment.branchId ||
                  row.dataScopeMode !== "ASSIGNED_BRANCHES"
                ) {
                  return true;
                }
                return Array.isArray(row.allowedBranchIds)
                  ? row.allowedBranchIds.includes(updatedAppointment.branchId)
                  : true;
              };

              if (justArrived) {
                const [docRow] = await db
                  .select({ userId: doctors.userId })
                  .from(doctors)
                  .where(
                    and(
                      eq(doctors.organizationId, clinicId),
                      eq(doctors.id, updatedAppointment.doctorId)
                    )
                  )
                  .limit(1);

                const candidateIds = new Set<string>();
                if (docRow?.userId) {
                  candidateIds.add(docRow.userId);
                } else {
                  for (const m of orgMembers) {
                    if (m.role === "doctor" && matchesBranch(m)) {
                      candidateIds.add(m.userId);
                    }
                  }
                  if (candidateIds.size === 0) {
                    for (const m of orgMembers) {
                      if (m.role === "owner" && matchesBranch(m)) {
                        candidateIds.add(m.userId);
                      }
                    }
                  }
                }

                const filtered = Array.from(candidateIds).filter((id) => id !== actor?.userId);
                const recipientIds =
                  filtered.length > 0 ? filtered : Array.from(candidateIds);

                if (recipientIds.length > 0) {
                  const inserted = await db
                    .insert(staffNotifications)
                    .values(
                      recipientIds.map((recipientUserId) => ({
                        organizationId: clinicId,
                        recipientUserId,
                        senderUserId,
                        senderName,
                        senderRole,
                        message: `Patient Arrived: ${patientLabel}${tokenStr} has checked in at ${branchLabel} for ${docLabel} (${updatedAppointment.timeSlot}). Ready for OPD.`,
                        sourcePage: "Appointments",
                        sourcePath: `/opd?appointmentId=${updatedAppointment.id}&patientId=${updatedAppointment.patientId}`,
                        patientId: updatedAppointment.patientId,
                        patientName: existing.patientName ?? null,
                        patientUhid: existing.patientUhid ?? null,
                        patientPhone: existing.patientPhone ?? null,
                        appointmentId: updatedAppointment.id,
                        branchId: updatedAppointment.branchId,
                        metadataJson: {
                          doctorName: existing.doctorName ?? null,
                          department: updatedAppointment.department,
                          tokenNumber: updatedAppointment.tokenNumber ?? null,
                          appointmentDate: updatedAppointment.appointmentDate,
                          timeSlot: updatedAppointment.timeSlot,
                          extraNote: "Patient Arrival Confirmed",
                        },
                        isRead: false,
                        isActioned: false,
                        createdAt: now,
                      }))
                    )
                    .returning();
                  for (const n of inserted) {
                    publishStaffNotification(n);
                  }
                }
              }

              if (calledToCabin) {
                const candidateIds = new Set<string>();
                for (const m of orgMembers) {
                  if (m.role === "receptionist" && matchesBranch(m)) {
                    candidateIds.add(m.userId);
                  }
                }
                if (candidateIds.size === 0) {
                  for (const m of orgMembers) {
                    if (m.role === "branch_incharge" && matchesBranch(m)) {
                      candidateIds.add(m.userId);
                    }
                  }
                }
                if (candidateIds.size === 0) {
                  for (const m of orgMembers) {
                    if (m.role === "receptionist" && m.loginEnabled !== false) {
                      candidateIds.add(m.userId);
                    }
                  }
                }

                const filtered = Array.from(candidateIds).filter((id) => id !== actor?.userId);
                const recipientIds =
                  filtered.length > 0 ? filtered : Array.from(candidateIds);

                if (recipientIds.length > 0) {
                  const inserted = await db
                    .insert(staffNotifications)
                    .values(
                      recipientIds.map((recipientUserId) => ({
                        organizationId: clinicId,
                        recipientUserId,
                        senderUserId,
                        senderName,
                        senderRole,
                        message: `Call to Cabin: ${docLabel} is calling ${patientLabel}${tokenStr} to the doctor's cabin (${branchLabel}). Please direct the patient.`,
                        sourcePage: "OPD Clinical",
                        sourcePath: "/appointments",
                        patientId: updatedAppointment.patientId,
                        patientName: existing.patientName ?? null,
                        patientUhid: existing.patientUhid ?? null,
                        patientPhone: existing.patientPhone ?? null,
                        appointmentId: updatedAppointment.id,
                        branchId: updatedAppointment.branchId,
                        metadataJson: {
                          doctorName: existing.doctorName ?? null,
                          department: updatedAppointment.department,
                          tokenNumber: updatedAppointment.tokenNumber ?? null,
                          appointmentDate: updatedAppointment.appointmentDate,
                          timeSlot: updatedAppointment.timeSlot,
                          extraNote: "Call to Doctor Cabin",
                        },
                        isRead: false,
                        isActioned: false,
                        createdAt: now,
                      }))
                    )
                    .returning();
                  for (const n of inserted) {
                    publishStaffNotification(n);
                  }
                }
              }
            }
          } catch (notifyErr) {
            console.error("[AppointmentDomainService.updateAppointment] Staff notify failed:", notifyErr);
          }
        }
      }

      return updatedAppointment;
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
        const detail = String(err.detail || err.message || "");
        if (
          detail.includes("org_date_token") ||
          detail.includes("token_number") ||
          err.constraint?.includes("org_date_token")
        ) {
          throw new SchedulingRuleError(
            "Token number conflict for this appointment date. Please retry rescheduling.",
            409,
            "TOKEN_CONFLICT"
          );
        }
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
   * Cancels an appointment, instantly releasing the concurrency lock,
   * triggering waitlist auto-cascade (< 5 min SLA), and enqueuing outbox event.
   */
  static async cancelAppointment(
    clinicId: string,
    appointmentId: string,
    reason?: string,
    now = new Date()
  ): Promise<AppointmentEntity | null> {
    return await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(appointments)
        .where(and(eq(appointments.organizationId, clinicId), eq(appointments.id, appointmentId)))
        .limit(1);

      if (!existing) return null;

      if (existing.status === "completed") {
        throw new SchedulingRuleError(
          "Completed appointments cannot be cancelled.",
          409,
          "APPOINTMENT_ALREADY_COMPLETED"
        );
      }

      const [cancelled] = await tx
        .update(appointments)
        .set({
          status: "cancelled",
          cancellationReason: reason?.trim() || null,
          updatedAt: now,
        })
        .where(and(eq(appointments.organizationId, clinicId), eq(appointments.id, appointmentId)))
        .returning();

      if (cancelled && existing.status !== "cancelled") {
        const [pat] = await tx
          .select({ fullName: patients.fullName, phoneE164: patients.phoneE164 })
          .from(patients)
          .where(and(eq(patients.organizationId, clinicId), eq(patients.id, cancelled.patientId)))
          .limit(1);
        const [doc] = await tx
          .select({
            fullName: doctors.fullName,
            whatsappPhone: doctors.whatsappPhone,
            phoneE164: doctors.phoneE164,
          })
          .from(doctors)
          .where(and(eq(doctors.organizationId, clinicId), eq(doctors.id, cancelled.doctorId)))
          .limit(1);

        await enqueueWebhookEvent(tx, {
          organizationId: clinicId,
          eventType: "appointment.cancelled",
          payload: {
            appointmentId: cancelled.id,
            doctorId: cancelled.doctorId,
            doctorName: doc?.fullName ?? null,
            patientId: cancelled.patientId,
            patientName: pat?.fullName ?? null,
            recipientPhone: pat?.phoneE164 ?? null,
            branchId: cancelled.branchId,
            appointmentDate: cancelled.appointmentDate,
            timeSlot: cancelled.timeSlot,
            reason: cancelled.cancellationReason,
            channels: ["WHATSAPP"],
          },
        });

        const docPhone = doc?.whatsappPhone || doc?.phoneE164 || null;
        if (docPhone) {
          await enqueueWebhookEvent(tx, {
            organizationId: clinicId,
            eventType: "appointment.doctor_cancelled",
            payload: {
              appointmentId: cancelled.id,
              recipientRole: "DOCTOR",
              recipientName: doc?.fullName ?? null,
              recipientPhone: docPhone,
              doctorId: cancelled.doctorId,
              doctorName: doc?.fullName ?? null,
              patientId: cancelled.patientId,
              patientName: pat?.fullName ?? null,
              patientPhone: pat?.phoneE164 ?? null,
              branchId: cancelled.branchId,
              appointmentDate: cancelled.appointmentDate,
              timeSlot: cancelled.timeSlot,
              reason: cancelled.cancellationReason,
              channels: ["WHATSAPP"],
            },
          });
        }

        if (
          existing.branchId &&
          existing.slotStart &&
          existing.slotEnd
        ) {
          await WaitlistService.triggerCascadeForFreedSlot(tx, clinicId, {
            branchId: existing.branchId,
            doctorId: existing.doctorId,
            appointmentDate: existing.appointmentDate,
            timeSlot: existing.timeSlot,
            slotStart: existing.slotStart,
            slotEnd: existing.slotEnd,
            freedFromAppointmentId: existing.id,
            now,
          });
        }
      }

      return cancelled || null;
    });
  }
}
