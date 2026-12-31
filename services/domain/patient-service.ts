import "server-only";
import { eq, and, or, desc, gte, isNull, ne, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { patients, type PatientEntity } from "@/db/schema/patients";
import { appointments, appointmentReschedules } from "@/db/schema/appointments";
import { doctors } from "@/db/schema/doctors";
import { branches } from "@/db/schema/branches";
import { appointmentTypes } from "@/db/schema/appointment-types";
import { opdConsultations } from "@/db/schema/clinical";
import { prescriptions } from "@/db/schema/prescriptions";
import { invoices, payments } from "@/db/schema/billing";
import { patientDocuments } from "@/db/schema/patient-documents";
import { waitlistEntries } from "@/db/schema/waitlist";
import { enquiryTickets } from "@/db/schema/enquiry-tickets";
import { auditLogs } from "@/db/schema/audit";
import { normalizePhoneE164 } from "@/lib/phone";
import { generateUniqueMrdNumber } from "@/lib/mrd";
import { clinicRoles, type ClinicRole } from "@/lib/auth-permissions";

export type AgeGroup = "PAEDIATRIC" | "ADULT" | "SENIOR";

export interface PreviousVisitSummary {
  totalVisits: number;
  lastAppointmentId: string | null;
  lastVisitDate: string | null;
  lastTimeSlot: string | null;
  lastBranchName: string | null;
  lastBranchCode: string | null;
  lastDoctorName: string | null;
  lastAppointmentTypeName: string | null;
  lastChiefComplaints: string | null;
  lastDiagnosis: string | null;
  lastAdvice: string | null;
  lastFollowUpDate: string | null;
  rescheduleCount90d: number;
  isFrequentRescheduler: boolean;
}

export interface PatientLookupResult {
  isReturning: boolean;
  patient: PatientEntity | null;
  ageGroup: AgeGroup | null;
  previousVisitSummary: PreviousVisitSummary | null;
  potentialDuplicates: PatientEntity[];
  duplicateAlert: {
    triggered: boolean;
    reason: string | null;
    matchCount: number;
    exactNameMatch?: boolean;
  };
}

export class PatientDomainError extends Error {
  code: string;
  status: number;
  existingPatient?: PatientEntity | null;
  previousVisitSummary?: PreviousVisitSummary | null;
  mergeAlert?: boolean;

  constructor(
    message: string,
    status = 400,
    code = "PATIENT_VALIDATION_ERROR",
    extra?: {
      existingPatient?: PatientEntity | null;
      previousVisitSummary?: PreviousVisitSummary | null;
      mergeAlert?: boolean;
    }
  ) {
    super(message);
    this.name = "PatientDomainError";
    this.status = status;
    this.code = code;
    this.existingPatient = extra?.existingPatient ?? null;
    this.previousVisitSummary = extra?.previousVisitSummary ?? null;
    this.mergeAlert = extra?.mergeAlert ?? false;
  }
}

export function classifyAgeGroup(input: {
  dateOfBirth?: string | null;
  age?: number | null;
  now?: Date;
}): { age: number | null; ageGroup: AgeGroup | null } {
  let resolvedAge: number | null =
    typeof input.age === "number" && Number.isFinite(input.age) && input.age >= 0
      ? Math.floor(input.age)
      : null;

  if (input.dateOfBirth && /^\d{4}-\d{2}-\d{2}$/.test(input.dateOfBirth)) {
    const [y, m, d] = input.dateOfBirth.split("-").map(Number);
    const ref = input.now ?? new Date();
    let computed = ref.getUTCFullYear() - y;
    const monthDiff = ref.getUTCMonth() + 1 - m;
    if (monthDiff < 0 || (monthDiff === 0 && ref.getUTCDate() < d)) {
      computed--;
    }
    if (computed >= 0 && computed <= 130) {
      resolvedAge = computed;
    }
  }

  if (resolvedAge === null) {
    return { age: null, ageGroup: null };
  }

  if (resolvedAge < 18) {
    return { age: resolvedAge, ageGroup: "PAEDIATRIC" };
  }
  if (resolvedAge >= 60) {
    return { age: resolvedAge, ageGroup: "SENIOR" };
  }
  return { age: resolvedAge, ageGroup: "ADULT" };
}

export class PatientDomainService {
  static async getPreviousVisitSummary(
    clinicId: string,
    patientId: string,
    now = new Date()
  ): Promise<PreviousVisitSummary> {
    const [patientRow] = await db
      .select({
        isFrequentRescheduler: patients.isFrequentRescheduler,
        rescheduleCount90d: patients.rescheduleCount90d,
      })
      .from(patients)
      .where(and(eq(patients.organizationId, clinicId), eq(patients.id, patientId)))
      .limit(1);

    const recentApts = await db
      .select({
        id: appointments.id,
        appointmentDate: appointments.appointmentDate,
        timeSlot: appointments.timeSlot,
        status: appointments.status,
        chiefComplaints: appointments.chiefComplaints,
        diagnosisSummary: appointments.diagnosisSummary,
        treatmentPlan: appointments.treatmentPlan,
        recommendedFollowUpDate: appointments.recommendedFollowUpDate,
        branchName: branches.name,
        branchCode: branches.branchCode,
        doctorName: doctors.fullName,
        appointmentTypeName: appointmentTypes.name,
      })
      .from(appointments)
      .leftJoin(branches, eq(appointments.branchId, branches.id))
      .leftJoin(doctors, eq(appointments.doctorId, doctors.id))
      .leftJoin(appointmentTypes, eq(appointments.appointmentTypeId, appointmentTypes.id))
      .where(
        and(
          eq(appointments.organizationId, clinicId),
          eq(appointments.patientId, patientId),
          ne(appointments.status, "cancelled")
        )
      )
      .orderBy(desc(appointments.appointmentDate), desc(appointments.createdAt))
      .limit(20);

    const [latestConsult] = await db
      .select({
        diagnoses: opdConsultations.diagnoses,
        advice: opdConsultations.advice,
        followUpDate: opdConsultations.followUpDate,
      })
      .from(opdConsultations)
      .where(
        and(
          eq(opdConsultations.organizationId, clinicId),
          eq(opdConsultations.patientId, patientId)
        )
      )
      .orderBy(desc(opdConsultations.consultationDate), desc(opdConsultations.createdAt))
      .limit(1);

    const ninetyDaysAgo = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
    const reschedules90dRows = await db
      .select({ id: appointmentReschedules.id })
      .from(appointmentReschedules)
      .where(
        and(
          eq(appointmentReschedules.organizationId, clinicId),
          eq(appointmentReschedules.patientId, patientId),
          gte(appointmentReschedules.createdAt, ninetyDaysAgo)
        )
      );

    const rescheduleCount90d = Math.max(
      reschedules90dRows.length,
      patientRow?.rescheduleCount90d ?? 0
    );
    const isFrequentRescheduler =
      Boolean(patientRow?.isFrequentRescheduler) || rescheduleCount90d >= 3;

    const latestApt = recentApts[0] ?? null;
    const consultDiagStr =
      latestConsult && Array.isArray(latestConsult.diagnoses) && latestConsult.diagnoses.length > 0
        ? latestConsult.diagnoses
            .map((d) => (d.description ? `${d.icdCode ? `[${d.icdCode}] ` : ""}${d.description}` : ""))
            .filter(Boolean)
            .join("; ")
        : null;

    return {
      totalVisits: recentApts.length,
      lastAppointmentId: latestApt?.id ?? null,
      lastVisitDate: latestApt?.appointmentDate ?? null,
      lastTimeSlot: latestApt?.timeSlot ?? null,
      lastBranchName: latestApt?.branchName ?? null,
      lastBranchCode: latestApt?.branchCode ?? null,
      lastDoctorName: latestApt?.doctorName ?? null,
      lastAppointmentTypeName: latestApt?.appointmentTypeName ?? null,
      lastChiefComplaints: latestApt?.chiefComplaints ?? null,
      lastDiagnosis: latestApt?.diagnosisSummary || consultDiagStr || null,
      lastAdvice: latestApt?.treatmentPlan || latestConsult?.advice || null,
      lastFollowUpDate:
        latestApt?.recommendedFollowUpDate || latestConsult?.followUpDate || null,
      rescheduleCount90d,
      isFrequentRescheduler,
    };
  }

  /**
   * Step 2: Mobile number duplicate check & returning patient auto-pull.
   */
  static async lookupOrIdentifyPatient(
    clinicId: string,
    input: {
      phone: string;
      fullName?: string | null;
      dateOfBirth?: string | null;
      now?: Date;
    }
  ): Promise<PatientLookupResult> {
    const phoneE164 = normalizePhoneE164(input.phone);
    const digits = input.phone.replace(/\D/g, "");
    const last10 = digits.length >= 10 ? digits.slice(-10) : digits;

    const matchConditions = [];
    if (phoneE164) {
      matchConditions.push(eq(patients.phoneE164, phoneE164));
    }
    if (digits) {
      matchConditions.push(eq(patients.phone, digits));
    }
    if (last10 && last10.length === 10) {
      matchConditions.push(eq(patients.phone, last10));
    }

    const phoneMatches =
      matchConditions.length > 0
        ? await db
            .select()
            .from(patients)
            .where(
              and(
                eq(patients.organizationId, clinicId),
                isNull(patients.mergedIntoPatientId),
                or(...matchConditions)!
              )
            )
            .orderBy(desc(patients.updatedAt))
        : [];

    // Secondary potential duplicate check: exact lowercase name + DOB
    let nameDobMatches: PatientEntity[] = [];
    if (input.fullName && input.dateOfBirth && /^\d{4}-\d{2}-\d{2}$/.test(input.dateOfBirth)) {
      const normalizedName = input.fullName.trim().toLowerCase();
      const existingIds = new Set(phoneMatches.map((p) => p.id));
      const candidates = await db
        .select()
        .from(patients)
        .where(
          and(
            eq(patients.organizationId, clinicId),
            isNull(patients.mergedIntoPatientId),
            eq(patients.dateOfBirth, input.dateOfBirth),
            sql`lower(trim(${patients.fullName})) = ${normalizedName}`
          )
        );
      nameDobMatches = candidates.filter((c) => !existingIds.has(c.id));
    }

    const allPotential = [...phoneMatches, ...nameDobMatches];
    const normalizedInputName = input.fullName?.trim().toLowerCase() || "";
    const exactNameMatchRow = normalizedInputName
      ? phoneMatches.find((p) => p.fullName.trim().toLowerCase() === normalizedInputName) || null
      : null;
    const primary = exactNameMatchRow || phoneMatches[0] || nameDobMatches[0] || null;

    if (!primary) {
      return {
        isReturning: false,
        patient: null,
        ageGroup: null,
        previousVisitSummary: null,
        potentialDuplicates: [],
        duplicateAlert: {
          triggered: false,
          reason: null,
          matchCount: 0,
          exactNameMatch: false,
        },
      };
    }

    const { ageGroup } = classifyAgeGroup({
      dateOfBirth: primary.dateOfBirth,
      age: primary.age,
      now: input.now,
    });
    const summary = await this.getPreviousVisitSummary(clinicId, primary.id, input.now);

    const hasMultiple = allPotential.length > 1;
    const nameDiffers =
      Boolean(normalizedInputName) &&
      primary.fullName.trim().toLowerCase() !== normalizedInputName;

    return {
      isReturning: true,
      patient: primary,
      ageGroup: (primary.ageGroup as AgeGroup | null) ?? ageGroup,
      previousVisitSummary: summary,
      potentialDuplicates: allPotential,
      duplicateAlert: {
        triggered: hasMultiple || nameDiffers,
        reason: hasMultiple
          ? `Mobile number ${phoneE164 || digits} is shared across ${allPotential.length} registered patients.`
          : nameDiffers
          ? `Mobile number ${phoneE164 || digits} is already registered to "${primary.fullName}".`
          : null,
        matchCount: allPotential.length,
        exactNameMatch: Boolean(exactNameMatchRow),
      },
    };
  }

  /**
   * Registers or returns an existing patient with full SOP Step 2 / Page 6 enforcement:
   * - E.164 mobile duplicate check & merge alert
   * - Age band classification (PAEDIATRIC / ADULT / SENIOR)
   * - Conditional Referring Doctor Name when referralSource = DOCTOR_REFERRAL
   * - Mandatory Communication Consent when requireConsent = true
   */
  static async intakePatient(
    clinicId: string,
    input: {
      fullName: string;
      gender: "male" | "female" | "other";
      phone: string;
      branchId?: string | null;
      uhid?: string;
      dateOfBirth?: string | null;
      age?: number | null;
      email?: string | null;
      address?: string | null;
      permanentAddress?: string | null;
      city?: string | null;
      pincode?: string | null;
      bloodGroup?: "A+" | "A-" | "B+" | "B-" | "AB+" | "AB-" | "O+" | "O-" | null;
      emergencyContactName?: string | null;
      emergencyContactPhone?: string | null;
      emergencyContactRelation?: string | null;
      abhaId?: string | null;
      allergies?: string[];
      chronicConditions?: string[];
      referralSource?:
        | "WALK_IN"
        | "WHATSAPP"
        | "PHONE"
        | "WEBSITE"
        | "GOOGLE"
        | "JUSTDIAL"
        | "DOCTOR_REFERRAL"
        | "SOCIAL_MEDIA"
        | null;
      referringDoctorName?: string | null;
      referringClinicName?: string | null;
      specialRequirements?: string | null;
      communicationConsent?: boolean;
      requireConsent?: boolean;
      source?: string;
      onDuplicate?: "RETURN_EXISTING" | "REJECT_WITH_MERGE_ALERT" | "CREATE_NEW_WITH_SHARED_PHONE";
      now?: Date;
    },
    actor?: { userId: string; role: ClinicRole; userEmail?: string }
  ): Promise<{
    patient: PatientEntity;
    isExisting: boolean;
    isReturning: boolean;
    ageGroup: AgeGroup | null;
    previousVisitSummary: PreviousVisitSummary | null;
    duplicateAlert: { triggered: boolean; reason: string | null; matchCount: number };
  }> {
    const now = input.now ?? new Date();
    const phoneE164 = normalizePhoneE164(input.phone);
    if (!phoneE164) {
      throw new PatientDomainError(
        "Valid 10-digit Indian or E.164 mobile number is required.",
        400,
        "INVALID_PHONE"
      );
    }

    if (input.referralSource === "DOCTOR_REFERRAL" && !input.referringDoctorName?.trim()) {
      throw new PatientDomainError(
        "Referring Doctor Name is mandatory when Referral Source is Doctor Referral.",
        400,
        "REFERRING_DOCTOR_REQUIRED"
      );
    }

    if (input.requireConsent && input.communicationConsent !== true) {
      throw new PatientDomainError(
        "Patient WhatsApp/SMS/Email communication consent is required before confirming intake.",
        400,
        "COMMUNICATION_CONSENT_REQUIRED"
      );
    }

    const digits = input.phone.replace(/\D/g, "");
    const cleanPhone = digits.length >= 10 ? digits.slice(-10) : digits;

    // 1. Duplicate check by normalized phone / name+DOB
    const lookup = await this.lookupOrIdentifyPatient(clinicId, {
      phone: phoneE164,
      fullName: input.fullName,
      dateOfBirth: input.dateOfBirth,
      now,
    });

    if (lookup.isReturning && lookup.patient) {
      if (input.onDuplicate === "CREATE_NEW_WITH_SHARED_PHONE") {
        const normalizedTargetName = input.fullName.trim().toLowerCase();
        const sameNameExisting = lookup.potentialDuplicates.find(
          (p) => p.fullName.trim().toLowerCase() === normalizedTargetName
        );
        if (sameNameExisting) {
          throw new PatientDomainError(
            `A patient named "${sameNameExisting.fullName}" (${sameNameExisting.uhid}) is already registered with ${phoneE164}. Please select the existing record or enter a different full name.`,
            409,
            "DUPLICATE_SAME_NAME_PHONE",
            {
              existingPatient: sameNameExisting,
              previousVisitSummary: lookup.previousVisitSummary,
              mergeAlert: true,
            }
          );
        }
        // Allowed: different family member / person sharing the same mobile number -> proceed to insert new patient
      } else if (input.onDuplicate === "REJECT_WITH_MERGE_ALERT") {
        throw new PatientDomainError(
          `Duplicate patient detected: ${lookup.patient.fullName} (${lookup.patient.uhid}) already uses ${phoneE164}. Confirm returning patient or merge records.`,
          409,
          "DUPLICATE_PATIENT_ALERT",
          {
            existingPatient: lookup.patient,
            previousVisitSummary: lookup.previousVisitSummary,
            mergeAlert: true,
          }
        );
      } else {
        // RETURN_EXISTING: Update consent / referral / special requirements if explicitly provided
        const patchValues: Partial<typeof patients.$inferInsert> = {};
        if (input.communicationConsent === true && lookup.patient.communicationConsent !== true) {
          patchValues.communicationConsent = true;
          patchValues.communicationConsentAt = now;
        }
        if (input.specialRequirements !== undefined && input.specialRequirements !== null) {
          patchValues.specialRequirements = input.specialRequirements.trim() || null;
        }
        if (input.referralSource && !lookup.patient.referralSource) {
          patchValues.referralSource = input.referralSource;
          patchValues.referringDoctorName = input.referringDoctorName?.trim() || null;
        }
        if (input.address !== undefined && input.address !== null && input.address.trim() !== "") {
          patchValues.address = input.address.trim();
        }
        if (input.permanentAddress !== undefined) {
          patchValues.permanentAddress = input.permanentAddress?.trim() || null;
        }

        let returnedPatient = lookup.patient;
        if (Object.keys(patchValues).length > 0) {
          const [updated] = await db
            .update(patients)
            .set({ ...patchValues, updatedAt: now })
            .where(and(eq(patients.organizationId, clinicId), eq(patients.id, lookup.patient.id)))
            .returning();
          if (updated) returnedPatient = updated;
        }

        return {
          patient: returnedPatient,
          isExisting: true,
          isReturning: true,
          ageGroup: lookup.ageGroup,
          previousVisitSummary: lookup.previousVisitSummary,
          duplicateAlert: {
            triggered: true,
            reason:
              lookup.duplicateAlert.reason ||
              `Returning patient identified (${returnedPatient.uhid}). Verbally confirm Name, DOB, Gender, and Previous Visit Summary.`,
            matchCount: lookup.potentialDuplicates.length,
          },
        };
      }
    }

    // 2. Compute age & ageGroup classification
    const { age: resolvedAge, ageGroup } = classifyAgeGroup({
      dateOfBirth: input.dateOfBirth || null,
      age: input.age ?? null,
      now,
    });

    const rawExplicit = input.uhid?.trim() || "";
    const explicitUhid =
      rawExplicit && !/^UHID/i.test(rawExplicit) ? rawExplicit : null;

    let created: PatientEntity | null = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const uhid =
        explicitUhid ||
        (await generateUniqueMrdNumber(db, clinicId, {
          branchId: input.branchId || null,
          dateOrYear: now,
        }));

      try {
        const [inserted] = await db
          .insert(patients)
          .values({
            organizationId: clinicId,
            branchId: input.branchId || null,
            uhid,
            fullName: input.fullName.trim(),
            gender: input.gender,
            dateOfBirth: input.dateOfBirth || null,
            age: resolvedAge,
            ageGroup,
            phone: cleanPhone,
            phoneE164,
            email: input.email?.trim() || null,
            address: input.address?.trim() || null,
            permanentAddress: input.permanentAddress?.trim() || null,
            city: input.city?.trim() || null,
            pincode: input.pincode?.trim() || null,
            bloodGroup: input.bloodGroup || null,
            emergencyContactName: input.emergencyContactName?.trim() || null,
            emergencyContactPhone: input.emergencyContactPhone?.trim() || null,
            emergencyContactRelation: input.emergencyContactRelation?.trim() || null,
            referralSource: input.referralSource || null,
            referringDoctorName: input.referringDoctorName?.trim() || null,
            referringClinicName: input.referringClinicName?.trim() || null,
            specialRequirements: input.specialRequirements?.trim() || null,
            communicationConsent:
              input.communicationConsent !== undefined ? input.communicationConsent : null,
            communicationConsentAt: input.communicationConsent === true ? now : null,
            source: input.source?.trim() || "web",
            abhaId: input.abhaId?.trim() || null,
            allergies: input.allergies || [],
            chronicConditions: input.chronicConditions || [],
          })
          .returning();
        created = inserted;
        break;
      } catch (err: unknown) {
        const pgErr = err as { code?: string; constraint?: string };
        if (pgErr?.code === "23505" && pgErr?.constraint?.includes("phone_name")) {
          throw new PatientDomainError(
            `A patient named "${input.fullName.trim()}" is already registered with ${phoneE164}. Please select the existing record or enter a different full name.`,
            409,
            "DUPLICATE_SAME_NAME_PHONE",
            { mergeAlert: true }
          );
        }
        if (
          !explicitUhid &&
          pgErr?.code === "23505" &&
          pgErr?.constraint?.includes("uhid") &&
          attempt < 4
        ) {
          continue;
        }
        throw err;
      }
    }

    if (!created) {
      throw new Error("Failed to generate a unique MRD number for patient registration.");
    }

    if (actor) {
      await db.insert(auditLogs).values({
        organizationId: clinicId,
        branchId: input.branchId || null,
        actorUserId: actor.userId,
        userEmail: actor.userEmail || "staff@clinic.local",
        userRole: actor.role,
        action: "PATIENT_INTAKE",
        module: "patients",
        entityType: "patient",
        entityId: created.id,
        newData: {
          uhid: created.uhid,
          ageGroup: created.ageGroup,
          referralSource: created.referralSource,
          communicationConsent: created.communicationConsent,
        },
      });
    }

    return {
      patient: created,
      isExisting: false,
      isReturning: false,
      ageGroup,
      previousVisitSummary: null,
      duplicateAlert: {
        triggered: false,
        reason: null,
        matchCount: 0,
      },
    };
  }

  /**
   * Transactionally merges a duplicate patient record into a primary patient record,
   * preserving all clinical, billing, waitlist & enquiry history and auditing the merge.
   */
  /**
   * Rejects a patient of another branch, unless the patient has a visit in one of `branchLimit`.
   * No limit means the caller may reach every patient of the clinic.
   */
  static async assertPatientInBranches(
    executor: Pick<typeof db, "select">,
    organizationId: string,
    patientId: string,
    patientBranchId: string | null,
    branchLimit: string[] | null
  ): Promise<void> {
    if (!branchLimit || (patientBranchId && branchLimit.includes(patientBranchId))) return;
    const [visit] = await executor
      .select({ id: appointments.id })
      .from(appointments)
      .where(
        and(
          eq(appointments.organizationId, organizationId),
          eq(appointments.patientId, patientId),
          inArray(appointments.branchId, branchLimit)
        )
      )
      .limit(1);
    if (!visit) {
      throw new PatientDomainError("This patient belongs to another branch", 403, "FORBIDDEN");
    }
  }

  /**
   * Reads or changes the allergy list. The row is locked, so two people who add an allergy at
   * the same time both keep theirs.
   *
   * @param branchLimit - Set for people who may only reach patients of these branches.
   */
  static async updateAllergies(
    organizationId: string,
    patientId: string,
    change: (current: string[]) => string[],
    branchLimit: string[] | null,
    actor: { userId: string; role: ClinicRole; userEmail?: string }
  ): Promise<string[]> {
    return db.transaction(async (tx) => {
      const [patient] = await tx
        .select({ branchId: patients.branchId, allergies: patients.allergies })
        .from(patients)
        .where(and(eq(patients.organizationId, organizationId), eq(patients.id, patientId)))
        .for("update");
      if (!patient) throw new PatientDomainError("Patient not found", 404, "NOT_FOUND");
      await this.assertPatientInBranches(tx, organizationId, patientId, patient.branchId, branchLimit);
      const current = patient.allergies ?? [];
      const next = change(current);
      if (next !== current) {
        await tx
          .update(patients)
          .set({ allergies: next, updatedAt: new Date() })
          .where(and(eq(patients.organizationId, organizationId), eq(patients.id, patientId)));
        await tx.insert(auditLogs).values({
          organizationId,
          branchId: patient.branchId,
          actorUserId: actor.userId,
          userEmail: actor.userEmail || "staff@clinic.local",
          userRole: actor.role,
          action: "PATIENT_ALLERGIES_CHANGED",
          module: "opd",
          entityType: "patient",
          entityId: patientId,
          oldData: { allergies: current },
          newData: { allergies: next },
        });
      }
      return next;
    });
  }

  static async mergePatients(
    clinicId: string,
    input: {
      primaryPatientId: string;
      duplicatePatientId: string;
      notes?: string | null;
      actor: { userId: string; role: ClinicRole; userEmail?: string };
    }
  ): Promise<{ primaryPatient: PatientEntity; mergedPatientId: string }> {
    const canMerge =
      clinicRoles[input.actor.role]?.authorize({ patient: ["merge"] }).success === true;
    if (!canMerge) {
      throw new PatientDomainError(
        "Insufficient permissions: merging patient records requires Branch Incharge, Admin, or Owner access.",
        403,
        "PATIENT_MERGE_FORBIDDEN"
      );
    }

    if (input.primaryPatientId === input.duplicatePatientId) {
      throw new PatientDomainError(
        "Primary and duplicate patient IDs must be distinct.",
        400,
        "INVALID_MERGE_TARGET"
      );
    }

    return await db.transaction(async (tx) => {
      const [primary] = await tx
        .select()
        .from(patients)
        .where(
          and(
            eq(patients.organizationId, clinicId),
            eq(patients.id, input.primaryPatientId),
            isNull(patients.mergedIntoPatientId)
          )
        )
        .limit(1);

      if (!primary) {
        throw new PatientDomainError("Primary patient record not found.", 404, "NOT_FOUND");
      }

      const [duplicate] = await tx
        .select()
        .from(patients)
        .where(
          and(
            eq(patients.organizationId, clinicId),
            eq(patients.id, input.duplicatePatientId),
            isNull(patients.mergedIntoPatientId)
          )
        )
        .limit(1);

      if (!duplicate) {
        throw new PatientDomainError("Duplicate patient record not found.", 404, "NOT_FOUND");
      }

      const now = new Date();

      // Reassign all tenant-scoped child records
      await tx
        .update(appointments)
        .set({ patientId: primary.id, updatedAt: now })
        .where(
          and(
            eq(appointments.organizationId, clinicId),
            eq(appointments.patientId, duplicate.id)
          )
        );

      await tx
        .update(appointmentReschedules)
        .set({ patientId: primary.id })
        .where(
          and(
            eq(appointmentReschedules.organizationId, clinicId),
            eq(appointmentReschedules.patientId, duplicate.id)
          )
        );

      await tx
        .update(opdConsultations)
        .set({ patientId: primary.id, updatedAt: now })
        .where(
          and(
            eq(opdConsultations.organizationId, clinicId),
            eq(opdConsultations.patientId, duplicate.id)
          )
        );

      await tx
        .update(prescriptions)
        .set({ patientId: primary.id, updatedAt: now })
        .where(
          and(
            eq(prescriptions.organizationId, clinicId),
            eq(prescriptions.patientId, duplicate.id)
          )
        );

      await tx
        .update(invoices)
        .set({ patientId: primary.id, updatedAt: now })
        .where(
          and(eq(invoices.organizationId, clinicId), eq(invoices.patientId, duplicate.id))
        );

      await tx
        .update(payments)
        .set({ patientId: primary.id })
        .where(
          and(eq(payments.organizationId, clinicId), eq(payments.patientId, duplicate.id))
        );

      await tx
        .update(patientDocuments)
        .set({ patientId: primary.id })
        .where(
          and(
            eq(patientDocuments.organizationId, clinicId),
            eq(patientDocuments.patientId, duplicate.id)
          )
        );

      await tx
        .update(waitlistEntries)
        .set({ patientId: primary.id, updatedAt: now })
        .where(
          and(
            eq(waitlistEntries.organizationId, clinicId),
            eq(waitlistEntries.patientId, duplicate.id)
          )
        );

      await tx
        .update(enquiryTickets)
        .set({ patientId: primary.id, updatedAt: now })
        .where(
          and(
            eq(enquiryTickets.organizationId, clinicId),
            eq(enquiryTickets.patientId, duplicate.id)
          )
        );

      // Union clinical arrays + inherit missing fields
      const mergedAllergies = Array.from(
        new Set([...(primary.allergies || []), ...(duplicate.allergies || [])])
      );
      const mergedConditions = Array.from(
        new Set([...(primary.chronicConditions || []), ...(duplicate.chronicConditions || [])])
      );

      // Archive duplicate first (free phoneE164 unique slot if primary needs it)
      await tx
        .update(patients)
        .set({
          mergedIntoPatientId: primary.id,
          phoneE164: null,
          updatedAt: now,
        })
        .where(and(eq(patients.organizationId, clinicId), eq(patients.id, duplicate.id)));

      const ninetyDaysAgo = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
      const reschedules90d = await tx
        .select({ id: appointmentReschedules.id })
        .from(appointmentReschedules)
        .where(
          and(
            eq(appointmentReschedules.organizationId, clinicId),
            eq(appointmentReschedules.patientId, primary.id),
            gte(appointmentReschedules.createdAt, ninetyDaysAgo)
          )
        );

      const totalReschedules90d = reschedules90d.length;
      const frequentFlag =
        primary.isFrequentRescheduler ||
        duplicate.isFrequentRescheduler ||
        totalReschedules90d >= 3;

      const mergedDob = primary.dateOfBirth || duplicate.dateOfBirth;
      const mergedAgeFallback = primary.age ?? duplicate.age ?? null;
      const { age: computedAge, ageGroup: computedAgeGroup } = classifyAgeGroup({
        dateOfBirth: mergedDob,
        age: mergedAgeFallback,
        now,
      });

      const [updatedPrimary] = await tx
        .update(patients)
        .set({
          allergies: mergedAllergies,
          chronicConditions: mergedConditions,
          phoneE164: primary.phoneE164 || duplicate.phoneE164,
          email: primary.email || duplicate.email,
          dateOfBirth: mergedDob,
          age: computedAge ?? mergedAgeFallback,
          ageGroup: computedAgeGroup ?? primary.ageGroup ?? duplicate.ageGroup,
          specialRequirements: primary.specialRequirements || duplicate.specialRequirements,
          communicationConsent:
            primary.communicationConsent ?? duplicate.communicationConsent,
          rescheduleCount90d: totalReschedules90d,
          isFrequentRescheduler: frequentFlag,
          frequentRescheduleFlaggedAt:
            frequentFlag && !primary.frequentRescheduleFlaggedAt
              ? now
              : primary.frequentRescheduleFlaggedAt,
          updatedAt: now,
        })
        .where(and(eq(patients.organizationId, clinicId), eq(patients.id, primary.id)))
        .returning();

      await tx.insert(auditLogs).values({
        organizationId: clinicId,
        branchId: primary.branchId || null,
        actorUserId: input.actor.userId,
        userEmail: input.actor.userEmail || "staff@clinic.local",
        userRole: input.actor.role,
        action: "PATIENT_MERGED",
        module: "patients",
        entityType: "patient",
        entityId: primary.id,
        oldData: {
          duplicatePatientId: duplicate.id,
          duplicateUhid: duplicate.uhid,
        },
        newData: {
          primaryPatientId: primary.id,
          primaryUhid: primary.uhid,
          notes: input.notes?.trim() || null,
        },
      });

      return {
        primaryPatient: updatedPrimary,
        mergedPatientId: duplicate.id,
      };
    });
  }
}
