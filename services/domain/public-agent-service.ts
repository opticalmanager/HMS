import "server-only";
import { and, asc, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { organizations } from "@/db/schema/organizations";
import { branches, type Branch } from "@/db/schema/branches";
import {
  clinicProfiles,
  type PatientAgentMode,
  type PatientBetaPhoneEntry,
} from "@/db/schema/clinic-profiles";
import { appointmentTypes } from "@/db/schema/appointment-types";
import { appointments } from "@/db/schema/appointments";
import { patients } from "@/db/schema/patients";
import { doctors } from "@/db/schema/doctors";
import { agentAuditLog } from "@/db/schema/audit";
import { BranchService } from "./branch-service";
import { ClinicService } from "./clinic-service";
import { DoctorService, normalizeWhatsappDigits } from "./doctor-service";
import {
  AppointmentDomainService,
  SchedulingRuleError,
  SlotBlockedError,
  SlotConflictError,
  localToUtc,
} from "./appointment-service";
import { getLocalDateString, isValidCalendarDate } from "./schedule-service";
import { PatientDomainError, PatientDomainService } from "./patient-service";
import { normalizePhoneE164 } from "@/lib/phone";
import {
  AgentConflictError,
  AgentForbiddenError,
  AgentInvalidSlotError,
  AgentNotFoundError,
  AgentRateLimitError,
} from "@/lib/agent-auth";

const MAX_ACTIVE_BOOKINGS_PER_PHONE = 3;

export function normalizeBetaPhoneDigits(raw: string | null | undefined): string | null {
  return normalizeWhatsappDigits(raw);
}

export function normalizeBetaPhoneEntries(
  entries: Array<{ phone: string; label?: string | null; addedAt?: string | null }>
): PatientBetaPhoneEntry[] {
  const seen = new Set<string>();
  const out: PatientBetaPhoneEntry[] = [];
  for (const item of entries) {
    const digits = normalizeBetaPhoneDigits(item.phone);
    if (!digits || seen.has(digits)) continue;
    seen.add(digits);
    out.push({
      phone: digits,
      label: item.label?.trim() || null,
      addedAt: item.addedAt || new Date().toISOString(),
    });
  }
  return out;
}

export function resolveBranchMatch(branchList: Branch[], centreInput: string): Branch | null {
  const raw = centreInput.trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();
  const upper = raw.toUpperCase();

  const exactId = branchList.find((b) => b.id === raw);
  if (exactId) return exactId;

  const exactCode = branchList.find((b) => b.branchCode.toUpperCase() === upper);
  if (exactCode) return exactCode;

  const exactCity = branchList.find((b) => b.city.trim().toLowerCase() === lower);
  if (exactCity) return exactCity;

  const normalizedQuery = lower.replace(/[^a-z0-9]+/g, " ").trim();
  const partialMatches = branchList.filter((b) => {
    const haystack = [b.name, b.branchCode, b.city, b.addressLine1, b.addressLine2 ?? ""]
      .join(" ")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ");
    return haystack.includes(normalizedQuery) || normalizedQuery.includes(b.branchCode.toLowerCase());
  });

  if (partialMatches.length === 1) {
    return partialMatches[0];
  }
  // If user says "Delhi" or "New Delhi" and only one branch matches that city/address, return it
  if (partialMatches.length > 1) {
    const primaryMatch = partialMatches.find((b) => b.isPrimary);
    if (primaryMatch) return primaryMatch;
  }

  return null;
}

export function evaluatePatientAgentAccess(params: {
  mode: PatientAgentMode;
  betaPhones: PatientBetaPhoneEntry[];
  senderPhone?: string | null;
}): { allowed: true; normalizedSender: string | null } | { allowed: false; code: string; message: string } {
  if (params.mode === "DISABLED") {
    return {
      allowed: false,
      code: "patient_agent_disabled",
      message: "Patient WhatsApp booking assistant is currently disabled.",
    };
  }

  const normalizedSender = params.senderPhone
    ? normalizeBetaPhoneDigits(params.senderPhone)
    : null;

  if (params.mode === "OPEN") {
    return { allowed: true, normalizedSender };
  }

  // BETA_ALLOWLIST
  if (!normalizedSender) {
    return {
      allowed: false,
      code: "not_in_beta",
      message: "A registered beta WhatsApp phone number is required to access this assistant.",
    };
  }

  const enrolled = params.betaPhones.some((entry) => entry.phone === normalizedSender);
  if (!enrolled) {
    return {
      allowed: false,
      code: "not_in_beta",
      message: "This WhatsApp number is not enrolled in the patient booking beta yet.",
    };
  }

  return { allowed: true, normalizedSender };
}

export class PublicAgentService {
  static async resolveClinic(organizationSlug?: string | null) {
    const slug = organizationSlug?.trim() || "visual-eyez-india";
    const [org] = await db
      .select({
        id: organizations.id,
        name: organizations.name,
        slug: organizations.slug,
        isActive: organizations.isActive,
      })
      .from(organizations)
      .where(and(eq(organizations.slug, slug), eq(organizations.isActive, true)))
      .limit(1);

    if (org) return org;

    if (!organizationSlug?.trim()) {
      const [fallback] = await db
        .select({
          id: organizations.id,
          name: organizations.name,
          slug: organizations.slug,
          isActive: organizations.isActive,
        })
        .from(organizations)
        .where(eq(organizations.isActive, true))
        .orderBy(asc(organizations.createdAt))
        .limit(1);
      if (fallback) return fallback;
    }

    throw new AgentNotFoundError(`Clinic '${slug}' not found or inactive.`);
  }

  static async getPatientBetaConfig(organizationId: string): Promise<{
    mode: PatientAgentMode;
    betaPhones: PatientBetaPhoneEntry[];
  }> {
    await ClinicService.getClinicProfile(organizationId);
    const [row] = await db
      .select({
        mode: clinicProfiles.patientAgentMode,
        betaPhones: clinicProfiles.patientBetaPhones,
      })
      .from(clinicProfiles)
      .where(eq(clinicProfiles.organizationId, organizationId))
      .limit(1);

    const mode: PatientAgentMode =
      row?.mode === "DISABLED" || row?.mode === "OPEN" || row?.mode === "BETA_ALLOWLIST"
        ? row.mode
        : "BETA_ALLOWLIST";
    const betaPhones = Array.isArray(row?.betaPhones) ? row.betaPhones : [];
    return { mode, betaPhones };
  }

  static async updatePatientBetaConfig(
    organizationId: string,
    input: {
      mode: PatientAgentMode;
      betaPhones: Array<{ phone: string; label?: string | null; addedAt?: string | null }>;
    }
  ): Promise<{
    mode: PatientAgentMode;
    betaPhones: PatientBetaPhoneEntry[];
  }> {
    await ClinicService.getClinicProfile(organizationId);
    const normalizedEntries = normalizeBetaPhoneEntries(input.betaPhones);

    const [updated] = await db
      .update(clinicProfiles)
      .set({
        patientAgentMode: input.mode,
        patientBetaPhones: normalizedEntries,
        updatedAt: new Date(),
      })
      .where(eq(clinicProfiles.organizationId, organizationId))
      .returning({
        mode: clinicProfiles.patientAgentMode,
        betaPhones: clinicProfiles.patientBetaPhones,
      });

    return {
      mode: updated?.mode ?? input.mode,
      betaPhones: Array.isArray(updated?.betaPhones) ? updated.betaPhones : normalizedEntries,
    };
  }

  static async assertCallerAccess(params: {
    organizationId: string;
    senderPhone?: string | null;
    requireSenderWhenOpen?: boolean;
  }): Promise<{ mode: PatientAgentMode; normalizedSender: string | null }> {
    const config = await this.getPatientBetaConfig(params.organizationId);
    const check = evaluatePatientAgentAccess({
      mode: config.mode,
      betaPhones: config.betaPhones,
      senderPhone: params.senderPhone,
    });

    if (!check.allowed) {
      throw new AgentForbiddenError(check.message, check.code);
    }

    if (params.requireSenderWhenOpen && !check.normalizedSender) {
      throw new AgentInvalidSlotError("senderPhone is required.");
    }

    return { mode: config.mode, normalizedSender: check.normalizedSender };
  }

  static async syncPatientBetaConfig(params: {
    organizationSlug?: string | null;
    ipAddress: string | null;
    rateLimitPerMinute?: number;
  }) {
    const rateLimit = params.rateLimitPerMinute ?? 10;
    const windowStart = new Date(Date.now() - 60_000);
    const ipFilter = params.ipAddress
      ? eq(agentAuditLog.ipAddress, params.ipAddress)
      : isNull(agentAuditLog.ipAddress);

    const [rateRes] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(agentAuditLog)
      .where(
        and(
          eq(agentAuditLog.action, "patient_beta_sync"),
          gte(agentAuditLog.createdAt, windowStart),
          ipFilter
        )
      );

    if ((rateRes?.count ?? 0) >= rateLimit) {
      throw new AgentRateLimitError(`Rate limit exceeded (${rateLimit} requests/minute).`);
    }

    const org = await this.resolveClinic(params.organizationSlug);
    const config = await this.getPatientBetaConfig(org.id);

    await db.insert(agentAuditLog).values({
      organizationId: org.id,
      doctorId: null,
      action: "patient_beta_sync",
      payloadJson: { mode: config.mode, count: config.betaPhones.length },
      ipAddress: params.ipAddress,
    });

    return {
      generatedAt: new Date().toISOString(),
      organizationId: org.id,
      organizationSlug: org.slug,
      organizationName: org.name,
      mode: config.mode,
      betaPhones: config.betaPhones,
      allowedPhones: config.betaPhones.map((p) => p.phone),
    };
  }

  static async getPublicCatalog(params: {
    organizationSlug?: string | null;
    senderPhone?: string | null;
  }) {
    const org = await this.resolveClinic(params.organizationSlug);
    const config = await this.getPatientBetaConfig(org.id);

    if (params.senderPhone !== undefined || config.mode === "DISABLED") {
      const check = evaluatePatientAgentAccess({
        mode: config.mode,
        betaPhones: config.betaPhones,
        senderPhone: params.senderPhone,
      });
      if (!check.allowed) {
        throw new AgentForbiddenError(check.message, check.code);
      }
    }

    const [branchList, docsWithAssignments, appTypes, profile] = await Promise.all([
      BranchService.listBranches(org.id, { isActiveOnly: true }),
      DoctorService.listDoctorsWithAssignments(org.id, { isActiveOnly: true }),
      db
        .select({
          id: appointmentTypes.id,
          code: appointmentTypes.code,
          name: appointmentTypes.name,
          category: appointmentTypes.category,
          durationMinutes: appointmentTypes.durationMinutes,
          requiresDoctorApproval: appointmentTypes.requiresDoctorApproval,
        })
        .from(appointmentTypes)
        .where(and(eq(appointmentTypes.organizationId, org.id), eq(appointmentTypes.isActive, true)))
        .orderBy(asc(appointmentTypes.name)),
      ClinicService.getClinicProfile(org.id),
    ]);

    const branchCodeById = new Map(branchList.map((b) => [b.id, b.branchCode]));

    return {
      clinic: {
        organizationId: org.id,
        name: org.name,
        slug: org.slug,
        timezone: profile.timezone,
        patientAgentMode: config.mode,
      },
      centres: branchList.map((b) => ({
        branchId: b.id,
        branchCode: b.branchCode,
        name: b.name,
        branchType: b.branchType,
        isPrimary: b.isPrimary,
        addressLine1: b.addressLine1,
        addressLine2: b.addressLine2,
        city: b.city,
        pincode: b.pincode,
        phone: b.phone,
        whatsappNumber: b.wabaPhoneNumber || b.phone,
        operatingHours: b.operatingHoursJson,
      })),
      doctors: docsWithAssignments.map((d) => {
        const activeCodes = d.branchAssignments
          .filter((a) => a.isActive && a.assignmentMode !== "UNAVAILABLE")
          .map((a) => branchCodeById.get(a.branchId))
          .filter((code): code is string => Boolean(code));
        if (activeCodes.length === 0 && d.primaryBranchId) {
          const primaryCode = branchCodeById.get(d.primaryBranchId);
          if (primaryCode) activeCodes.push(primaryCode);
        }
        return {
          doctorId: d.id,
          fullName: d.fullName,
          roleTitle: d.roleTitle,
          specialty: d.specialty,
          consultationFee: d.consultationFee,
          isVisitingConsultant: d.isVisitingConsultant,
          centreCodes: Array.from(new Set(activeCodes)),
        };
      }),
      appointmentTypes: appTypes,
    };
  }

  static async getPublicSlots(params: {
    organizationSlug?: string | null;
    senderPhone?: string | null;
    centre: string;
    date?: string | null;
    doctorId?: string | null;
    doctorName?: string | null;
    appointmentTypeId?: string | null;
    ipAddress?: string | null;
  }) {
    const org = await this.resolveClinic(params.organizationSlug);
    const access = await this.assertCallerAccess({
      organizationId: org.id,
      senderPhone: params.senderPhone,
    });

    const branchList = await BranchService.listBranches(org.id, { isActiveOnly: true });
    const branch = resolveBranchMatch(branchList, params.centre);
    if (!branch) {
      const availableCentres = branchList.map((b) => `${b.name} (${b.branchCode})`).join(", ");
      throw new AgentNotFoundError(
        `Centre '${params.centre}' not found. Available centres: ${availableCentres}.`
      );
    }

    const profile = await ClinicService.getClinicProfile(org.id);
    const timeZone = branch.timezone || profile.timezone || "Asia/Kolkata";
    const now = new Date();
    const dateStr = params.date?.trim() || getLocalDateString(timeZone, now);
    if (!isValidCalendarDate(dateStr)) {
      throw new AgentInvalidSlotError("date must be a valid YYYY-MM-DD calendar date.");
    }

    const allDocs = await DoctorService.listDoctorsWithAssignments(org.id, { isActiveOnly: true });
    let eligibleDocs = allDocs.filter((doc) => {
      const branchAssign = doc.branchAssignments.find((a) => a.branchId === branch.id);
      if (branchAssign) {
        return branchAssign.isActive && branchAssign.assignmentMode !== "UNAVAILABLE";
      }
      return doc.primaryBranchId === branch.id;
    });

    if (params.doctorId?.trim()) {
      eligibleDocs = eligibleDocs.filter((d) => d.id === params.doctorId!.trim());
    } else if (params.doctorName?.trim()) {
      const q = params.doctorName.trim().toLowerCase();
      eligibleDocs = eligibleDocs.filter((d) => d.fullName.toLowerCase().includes(q));
    }

    const slotResults = await Promise.all(
      eligibleDocs.map(async (doc) => {
        const res = await AppointmentDomainService.getAvailableSlotsWithContext({
          organizationId: org.id,
          doctorId: doc.id,
          date: dateStr,
          branchId: branch.id,
          appointmentTypeId: params.appointmentTypeId ?? null,
          maxSlots: 40,
          filterPastSlots: true,
          enforceAdvanceNotice: true,
          now,
        });

        return {
          doctorId: doc.id,
          fullName: doc.fullName,
          roleTitle: doc.roleTitle,
          specialty: doc.specialty,
          consultationFee: doc.consultationFee,
          available: res.slots.length > 0,
          slotCount: res.slots.length,
          unavailableCode: res.unavailableCode ?? null,
          unavailableReason: res.unavailableReason ?? null,
          availableSlots: res.slots.map((s) => ({
            time: s.timeSlot,
            localDisplay: s.localDisplay,
            durationMinutes: s.durationMinutes,
          })),
        };
      })
    );

    await db.insert(agentAuditLog).values({
      organizationId: org.id,
      doctorId: null,
      action: "PUBLIC_GET_SLOTS",
      payloadJson: {
        branchCode: branch.branchCode,
        date: dateStr,
        senderPhone: access.normalizedSender,
        doctorCount: slotResults.length,
      },
      ipAddress: params.ipAddress ?? null,
    });

    return {
      date: dateStr,
      centre: {
        branchId: branch.id,
        branchCode: branch.branchCode,
        name: branch.name,
        city: branch.city,
        addressLine1: branch.addressLine1,
        phone: branch.phone,
        timezone: timeZone,
      },
      doctors: slotResults,
    };
  }

  static async createPublicAppointment(params: {
    organizationSlug?: string | null;
    senderPhone?: string | null;
    patientName: string;
    patientPhone: string;
    centre: string;
    doctorId?: string | null;
    doctorName?: string | null;
    date: string;
    time: string;
    appointmentTypeId?: string | null;
    notes?: string | null;
    ipAddress?: string | null;
  }) {
    const org = await this.resolveClinic(params.organizationSlug);
    const access = await this.assertCallerAccess({
      organizationId: org.id,
      senderPhone: params.senderPhone,
      requireSenderWhenOpen: true,
    });

    if (!isValidCalendarDate(params.date)) {
      throw new AgentInvalidSlotError("date must be a valid YYYY-MM-DD date.");
    }
    if (!/^\d{2}:\d{2}$/.test(params.time)) {
      throw new AgentInvalidSlotError("time must be in HH:mm 24-hour format (e.g. 11:30).");
    }

    const normalizedPatientPhone = normalizePhoneE164(params.patientPhone);
    if (!normalizedPatientPhone) {
      throw new AgentInvalidSlotError(
        "patientPhone must be a valid 10-digit Indian or E.164 mobile number."
      );
    }

    const branchList = await BranchService.listBranches(org.id, { isActiveOnly: true });
    const branch = resolveBranchMatch(branchList, params.centre);
    if (!branch) {
      const availableCentres = branchList.map((b) => `${b.name} (${b.branchCode})`).join(", ");
      throw new AgentNotFoundError(
        `Centre '${params.centre}' not found. Available centres: ${availableCentres}.`
      );
    }

    const allDocs = await DoctorService.listDoctorsWithAssignments(org.id, { isActiveOnly: true });
    const eligibleDocs = allDocs.filter((doc) => {
      const branchAssign = doc.branchAssignments.find((a) => a.branchId === branch.id);
      if (branchAssign) {
        return branchAssign.isActive && branchAssign.assignmentMode !== "UNAVAILABLE";
      }
      return doc.primaryBranchId === branch.id;
    });

    let targetDoctor = params.doctorId?.trim()
      ? eligibleDocs.find((d) => d.id === params.doctorId!.trim())
      : undefined;

    if (!targetDoctor && params.doctorName?.trim()) {
      const q = params.doctorName.trim().toLowerCase();
      const matches = eligibleDocs.filter((d) => d.fullName.toLowerCase().includes(q));
      if (matches.length === 1) {
        targetDoctor = matches[0];
      } else if (matches.length > 1) {
        throw new AgentInvalidSlotError(
          `Multiple doctors match '${params.doctorName}' at ${branch.name}: ${matches.map((m) => m.fullName).join(", ")}. Please specify the exact doctor.`
        );
      }
    }

    if (!targetDoctor) {
      throw new AgentNotFoundError(
        `Selected doctor was not found or is not available at ${branch.name}.`
      );
    }

    // Anti-spam limit: cap active upcoming bookings per phone
    const phoneCandidates = Array.from(
      new Set(
        [
          normalizedPatientPhone,
          access.normalizedSender ? normalizePhoneE164(access.normalizedSender) : null,
        ].filter((p): p is string => Boolean(p))
      )
    );
    const profile = await ClinicService.getClinicProfile(org.id);
    const timeZone = branch.timezone || profile.timezone || "Asia/Kolkata";
    const now = new Date();
    const clinicToday = getLocalDateString(timeZone, now);

    const matchingPatients = await db
      .select({ id: patients.id })
      .from(patients)
      .where(
        and(
          eq(patients.organizationId, org.id),
          inArray(patients.phoneE164, phoneCandidates)
        )
      );

    if (matchingPatients.length > 0) {
      const [activeCountRow] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(appointments)
        .where(
          and(
            eq(appointments.organizationId, org.id),
            inArray(
              appointments.patientId,
              matchingPatients.map((p) => p.id)
            ),
            gte(appointments.appointmentDate, clinicToday),
            inArray(appointments.status, [
              "pending_approval",
              "scheduled",
              "arrived",
              "in_consultation",
            ])
          )
        );
      if ((activeCountRow?.count ?? 0) >= MAX_ACTIVE_BOOKINGS_PER_PHONE) {
        throw new AgentRateLimitError(
          `Maximum of ${MAX_ACTIVE_BOOKINGS_PER_PHONE} active upcoming appointments allowed per phone number. Please contact the clinic front desk to modify existing bookings.`
        );
      }
    }

    const slotCheck = await AppointmentDomainService.getAvailableSlotsWithContext({
      organizationId: org.id,
      doctorId: targetDoctor.id,
      date: params.date,
      branchId: branch.id,
      appointmentTypeId: params.appointmentTypeId ?? null,
      maxSlots: 50,
      filterPastSlots: true,
      enforceAdvanceNotice: true,
      now,
    });

    const chosenSlot = slotCheck.slots.find((s) => s.timeSlot === params.time);
    if (!chosenSlot) {
      if (slotCheck.unavailableReason) {
        throw new AgentInvalidSlotError(slotCheck.unavailableReason);
      }
      throw new AgentConflictError(
        `Slot ${params.time} on ${params.date} is not available for ${targetDoctor.fullName} at ${branch.name}.`
      );
    }

    let patientId: string;
    let resolvedPatientName: string;
    try {
      const intake = await PatientDomainService.intakePatient(org.id, {
        fullName: params.patientName.trim(),
        phone: normalizedPatientPhone,
        gender: "other",
        branchId: branch.id,
        referralSource: "WHATSAPP",
        communicationConsent: true,
        source: "whatsapp_public_agent",
        onDuplicate: "RETURN_EXISTING",
        now,
      });
      patientId = intake.patient.id;
      resolvedPatientName = intake.patient.fullName;
    } catch (err) {
      if (err instanceof PatientDomainError) {
        throw new AgentInvalidSlotError(err.message);
      }
      throw err;
    }

    const slotStart = localToUtc(params.date, params.time, timeZone);

    try {
      const { appointment } = await AppointmentDomainService.createAppointment(org.id, {
        patientId,
        doctorId: targetDoctor.id,
        branchId: branch.id,
        department: targetDoctor.specialty,
        appointmentTypeId: params.appointmentTypeId ?? null,
        appointmentDate: params.date,
        timeSlot: params.time,
        slotStart,
        source: "WHATSAPP",
        bookingChannel: "WHATSAPP",
        chiefComplaints: params.notes?.trim() || null,
        communicationConsent: true,
        enforceAdvanceNotice: true,
        now,
      });

      await db.insert(agentAuditLog).values({
        organizationId: org.id,
        doctorId: targetDoctor.id,
        action: "PUBLIC_CREATE_APPOINTMENT",
        payloadJson: {
          appointmentId: appointment.id,
          branchCode: branch.branchCode,
          date: appointment.appointmentDate,
          time: appointment.timeSlot,
          tokenNumber: appointment.tokenNumber,
          senderPhone: access.normalizedSender,
        },
        ipAddress: params.ipAddress ?? null,
      });

      return {
        ok: true,
        appointmentId: appointment.id,
        status: appointment.status,
        approvalStatus: appointment.approvalStatus,
        tokenNumber: appointment.tokenNumber,
        date: appointment.appointmentDate,
        time: appointment.timeSlot,
        localDisplay: chosenSlot.localDisplay,
        centre: branch.name,
        branchCode: branch.branchCode,
        doctorId: targetDoctor.id,
        doctorName: targetDoctor.fullName,
        patientName: resolvedPatientName,
      };
    } catch (err) {
      if (err instanceof SlotConflictError) {
        throw new AgentConflictError(`${params.time} is already booked.`);
      }
      if (err instanceof SlotBlockedError || err instanceof SchedulingRuleError) {
        throw new AgentInvalidSlotError(err.message);
      }
      throw err;
    }
  }

  static async listPatientAppointments(params: {
    organizationSlug?: string | null;
    senderPhone: string;
  }) {
    const org = await this.resolveClinic(params.organizationSlug);
    const access = await this.assertCallerAccess({
      organizationId: org.id,
      senderPhone: params.senderPhone,
      requireSenderWhenOpen: true,
    });

    const normalizedE164 = normalizePhoneE164(access.normalizedSender!);
    if (!normalizedE164) {
      throw new AgentInvalidSlotError("senderPhone must be a valid mobile number.");
    }

    const matchingPatients = await db
      .select({ id: patients.id, fullName: patients.fullName })
      .from(patients)
      .where(
        and(
          eq(patients.organizationId, org.id),
          or(
            eq(patients.phoneE164, normalizedE164),
            eq(patients.phone, normalizedE164.slice(-10))
          )!
        )
      );

    if (matchingPatients.length === 0) {
      return { count: 0, appointments: [] };
    }

    const profile = await ClinicService.getClinicProfile(org.id);
    const clinicToday = getLocalDateString(profile.timezone || "Asia/Kolkata", new Date());

    const rows = await db
      .select({
        appointmentId: appointments.id,
        date: appointments.appointmentDate,
        time: appointments.timeSlot,
        status: appointments.status,
        approvalStatus: appointments.approvalStatus,
        tokenNumber: appointments.tokenNumber,
        doctorName: doctors.fullName,
        centreName: branches.name,
        branchCode: branches.branchCode,
      })
      .from(appointments)
      .leftJoin(doctors, eq(appointments.doctorId, doctors.id))
      .leftJoin(branches, eq(appointments.branchId, branches.id))
      .where(
        and(
          eq(appointments.organizationId, org.id),
          inArray(
            appointments.patientId,
            matchingPatients.map((p) => p.id)
          ),
          gte(appointments.appointmentDate, clinicToday),
          inArray(appointments.status, [
            "pending_approval",
            "scheduled",
            "arrived",
            "in_consultation",
          ])
        )
      )
      .orderBy(asc(appointments.appointmentDate), asc(appointments.timeSlot));

    return {
      count: rows.length,
      appointments: rows,
    };
  }
}
