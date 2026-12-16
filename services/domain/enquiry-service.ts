import "server-only";
import { eq, and, desc, or, isNull, gte } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { enquiryTickets, type EnquiryTicketEntity } from "@/db/schema/enquiry-tickets";
import { organizations } from "@/db/schema/organizations";
import { branches, type Branch, type OperatingHoursMap } from "@/db/schema/branches";
import { clinicHolidays } from "@/db/schema/schedules";
import { patients } from "@/db/schema/patients";
import { appointmentTypes, type AppointmentTypeEntity } from "@/db/schema/appointment-types";
import { doctors } from "@/db/schema/doctors";
import { clinicProfiles } from "@/db/schema/clinic-profiles";
import { normalizePhoneE164 } from "@/lib/phone";
import { enqueueWebhookEvent } from "./notification-service";
import { getLocalDateString } from "./schedule-service";
import { env } from "@/lib/env";
import type { ClinicRole } from "@/lib/auth-permissions";

export interface SuggestedAppointmentTypeMatch {
  appointmentType: AppointmentTypeEntity;
  score: number;
  matchedKeywords: string[];
  rationale: string;
}

export class EnquiryDomainError extends Error {
  code: string;
  status: number;
  constructor(message: string, status = 400, code = "ENQUIRY_VALIDATION_ERROR") {
    super(message);
    this.name = "EnquiryDomainError";
    this.status = status;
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

function getLocalClockMinutesAndDow(
  date: Date,
  timeZone: string
): { minutes: number; dayOfWeek: number; localDate: string } {
  const localDate = getLocalDateString(timeZone, date);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hour12: false,
  }).formatToParts(date);

  const getVal = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  let hour = parseInt(getVal("hour"), 10);
  if (hour === 24) hour = 0;
  const minute = parseInt(getVal("minute"), 10) || 0;
  const wd = getVal("weekday");
  const dowMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };

  return {
    minutes: hour * 60 + minute,
    dayOfWeek: dowMap[wd] ?? date.getUTCDay(),
    localDate,
  };
}

