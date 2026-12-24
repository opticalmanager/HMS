import type {
  Appointment,
  AppointmentPriority,
  AppointmentSource,
  AppointmentStatus,
} from "@/types/hms";

/**
 * Formats a Date as local YYYY-MM-DD (avoids UTC shift bugs from toISOString()).
 */
export function getLocalDateStr(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Parses either 24h ("09:30", "16:15") or 12h ("09:30 AM", "04:15 PM") slot strings into minutes since midnight.
 */
export function parseSlotMinutes(timeSlot?: string | null): number | null {
  if (!timeSlot || typeof timeSlot !== "string") return null;
  const trimmed = timeSlot.trim().toUpperCase();
  const match = trimmed.match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/);
  if (!match) return null;

  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const period = match[3];

  if (!Number.isFinite(hour) || !Number.isFinite(minute) || minute < 0 || minute > 59) {
    return null;
  }

  if (period === "PM" && hour < 12) hour += 12;
  if (period === "AM" && hour === 12) hour = 0;
  if (hour < 0 || hour > 23) return null;

  return hour * 60 + minute;
}

/**
 * Formats a 24h/12h slot string as concise 12h display ("04:15 PM").
 */
export function formatSlot12h(timeSlot?: string | null): string {
  const totalMins = parseSlotMinutes(timeSlot);
  if (totalMins === null) return timeSlot || "";
  const h24 = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, "0")}:${String(m).padStart(2, "0")} ${period}`;
}

/**
 * Builds a contiguous list of 12h row-bucket labels ("08:00 AM", "08:30 AM", ...).
 * Single source of truth for the calendar Day/Week view time grids so the two
 * views can never drift apart.
 */
export function buildSlotBuckets(
  startHour24: number,
  endHour24: number,
  stepMinutes: number
): string[] {
  const buckets: string[] = [];
  const endMins = endHour24 * 60;
  for (let mins = startHour24 * 60; mins < endMins; mins += stepMinutes) {
    const h24 = Math.floor(mins / 60);
    const m = mins % 60;
    const period = h24 >= 12 ? "PM" : "AM";
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    buckets.push(`${String(h12).padStart(2, "0")}:${String(m).padStart(2, "0")} ${period}`);
  }
  return buckets;
}

/** Day View rows: 08:00 AM → 07:30 PM in 30-minute buckets. */
export const DAY_VIEW_SLOT_BUCKETS = buildSlotBuckets(8, 20, 30);

/** Week View rows: 09:00 AM → 07:00 PM in 1-hour buckets. */
export const WEEK_VIEW_HOUR_BUCKETS = buildSlotBuckets(9, 20, 60);

/**
 * Matches a 24h/12h appointment slot into a 30-minute Day View row bucket (e.g. 09:15 fits in 09:00 AM).
 */
export function slotMatches30MinBucket(
  aptTimeSlot: string | undefined | null,
  bucketLabel12h: string,
  options?: { isFirstBucket?: boolean; isLastBucket?: boolean }
): boolean {
  const aptMins = parseSlotMinutes(aptTimeSlot);
  const bucketMins = parseSlotMinutes(bucketLabel12h);
  if (aptMins === null || bucketMins === null) return false;
  if (options?.isFirstBucket && aptMins < bucketMins) return true;
  if (options?.isLastBucket && aptMins >= bucketMins) return true;
  return aptMins >= bucketMins && aptMins < bucketMins + 30;
}

/**
 * Matches a 24h/12h appointment slot into a 1-hour Week View row bucket (e.g. 14:15 fits in 02:00 PM).
 */
export function slotMatchesHourBucket(
  aptTimeSlot: string | undefined | null,
  hourLabel12h: string,
  options?: { isFirstBucket?: boolean; isLastBucket?: boolean }
): boolean {
  const aptMins = parseSlotMinutes(aptTimeSlot);
  const bucketMins = parseSlotMinutes(hourLabel12h);
  if (aptMins === null || bucketMins === null) return false;
  if (options?.isFirstBucket && aptMins < bucketMins) return true;
  if (options?.isLastBucket && aptMins >= bucketMins) return true;
  return aptMins >= bucketMins && aptMins < bucketMins + 60;
}

function normalizeUiSource(rawSource: unknown, rawChannel: unknown): AppointmentSource {
  const channel = String(rawChannel || "").toUpperCase();
  const src = String(rawSource || "").toUpperCase();
  if (channel === "WALK_IN") return "walk_in";
  if (src === "WHATSAPP" || channel === "WHATSAPP" || channel === "WEBSITE" || src === "ONLINE") {
    return "online";
  }
  return "sys";
}

/**
 * Maps an API appointment row from `/api/crm/appointments` into the frontend `Appointment` shape.
 */
export function mapDbAppointmentToUi(a: Record<string, unknown>): Appointment {
  return {
    id: String(a.id),
    organizationId: String(a.organizationId || ""),
    branchId: a.branchId ? String(a.branchId) : "",
    branchName: a.branchName ? String(a.branchName) : undefined,
    branchCode: a.branchCode ? String(a.branchCode) : undefined,
    appointmentTypeId: a.appointmentTypeId ? String(a.appointmentTypeId) : undefined,
    appointmentTypeName: a.appointmentTypeName ? String(a.appointmentTypeName) : undefined,
    appointmentTypeCode: a.appointmentTypeCode ? String(a.appointmentTypeCode) : undefined,
    appointmentTypeCategory: a.appointmentTypeCategory ? String(a.appointmentTypeCategory) : undefined,
    appointmentTypePreRegMode: a.appointmentTypePreRegMode
      ? String(a.appointmentTypePreRegMode)
      : undefined,
    durationMinutes:
      typeof a.durationMinutes === "number" ? a.durationMinutes : undefined,
    bufferMinutes: typeof a.bufferMinutes === "number" ? a.bufferMinutes : undefined,
    approvalStatus: a.approvalStatus
      ? (a.approvalStatus as Appointment["approvalStatus"])
      : undefined,
    requiresDoctorApproval:
      typeof a.requiresDoctorApproval === "boolean" ? a.requiresDoctorApproval : undefined,
    patientId: String(a.patientId || ""),
    patientName: a.patientName ? String(a.patientName) : "Unknown Patient",
    patientPhone: a.patientPhone ? String(a.patientPhone) : "",
    patientUhid: a.patientUhid ? String(a.patientUhid) : "UHID-GEN",
    patientAgeGroup: a.patientAgeGroup ? String(a.patientAgeGroup) : undefined,
    patientIsFrequentRescheduler: Boolean(a.patientIsFrequentRescheduler),
    patientRescheduleCount90d:
      typeof a.patientRescheduleCount90d === "number" ? a.patientRescheduleCount90d : 0,
    patientSpecialRequirements: a.patientSpecialRequirements
      ? String(a.patientSpecialRequirements)
      : undefined,
    doctorId: String(a.doctorId || ""),
    doctorName: a.doctorName ? String(a.doctorName) : "Assigned Doctor",
    department: a.department ? String(a.department) : "General",
    tokenNumber: Number(a.tokenNumber) || 1,
    appointmentDate: String(a.appointmentDate || ""),
    timeSlot: String(a.timeSlot || ""),
    status: (a.status ? String(a.status) : "scheduled") as AppointmentStatus,
    priority: (a.priority ? String(a.priority) : "normal") as AppointmentPriority,
    source: normalizeUiSource(a.source, a.bookingChannel),
    visitType:
      String(a.visitType || "").toUpperCase() === "TELECOMMUNICATION"
        ? "TELECOMMUNICATION"
        : "ON_CENTRE",
    bookingChannel: a.bookingChannel ? String(a.bookingChannel) : undefined,
    hasReferral: Boolean(a.hasReferral),
    referralSource: a.referralSource ? String(a.referralSource) : undefined,
    referringDoctorName: a.referringDoctorName ? String(a.referringDoctorName) : undefined,
    confirmedAt: a.confirmedAt ? String(a.confirmedAt) : undefined,
    confirmationSentAt: a.confirmationSentAt ? String(a.confirmationSentAt) : undefined,
    preVisitFormStatus: a.preVisitFormStatus
      ? (a.preVisitFormStatus as Appointment["preVisitFormStatus"])
      : undefined,
    reminder48hSentAt: a.reminder48hSentAt ? String(a.reminder48hSentAt) : undefined,
    reminder2hSentAt: a.reminder2hSentAt ? String(a.reminder2hSentAt) : undefined,
    checkInWaitMinutes:
      typeof a.checkInWaitMinutes === "number" ? a.checkInWaitMinutes : undefined,
    consultationNotes: a.consultationNotes ? String(a.consultationNotes) : undefined,
    diagnosisSummary: a.diagnosisSummary ? String(a.diagnosisSummary) : undefined,
    treatmentPlan: a.treatmentPlan ? String(a.treatmentPlan) : undefined,
    recommendedFollowUpDate: a.recommendedFollowUpDate
      ? String(a.recommendedFollowUpDate)
      : undefined,
    rescheduleCount: typeof a.rescheduleCount === "number" ? a.rescheduleCount : 0,
    rescheduleApprovalStatus: a.rescheduleApprovalStatus
      ? (a.rescheduleApprovalStatus as Appointment["rescheduleApprovalStatus"])
      : undefined,
    pendingRescheduleJson: (a.pendingRescheduleJson || null) as Appointment["pendingRescheduleJson"],
    chiefComplaints: a.chiefComplaints ? String(a.chiefComplaints) : "",
    consultationFee: Number.isFinite(Number(a.consultationFee)) ? Number(a.consultationFee) : 0,
    isPaid: Boolean(a.isPaid),
    seriesId: a.seriesId ? String(a.seriesId) : undefined,
    sessionNumber: typeof a.sessionNumber === "number" ? a.sessionNumber : undefined,
    totalSessions: typeof a.totalSessions === "number" ? a.totalSessions : undefined,
    sessionNotes: a.sessionNotes ? String(a.sessionNotes) : undefined,
    createdAt: a.createdAt ? String(a.createdAt) : new Date().toISOString(),
    updatedAt: a.updatedAt ? String(a.updatedAt) : new Date().toISOString(),
  };
}

/**
 * Returns a compact "Session 2/10" label for recurring therapy plan appointments, or null.
 */
export function formatSessionLabel(
  apt:
    | Pick<Appointment, "sessionNumber" | "totalSessions">
    | null
    | undefined
): string | null {
  if (!apt || !apt.sessionNumber || !apt.totalSessions) return null;
  return `Session ${apt.sessionNumber}/${apt.totalSessions}`;
}

/**
 * Merges DB appointments (authoritative by ID) with local clinical store appointments.
 */
export function mergeAppointments(
  dbAppointments: Appointment[],
  storeAppointments: Appointment[]
): Appointment[] {
  if (dbAppointments.length === 0) return storeAppointments;
  const seen = new Set(dbAppointments.map((a) => a.id));
  const merged = [...dbAppointments];
  for (const a of storeAppointments) {
    if (!seen.has(a.id)) {
      merged.push(a);
    }
  }
  return merged;
}