function parseHhMmToMins(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

function localDateTimeToUtc(dateStr: string, hhmm: string, timeZone: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  const [hh, mm] = hhmm.split(":").map(Number);
  const naiveUtc = new Date(Date.UTC(y, m - 1, d, hh || 0, mm || 0, 0));
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(naiveUtc);
  const getPart = (type: string) => parts.find((p) => p.type === type)?.value;
  let localHour = Number(getPart("hour"));
  if (localHour === 24) localHour = 0;
  const localAsUtc = new Date(
    Date.UTC(
      Number(getPart("year")),
      Number(getPart("month")) - 1,
      Number(getPart("day")),
      localHour,
      Number(getPart("minute")),
      Number(getPart("second"))
    )
  );
  const offsetMs = localAsUtc.getTime() - naiveUtc.getTime();
  return new Date(naiveUtc.getTime() - offsetMs);
}

export function evaluateBranchOperatingStatus(
  branch: Pick<Branch, "timezone" | "operatingHoursJson" | "branchType"> | null,
  now: Date,
  fallbackTimezone = "Asia/Kolkata",
  holidayDates?: Set<string>
): { isAfterHours: boolean; nextMorningCallbackAt: Date } {
  const tz = branch?.timezone || fallbackTimezone;
  const { minutes, dayOfWeek, localDate } = getLocalClockMinutesAndDow(now, tz);
  const hoursMap = (branch?.operatingHoursJson as OperatingHoursMap | null) || null;
  const dayKey = DAY_KEYS[dayOfWeek];
  const dayHours = hoursMap?.[dayKey];

  // Default Visual Eyez hours: Mon-Sat 09:30 - 19:00, Sun closed
  const isDefaultOpenDay = dayOfWeek !== 0;
  const isHolidayToday = holidayDates?.has(localDate) ?? false;
  const isOpenDay = !isHolidayToday && (dayHours ? dayHours.enabled : isDefaultOpenDay);
  const openStart = dayHours?.start ? parseHhMmToMins(dayHours.start) : 9 * 60 + 30;
  const openEnd = dayHours?.end ? parseHhMmToMins(dayHours.end) : 19 * 60;

  const isCurrentlyOpen = isOpenDay && minutes >= openStart && minutes < openEnd;
  const isAfterHours = !isCurrentlyOpen;

  // Compute next morning 10:30 AM SLA callback timestamp (skipping Sundays & clinic holidays)
  const [y, m, d] = localDate.split("-").map(Number);
  let offsetDays = minutes < openStart && isOpenDay ? 0 : 1;
  while (offsetDays < 14) {
    const candidateDt = new Date(Date.UTC(y, m - 1, d + offsetDays));
    const candidateStr = candidateDt.toISOString().split("T")[0];
    const dow = candidateDt.getUTCDay();
    const candKey = DAY_KEYS[dow];
    const candHours = hoursMap?.[candKey];
    const isCandHoliday = holidayDates?.has(candidateStr) ?? false;
    const candOpen = !isCandHoliday && (candHours ? candHours.enabled : dow !== 0);
    if (candOpen) {
      return {
        isAfterHours,
        nextMorningCallbackAt: localDateTimeToUtc(candidateStr, "10:30", tz),
      };
    }
    offsetDays++;
  }

  return {
    isAfterHours,
    nextMorningCallbackAt: new Date(now.getTime() + 12 * 3_600_000),
  };
}

const TYPE_KEYWORD_RULES: Array<{
  codes: string[];
  keywords: string[];
  rationale: string;
}> = [
  {
    codes: ["CUSTOM_OCULAR_PROSTHESIS"],
    keywords: [
      "prosthesis",
      "artificial eye",
      "ocular prosthesis",
      "custom eye",
      "look alike eye",
      "facial prosthesis",
      "enucleation",
      "evisceration",
      "phthisis",
    ],
    rationale: "Custom ocular/facial prosthesis requires 60m at Lajpat Nagar with Dr. Rajeev approval.",
  },
  {
    codes: ["NEURO_VISION_REHAB"],
    keywords: [
      "neuro",
      "concussion",
      "tbi",
      "traumatic brain",
      "stroke",
      "brain injury",
      "hemiparesis",
      "visual field loss",
      "post stroke",
    ],
    rationale: "Neuro vision rehabilitation requires 60m with Dr. Rajeev Prasad & referral.",
  },
  {
    codes: ["LOW_VISION_REHAB"],
    keywords: [
      "low vision",
      "magnifier",
      "visual impairment",
      "macular",
      "retinitis",
      "glaucoma aid",
      "telescope",
      "partially sighted",
    ],
    rationale: "Low vision rehabilitation assessment (60m, Dr. Rajeev preferred).",
  },
  {
    codes: ["DIPLOPIA_CORRECTION"],
    keywords: ["diplopia", "double vision", "prism", "seeing two", "ghosting"],
    rationale: "Diplopia correction evaluation (45m, referral or existing patient).",
  },
  {
    codes: ["SPECIALTY_CL", "SPECIALTY_CONTACT_LENS"],
    keywords: [
      "scleral",
      "mini scleral",
      "rose k",
      "keratoconus",
      "rgp",
      "specialty contact lens",
      "contact lens trial",
      "graft",
    ],
    rationale: "Specialty contact lens trial (45m + 15m post-slot trial buffer).",
  },
  {
    codes: ["AMBLYOPIA_THERAPY"],
    keywords: ["amblyopia", "lazy eye", "patching", "without patching"],
    rationale: "Amblyopia therapy session (45m, pre-registration form required).",
  },
  {
    codes: ["VISION_THERAPY"],
    keywords: [
      "vision therapy",
      "binocular",
      "squint",
      "strabismus",
      "convergence",
      "eye strain",
      "tracking",
      "focusing",
      "vt",
    ],
    rationale: "Binocular vision therapy evaluation (45–60m, pre-registration form required).",
  },
  {
    codes: ["MYOPIA_MGMT"],
    keywords: [
      "myopia",
      "ortho-k",
      "orthokeratology",
      "myopin",
      "nearsighted",
      "minus power",
      "power increasing",
      "axial length",
    ],
    rationale: "Myopia management consultation (45m, Dr. Manish Bhagat).",
  },
  {
    codes: ["OCULAR_DIAGNOSTICS"],
    keywords: [
      "topography",
      "oct",
      "biometry",
      "pentacam",
      "diagnostic",
      "corneal scan",
      "mapping",
    ],
    rationale: "Ocular diagnostics scan (30m, Dr. Manish Bhagat).",
  },
  {
    codes: ["DRY_EYE"],
    keywords: ["dry eye", "tear film", "burning", "gritty", "redness", "meibomian", "itchy"],
    rationale: "Dry eye management & tear film workup (30m).",
  },
  {
    codes: ["FOLLOW_UP_VT", "FOLLOWUP_VT"],
    keywords: ["follow up vt", "follow-up vt", "vt follow up", "therapy follow up"],
    rationale: "Vision Therapy follow-up consultation (15m).",
  },
  {
    codes: ["FOLLOW_UP_CL_MYOPIA", "FOLLOWUP_CL_MYOPIA"],
    keywords: ["follow up cl", "follow-up cl", "myopia follow up", "lens follow up"],
    rationale: "Contact Lens / Myopia follow-up consultation (20m, Dr. Manish Bhagat).",
  },
  {
    codes: ["OUTSTATION_CONSULT"],
    keywords: ["patna", "jamshedpur", "outstation", "camp"],
    rationale: "Outstation monthly camp consultation (45m, Dr. Rajeev Prasad only).",
  },
  {
    codes: ["GENERAL_CONSULT", "GEN_EYE_CONSULT"],
    keywords: ["general", "checkup", "routine", "blurry", "glasses", "eye test", "refraction"],
    rationale: "General eye consultation (30m, all new & walk-in patients).",
  },
];

export class EnquiryService {
  /**
   * Step 5: Suggests appointment types from patient's chief complaint / reason for visit.
   */
  static async suggestAppointmentType(
    clinicId: string,
    input: {
      chiefComplaint: string;
      branchId?: string | null;
      isFollowUp?: boolean;
      isOutstation?: boolean;
    }
  ): Promise<SuggestedAppointmentTypeMatch[]> {
    const activeTypes = await db
      .select()
      .from(appointmentTypes)
      .where(and(eq(appointmentTypes.organizationId, clinicId), eq(appointmentTypes.isActive, true)))
      .orderBy(appointmentTypes.displayOrder, appointmentTypes.name);

    const eligibleTypes = activeTypes.filter((at) => {
      if (
        input.branchId &&
        at.allowedBranchIds.length > 0 &&
        !at.allowedBranchIds.includes(input.branchId)
      ) {
        return false;
      }
      return true;
    });

    const text = (input.chiefComplaint || "").toLowerCase().trim();
    const matches: SuggestedAppointmentTypeMatch[] = [];

    for (const at of eligibleTypes) {
      let score = 0;
      const matchedKeywords: string[] = [];
      let rationale = at.notes || `${at.name} (${at.durationMinutes} min)`;

      if (input.isOutstation && at.code === "OUTSTATION_CONSULT") {
        score += 90;
        matchedKeywords.push("outstation");
      }
      if (input.isFollowUp && at.category === "FOLLOW_UP") {
        score += 45;
        matchedKeywords.push("follow-up");
      }

      for (const rule of TYPE_KEYWORD_RULES) {
        if (rule.codes.includes(at.code)) {
          for (const kw of rule.keywords) {
            if (text.includes(kw)) {
              score += kw.includes(" ") ? 65 : 45;
              matchedKeywords.push(kw);
            }
          }
          if (matchedKeywords.length > 0) {
            rationale = rule.rationale;
          }
        }
      }

      // Also match words from appointment type name
      const nameWords = at.name
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 4);
      for (const w of nameWords) {
        if (text.includes(w) && !matchedKeywords.includes(w)) {
          score += 20;
          matchedKeywords.push(w);
        }
      }

      if (score > 0) {
        matches.push({
          appointmentType: at,
          score,
          matchedKeywords,
          rationale,
        });
      }
    }

    matches.sort((a, b) => b.score - a.score);

    // Fallback to General Eye Consultation if no specialty keyword matched
    if (matches.length === 0) {
      const general =
        eligibleTypes.find(
          (t) => t.code === "GEN_EYE_CONSULT" || t.code === "GENERAL_CONSULT"
        ) ||
        eligibleTypes.find((t) => t.category === "CONSULTATION") ||
        eligibleTypes[0];
      if (general) {
        matches.push({
          appointmentType: general,
          score: 10,
          matchedKeywords: [],
          rationale: "Default initial evaluation: General Eye Consultation (30m).",
        });
      }
    }

    return matches.slice(0, 4);
  }

  /**
   * Step 1: Creates an enquiry ticket for any channel, automatically computing after-hours & callback SLAs
   * and dispatching outbox auto-replies when required by SOP.
   */
  static async createEnquiryTicket(
    clinicId: string,
    input: {
      branchId?: string | null;
      channel: EnquiryTicketEntity["channel"];
      patientId?: string | null;
      patientName: string;
      phone: string;
      preferredAppointmentTypeId?: string | null;
      preferredDoctorId?: string | null;
      preferredDate?: string | null;
      chiefComplaint?: string | null;
      referralSource?: EnquiryTicketEntity["referralSource"];
      referringDoctorName?: string | null;
      isMissedCall?: boolean;
      notes?: string | null;
      now?: Date;
    },
    actor?: { userId: string; role: ClinicRole; userEmail?: string }
  ): Promise<EnquiryTicketEntity> {
    const now = input.now ?? new Date();
    const phoneE164 = normalizePhoneE164(input.phone);
    if (!phoneE164) {
      throw new EnquiryDomainError("Valid mobile number is required.", 400, "INVALID_PHONE");
    }

    if (input.referralSource === "DOCTOR_REFERRAL" && !input.referringDoctorName?.trim()) {
      throw new EnquiryDomainError(
        "Referring Doctor Name is mandatory when Referral Source is Doctor Referral.",
        400,
        "REFERRING_DOCTOR_REQUIRED"
      );
    }

    let branchRow: Branch | null = null;
    if (input.branchId) {
      const [br] = await db
        .select()
        .from(branches)
        .where(and(eq(branches.organizationId, clinicId), eq(branches.id, input.branchId)))
        .limit(1);
      if (!br) {
        throw new EnquiryDomainError("Selected branch does not belong to this clinic.", 400, "INVALID_BRANCH");
      }
      branchRow = br;
    }

    let resolvedPatientId = input.patientId || null;
    if (!resolvedPatientId) {
      const digits = input.phone.replace(/\D/g, "");
      const last10 = digits.length >= 10 ? digits.slice(-10) : digits;
      const [matchedPatient] = await db
        .select({ id: patients.id })
        .from(patients)
        .where(
          and(
            eq(patients.organizationId, clinicId),
            isNull(patients.mergedIntoPatientId),
            or(
              eq(patients.phoneE164, phoneE164),
              eq(patients.phone, digits),
              eq(patients.phone, last10)
            )!
          )
        )
        .limit(1);
      if (matchedPatient) {
        resolvedPatientId = matchedPatient.id;
      }
    }

    const [profile] = await db
      .select({ timezone: clinicProfiles.timezone })
      .from(clinicProfiles)
      .where(eq(clinicProfiles.organizationId, clinicId))
      .limit(1);

    const activeTz = branchRow?.timezone || profile?.timezone || "Asia/Kolkata";
    const todayLocal = getLocalDateString(activeTz, now);
    const upcomingHolidays = await db
      .select({ holidayDate: clinicHolidays.holidayDate })
      .from(clinicHolidays)
      .where(
        and(
          eq(clinicHolidays.organizationId, clinicId),
          eq(clinicHolidays.isActive, true),
          gte(clinicHolidays.holidayDate, todayLocal),
          input.branchId
            ? or(eq(clinicHolidays.branchId, input.branchId), isNull(clinicHolidays.branchId))!
            : isNull(clinicHolidays.branchId)
        )
      );
    const holidaySet = new Set(upcomingHolidays.map((h) => h.holidayDate));

    const { isAfterHours, nextMorningCallbackAt } = evaluateBranchOperatingStatus(
      branchRow,
      now,
      profile?.timezone || "Asia/Kolkata",
      holidaySet
    );

    let slaCallbackDueAt: Date | null = null;
    let initialStatus: EnquiryTicketEntity["status"] = "OPEN";

    if (isAfterHours && input.channel !== "WALK_IN") {
      // SOP Page 8: Phone/WhatsApp enquiry after hours -> Auto-reply immediate; callback by 10:30 AM
      slaCallbackDueAt = nextMorningCallbackAt;
      initialStatus = "CALLBACK_DUE";
    } else if (input.channel === "PHONE_IVR" && input.isMissedCall) {
      // SOP Page 4 & 8: Missed phone/IVR call -> CRM ticket created, callback within 30 min
      slaCallbackDueAt = new Date(now.getTime() + 30 * 60 * 1000);
      initialStatus = "CALLBACK_DUE";
    } else if (
      input.channel === "GOOGLE" ||
      input.channel === "JUSTDIAL" ||
      input.channel === "SOCIAL_MEDIA"
    ) {
      // SOP Page 4: Bot sends booking link; if no action in 2 hrs -> receptionist outbound call
      slaCallbackDueAt = new Date(now.getTime() + 2 * 60 * 60 * 1000);
      initialStatus = "OPEN";
    }

    const ticketNumber = `ENQ-${now.getUTCFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;
    const cleanPhone = input.phone.replace(/\D/g, "").slice(-10);

    return await db.transaction(async (tx) => {
      const [ticket] = await tx
        .insert(enquiryTickets)
        .values({
          organizationId: clinicId,
          branchId: input.branchId || null,
          ticketNumber,
          channel: input.channel,
          patientId: resolvedPatientId,
          patientName: input.patientName.trim(),
          phone: cleanPhone || input.phone.trim(),
          phoneE164,
          preferredAppointmentTypeId: input.preferredAppointmentTypeId || null,
          preferredDoctorId: input.preferredDoctorId || null,
          preferredDate: input.preferredDate || null,
          chiefComplaint: input.chiefComplaint?.trim() || null,
          referralSource: input.referralSource || null,
          referringDoctorName: input.referringDoctorName?.trim() || null,
          status: initialStatus,
          isAfterHours,
          isMissedCall: Boolean(input.isMissedCall),
          slaCallbackDueAt,
          createdByUserId: actor?.userId || null,
          notes: input.notes?.trim() || null,
        })
        .returning();

      if (isAfterHours && input.channel !== "WALK_IN") {
        const [orgRow] = await tx
          .select({ name: organizations.name })
          .from(organizations)
          .where(eq(organizations.id, clinicId))
          .limit(1);
        const clinicLabel = orgRow?.name || "our clinic";

        await enqueueWebhookEvent(tx, {
          organizationId: clinicId,
          eventType: "enquiry.after_hours_auto_reply",
          payload: {
            ticketId: ticket.id,
            ticketNumber: ticket.ticketNumber,
            branchId: ticket.branchId,
            channel: ticket.channel,
            patientName: ticket.patientName,
            recipientPhone: ticket.phoneE164,
            slaCallbackDueAt: slaCallbackDueAt?.toISOString() ?? null,
            message: `Thank you for contacting ${clinicLabel}. Our clinic hours are Mon-Sat 9:30 AM - 7:00 PM. Our desk will call you back by 10:30 AM on the next working day.`,
          },
        });
      } else if (
        input.channel === "GOOGLE" ||
        input.channel === "JUSTDIAL" ||
        input.channel === "SOCIAL_MEDIA"
      ) {
        await enqueueWebhookEvent(tx, {
          organizationId: clinicId,
          eventType: "enquiry.booking_link_sent",
          payload: {
            ticketId: ticket.id,
            ticketNumber: ticket.ticketNumber,
            branchId: ticket.branchId,
            channel: ticket.channel,
            patientName: ticket.patientName,
            recipientPhone: ticket.phoneE164,
            bookingLink: `${env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}/appointments`,
            slaCallbackDueAt: slaCallbackDueAt?.toISOString() ?? null,
          },
        });
      }

      return ticket;
    });
  }

  static async listEnquiryTickets(
    clinicId: string,
    filters: {
      branchId?: string;
      status?: string;
      channel?: string;
      limit?: number;
    } = {}
  ) {
    const conds = [eq(enquiryTickets.organizationId, clinicId)];
    if (filters.branchId && filters.branchId !== "all") {
      conds.push(eq(enquiryTickets.branchId, filters.branchId));
    }
    if (filters.status && filters.status !== "all") {
      conds.push(eq(enquiryTickets.status, filters.status as EnquiryTicketEntity["status"]));
    }
    if (filters.channel && filters.channel !== "all") {
      conds.push(eq(enquiryTickets.channel, filters.channel as EnquiryTicketEntity["channel"]));
    }

    const rows = await db
      .select({
        ticket: enquiryTickets,
        branchName: branches.name,
        branchCode: branches.branchCode,
        appointmentTypeName: appointmentTypes.name,
        doctorName: doctors.fullName,
      })
      .from(enquiryTickets)
      .leftJoin(branches, eq(enquiryTickets.branchId, branches.id))
      .leftJoin(
        appointmentTypes,
        eq(enquiryTickets.preferredAppointmentTypeId, appointmentTypes.id)
      )
      .leftJoin(doctors, eq(enquiryTickets.preferredDoctorId, doctors.id))
      .where(and(...conds))
      .orderBy(desc(enquiryTickets.createdAt))
      .limit(Math.max(1, Math.min(200, filters.limit ?? 100)));

    return rows.map((r) => ({
      ...r.ticket,
      branchName: r.branchName,
      branchCode: r.branchCode,
      appointmentTypeName: r.appointmentTypeName,
      doctorName: r.doctorName,
    }));
  }

  static async updateEnquiryTicket(
    clinicId: string,
    ticketId: string,
    patch: {
      status?: EnquiryTicketEntity["status"];
      branchId?: string | null;
      preferredAppointmentTypeId?: string | null;
      preferredDoctorId?: string | null;
      preferredDate?: string | null;
      chiefComplaint?: string | null;
      markCallbackCompleted?: boolean;
      appointmentId?: string | null;
      waitlistEntryId?: string | null;
      notes?: string | null;
    }
  ): Promise<EnquiryTicketEntity | null> {
    const now = new Date();
    const updateSet: Partial<typeof enquiryTickets.$inferInsert> = {
      updatedAt: now,
    };

    if (patch.status !== undefined) updateSet.status = patch.status;
    if (patch.branchId !== undefined) updateSet.branchId = patch.branchId;
    if (patch.preferredAppointmentTypeId !== undefined) {
      updateSet.preferredAppointmentTypeId = patch.preferredAppointmentTypeId;
    }
    if (patch.preferredDoctorId !== undefined) updateSet.preferredDoctorId = patch.preferredDoctorId;
    if (patch.preferredDate !== undefined) updateSet.preferredDate = patch.preferredDate;
    if (patch.chiefComplaint !== undefined) updateSet.chiefComplaint = patch.chiefComplaint;
    if (patch.appointmentId !== undefined) updateSet.appointmentId = patch.appointmentId;
    if (patch.waitlistEntryId !== undefined) updateSet.waitlistEntryId = patch.waitlistEntryId;
    if (patch.notes !== undefined) updateSet.notes = patch.notes;
    if (patch.markCallbackCompleted) {
      updateSet.callbackCompletedAt = now;
      if (!patch.status) {
        updateSet.status = "IN_PROGRESS";
      }
    }

    const [updated] = await db
      .update(enquiryTickets)
      .set(updateSet)
      .where(and(eq(enquiryTickets.organizationId, clinicId), eq(enquiryTickets.id, ticketId)))
      .returning();

    return updated || null;
  }
}
