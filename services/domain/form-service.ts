import "server-only";
import crypto from "crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import {
  clinicalFormTemplates,
  patientFormSubmissions,
  type ClinicalFormTemplateEntity,
  type FormCategory,
  type FormResponsesPayload,
  type PatientFormSubmissionEntity,
} from "@/db/schema/forms";
import { patients } from "@/db/schema/patients";
import { appointments } from "@/db/schema/appointments";
import { organizations } from "@/db/schema/organizations";
import { branches } from "@/db/schema/branches";
import { doctors } from "@/db/schema/doctors";
import { appointmentTypes } from "@/db/schema/appointment-types";
import { ensureDefaultFormTemplates } from "@/lib/forms/seed-templates";
import { sanitizeSignatureSvg } from "@/lib/forms/svg-sanitizer";
import { NotificationDomainService } from "@/services/domain/notification-service";
import { normalizePhoneE164 } from "@/lib/phone";
import { env } from "@/lib/env";

export class FormServiceError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = "FORM_ERROR") {
    super(message);
    this.name = "FormServiceError";
    this.status = status;
    this.code = code;
  }
}

function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken.trim()).digest("hex");
}

function generatePublicToken(): { rawToken: string; tokenHash: string } {
  const rawToken = crypto.randomBytes(32).toString("base64url");
  return { rawToken, tokenHash: hashToken(rawToken) };
}

function computeIsMinor(patient: {
  age?: number | null;
  dateOfBirth?: string | null;
  ageGroup?: string | null;
}): boolean {
  if (patient.ageGroup === "PAEDIATRIC") return true;
  if (typeof patient.age === "number" && patient.age >= 0 && patient.age < 18) return true;
  if (patient.dateOfBirth && /^\d{4}-\d{2}-\d{2}$/.test(patient.dateOfBirth)) {
    const dob = new Date(`${patient.dateOfBirth}T00:00:00Z`);
    if (!isNaN(dob.getTime())) {
      const now = new Date();
      let years = now.getUTCFullYear() - dob.getUTCFullYear();
      const monthDiff = now.getUTCMonth() - dob.getUTCMonth();
      if (monthDiff < 0 || (monthDiff === 0 && now.getUTCDate() < dob.getUTCDate())) {
        years--;
      }
      return years < 18;
    }
  }
  return false;
}

function extractFirstName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  return parts[0] || "Patient";
}

function buildPublicFormUrl(rawToken: string, originOverride?: string | null): string {
  const rawBase = (originOverride && originOverride.trim()) || env.NEXT_PUBLIC_APP_URL;
  const base = rawBase.replace(/\/$/, "");
  return `${base}/forms/${rawToken}`;
}

function buildWhatsAppFallbackUrl(phoneE164: string | null, message: string): string | null {
  if (!phoneE164) return null;
  const digits = phoneE164.replace(/[^\d]/g, "");
  if (!digits) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export class FormDomainService {
  static async listTemplates(
    organizationId: string,
    options: { category?: FormCategory; activeOnly?: boolean } = {}
  ): Promise<Array<ClinicalFormTemplateEntity & { submissionCount: number; submittedCount: number }>> {
    await ensureDefaultFormTemplates(organizationId);

    const conditions = [eq(clinicalFormTemplates.organizationId, organizationId)];
    if (options.category) {
      conditions.push(eq(clinicalFormTemplates.category, options.category));
    }
    if (options.activeOnly) {
      conditions.push(eq(clinicalFormTemplates.isActive, true));
    }

    const [templates, countRows] = await Promise.all([
      db
        .select()
        .from(clinicalFormTemplates)
        .where(and(...conditions))
        .orderBy(clinicalFormTemplates.category, clinicalFormTemplates.title),
      db
        .select({
          templateId: patientFormSubmissions.templateId,
          total: sql<number>`count(*)::int`,
          submitted: sql<number>`count(*) filter (where ${patientFormSubmissions.status} = 'SUBMITTED')::int`,
        })
        .from(patientFormSubmissions)
        .where(eq(patientFormSubmissions.organizationId, organizationId))
        .groupBy(patientFormSubmissions.templateId),
    ]);

    const countMap = new Map(countRows.map((c) => [c.templateId, c]));
    return templates.map((t) => {
      const c = countMap.get(t.id);
      return {
        ...t,
        submissionCount: c?.total ?? 0,
        submittedCount: c?.submitted ?? 0,
      };
    });
  }

  static async updateTemplate(
    organizationId: string,
    templateId: string,
    input: {
      isActive?: boolean;
      linkedAppointmentTypeCodes?: string[];
      title?: string;
      description?: string;
    }
  ): Promise<ClinicalFormTemplateEntity | null> {
    const updateValues: Partial<typeof clinicalFormTemplates.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (input.isActive !== undefined) updateValues.isActive = input.isActive;
    if (input.linkedAppointmentTypeCodes !== undefined) {
      updateValues.linkedAppointmentTypeCodes = input.linkedAppointmentTypeCodes.map((c) =>
        c.trim().toUpperCase()
      );
    }
    if (input.title !== undefined) updateValues.title = input.title;
    if (input.description !== undefined) updateValues.description = input.description;

    const [updated] = await db
      .update(clinicalFormTemplates)
      .set(updateValues)
      .where(
        and(
          eq(clinicalFormTemplates.organizationId, organizationId),
          eq(clinicalFormTemplates.id, templateId)
        )
      )
      .returning();

    return updated ?? null;
  }

  /**
   * Resolves the exact consent template for a booking using patient minor status,
   * appointment_types.code, and department name. Never sends Adult form to a minor.
   */
  static async resolveConsentTemplateForBooking(
    organizationId: string,
    options: {
      patientId: string;
      appointmentTypeId?: string | null;
      department?: string | null;
      explicitTemplateId?: string | null;
    }
  ): Promise<ClinicalFormTemplateEntity | null> {
    if (options.explicitTemplateId) {
      const [explicit] = await db
        .select()
        .from(clinicalFormTemplates)
        .where(
          and(
            eq(clinicalFormTemplates.organizationId, organizationId),
            eq(clinicalFormTemplates.id, options.explicitTemplateId),
            eq(clinicalFormTemplates.isActive, true)
          )
        )
        .limit(1);
      if (explicit) return explicit;
    }

    const [patientRows, apptTypeRows] = await Promise.all([
      db
        .select({
          age: patients.age,
          dateOfBirth: patients.dateOfBirth,
          ageGroup: patients.ageGroup,
        })
        .from(patients)
        .where(
          and(
            eq(patients.organizationId, organizationId),
            eq(patients.id, options.patientId)
          )
        )
        .limit(1),
      options.appointmentTypeId
        ? db
            .select({
              code: appointmentTypes.code,
              name: appointmentTypes.name,
            })
            .from(appointmentTypes)
            .where(
              and(
                eq(appointmentTypes.organizationId, organizationId),
                eq(appointmentTypes.id, options.appointmentTypeId)
              )
            )
            .limit(1)
        : Promise.resolve([]),
    ]);

    const isMinor = patientRows[0] ? computeIsMinor(patientRows[0]) : undefined;
    return this.matchConsentTemplate(organizationId, {
      appointmentTypeCode: apptTypeRows[0]?.code ?? null,
      appointmentTypeName: apptTypeRows[0]?.name ?? options.department ?? null,
      isMinor,
    });
  }

  /**
   * Revokes any consent forms queued awaiting approval for a rejected/cancelled appointment.
   */
  static async revokeQueuedForAppointment(
    organizationId: string,
    appointmentId: string,
    reason = "Appointment rejected or cancelled"
  ): Promise<number> {
    const updated = await db
      .update(patientFormSubmissions)
      .set({
        status: "REVOKED",
        revokedAt: new Date(),
        revokedReason: reason,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(patientFormSubmissions.organizationId, organizationId),
          eq(patientFormSubmissions.appointmentId, appointmentId),
          eq(patientFormSubmissions.status, "PENDING"),
          eq(patientFormSubmissions.sendOnApproval, true)
        )
      )
      .returning({ id: patientFormSubmissions.id });
    return updated.length;
  }

  /**
   * Smart template matcher by appointment type code/name and patient minor status.
   */
  static async matchConsentTemplate(
    organizationId: string,
    options: {
      appointmentTypeCode?: string | null;
      appointmentTypeName?: string | null;
      isMinor?: boolean;
    }
  ): Promise<ClinicalFormTemplateEntity | null> {
    await ensureDefaultFormTemplates(organizationId);
    const active = await db
      .select()
      .from(clinicalFormTemplates)
      .where(
        and(
          eq(clinicalFormTemplates.organizationId, organizationId),
          eq(clinicalFormTemplates.category, "CONSENT"),
          eq(clinicalFormTemplates.isActive, true)
        )
      );

    const code = (options.appointmentTypeCode || "").trim().toUpperCase();
    const name = (options.appointmentTypeName || "").trim().toUpperCase();
    if (!code && !name) return null;

    // 1. Exact linked appointment type code match
    if (code) {
      const exact = active.find((t) =>
        (t.linkedAppointmentTypeCodes || []).some((c) => c.toUpperCase() === code)
      );
      if (exact) {
        if (exact.conditionKey.startsWith("nsbva") && options.isMinor !== undefined) {
          const targetKey = options.isMinor ? "nsbva_children" : "nsbva_adult";
          return active.find((t) => t.conditionKey === targetKey) ?? exact;
        }
        return exact;
      }
    }

    // 2. Keyword fallback on appointment type name/code
    const haystack = `${code} ${name}`;
    if (/\b(ASD|AUTISM|ADHD)\b/.test(haystack)) {
      return active.find((t) => t.conditionKey === "asd") ?? null;
    }
    if (/\b(MYOPIA|ORTHO[\s_-]?K)\b/.test(haystack)) {
      return active.find((t) => t.conditionKey === "myopia") ?? null;
    }
    if (/\b(TBI|ABI|BRAIN|CONCUSSION)\b/.test(haystack)) {
      return active.find((t) => t.conditionKey === "tbi") ?? null;
    }
    if (/\b(VSS|VISUAL[\s_-]?SNOW)\b/.test(haystack)) {
      return active.find((t) => t.conditionKey === "vss") ?? null;
    }
    if (/\b(LOW[\s_-]?VISION|VISION[\s_-]?REHAB|REHAB)\b/.test(haystack)) {
      return active.find((t) => t.conditionKey === "low_vision") ?? null;
    }
    if (/\b(NSBVA|BINOCULAR|ORTHOPTIC|VISION[\s_-]?THERAPY)\b/.test(haystack)) {
      const targetKey = options.isMinor ? "nsbva_children" : "nsbva_adult";
      return active.find((t) => t.conditionKey === targetKey) ?? null;
    }

    return null;
  }

  static async listPatientSubmissions(
    organizationId: string,
    filters: {
      patientId?: string;
      appointmentId?: string;
      status?: "PENDING" | "SUBMITTED" | "EXPIRED" | "REVOKED";
      category?: FormCategory;
      limit?: number;
    }
  ) {
    const conditions = [eq(patientFormSubmissions.organizationId, organizationId)];
    if (filters.patientId) {
      conditions.push(eq(patientFormSubmissions.patientId, filters.patientId));
    }
    if (filters.appointmentId) {
      conditions.push(eq(patientFormSubmissions.appointmentId, filters.appointmentId));
    }
    if (filters.status) {
      conditions.push(eq(patientFormSubmissions.status, filters.status));
    }
    if (filters.category) {
      conditions.push(eq(clinicalFormTemplates.category, filters.category));
    }

    const rows = await db
      .select({
        id: patientFormSubmissions.id,
        templateId: patientFormSubmissions.templateId,
        templateSlug: clinicalFormTemplates.slug,
        templateTitle: clinicalFormTemplates.title,
        templateShortTitle: clinicalFormTemplates.shortTitle,
        templateCategory: clinicalFormTemplates.category,
        templateConditionKey: clinicalFormTemplates.conditionKey,
        patientId: patientFormSubmissions.patientId,
        appointmentId: patientFormSubmissions.appointmentId,
        branchId: patientFormSubmissions.branchId,
        seriesId: patientFormSubmissions.seriesId,
        status: patientFormSubmissions.status,
        expiresAt: patientFormSubmissions.expiresAt,
        templateVersion: patientFormSubmissions.templateVersion,
        assistanceMode: patientFormSubmissions.assistanceMode,
        signerName: patientFormSubmissions.signerName,
        signerRelation: patientFormSubmissions.signerRelation,
        isMinorAtSigning: patientFormSubmissions.isMinorAtSigning,
        signedAt: patientFormSubmissions.signedAt,
        contentHashSha256: patientFormSubmissions.contentHashSha256,
        sendOnApproval: patientFormSubmissions.sendOnApproval,
        whatsappOutboxId: patientFormSubmissions.whatsappOutboxId,
        revokedAt: patientFormSubmissions.revokedAt,
        createdAt: patientFormSubmissions.createdAt,
        updatedAt: patientFormSubmissions.updatedAt,
      })
      .from(patientFormSubmissions)
      .innerJoin(
        clinicalFormTemplates,
        eq(patientFormSubmissions.templateId, clinicalFormTemplates.id)
      )
      .where(and(...conditions))
      .orderBy(desc(patientFormSubmissions.createdAt))
      .limit(filters.limit ?? 100);

    return rows;
  }

  static async createAndSendSubmission(
    organizationId: string,
    input: {
      templateId: string;
      patientId: string;
      appointmentId?: string | null;
      branchId?: string | null;
      seriesId?: string | null;
      sentByUserId?: string | null;
      sendWhatsapp?: boolean;
      sendOnApproval?: boolean;
      recipientPhone?: string;
      expiresInDays?: number;
      publicOrigin?: string | null;
    }
  ): Promise<{
    submission: PatientFormSubmissionEntity;
    publicUrl: string;
    whatsappFallbackUrl: string | null;
    whatsappDelivered: boolean;
    whatsappWarning: string | null;
  }> {
    const [template] = await db
      .select()
      .from(clinicalFormTemplates)
      .where(
        and(
          eq(clinicalFormTemplates.organizationId, organizationId),
          eq(clinicalFormTemplates.id, input.templateId)
        )
      )
      .limit(1);

    if (!template) {
      throw new FormServiceError("Form template not found.", 404, "TEMPLATE_NOT_FOUND");
    }

    const [patient] = await db
      .select({
        id: patients.id,
        fullName: patients.fullName,
        phone: patients.phone,
        phoneE164: patients.phoneE164,
        age: patients.age,
        dateOfBirth: patients.dateOfBirth,
        ageGroup: patients.ageGroup,
        branchId: patients.branchId,
      })
      .from(patients)
      .where(and(eq(patients.organizationId, organizationId), eq(patients.id, input.patientId)))
      .limit(1);

    if (!patient) {
      throw new FormServiceError("Patient not found in this clinic.", 404, "PATIENT_NOT_FOUND");
    }

    const [org] = await db
      .select({ name: organizations.name })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);

    const isMinor = computeIsMinor(patient);
    const { rawToken, tokenHash } = generatePublicToken();
    const expiresAt = new Date(
      Date.now() + (input.expiresInDays ?? 14) * 24 * 60 * 60 * 1000
    );

    const created = await db.transaction(async (tx) => {
      // Auto-revoke any existing PENDING link for the same (patient, template)
      await tx
        .update(patientFormSubmissions)
        .set({
          status: "REVOKED",
          revokedAt: new Date(),
          revokedReason: "Superseded by newer link",
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(patientFormSubmissions.organizationId, organizationId),
            eq(patientFormSubmissions.patientId, patient.id),
            eq(patientFormSubmissions.templateId, template.id),
            eq(patientFormSubmissions.status, "PENDING")
          )
        );

      const [row] = await tx
        .insert(patientFormSubmissions)
        .values({
          organizationId,
          templateId: template.id,
          patientId: patient.id,
          appointmentId: input.appointmentId ?? null,
          branchId: input.branchId ?? patient.branchId ?? null,
          seriesId: input.seriesId ?? null,
          sentByUserId: input.sentByUserId ?? null,
          status: "PENDING",
          tokenHash,
          expiresAt,
          templateVersion: template.version,
          isMinorAtSigning: isMinor,
          sendOnApproval: Boolean(input.sendOnApproval),
        })
        .returning();

      return row;
    });

    const publicUrl = buildPublicFormUrl(rawToken, input.publicOrigin);
    const targetPhone =
      normalizePhoneE164(input.recipientPhone || patient.phoneE164 || patient.phone || "") ||
      patient.phoneE164 ||
      null;

    const clinicName = org?.name || "Clinic";
    const isConsent = template.category === "CONSENT";
    const waText = isConsent
      ? `Hello ${extractFirstName(patient.fullName)}, please review and digitally sign your *${template.shortTitle}* for *${clinicName}* using this secure link (no login required):\n${publicUrl}`
      : `Hello ${extractFirstName(patient.fullName)}, thank you for visiting ${clinicName}. Please share your feedback via our ${template.shortTitle}: ${publicUrl}`;

    const whatsappFallbackUrl = buildWhatsAppFallbackUrl(targetPhone, waText);

    let whatsappDelivered = false;
    let whatsappWarning: string | null = null;

    if (input.sendWhatsapp !== false && !input.sendOnApproval && targetPhone) {
      try {
        // Enrich WhatsApp payload with real branch / doctor / appointment details
        let branchName: string | null = null;
        let doctorName: string | null = null;
        let appointmentDate: string | null = null;
        let timeSlot: string | null = null;
        let tokenNumber: number | null = null;

        const effectiveBranchId = input.branchId ?? patient.branchId ?? null;
        const [brRows, aptRows] = await Promise.all([
          effectiveBranchId
            ? db
                .select({ name: branches.name, branchCode: branches.branchCode })
                .from(branches)
                .where(
                  and(
                    eq(branches.organizationId, organizationId),
                    eq(branches.id, effectiveBranchId)
                  )
                )
                .limit(1)
            : Promise.resolve([]),
          input.appointmentId
            ? db
                .select({
                  appointmentDate: appointments.appointmentDate,
                  timeSlot: appointments.timeSlot,
                  tokenNumber: appointments.tokenNumber,
                  doctorName: doctors.fullName,
                })
                .from(appointments)
                .leftJoin(doctors, eq(appointments.doctorId, doctors.id))
                .where(
                  and(
                    eq(appointments.organizationId, organizationId),
                    eq(appointments.id, input.appointmentId)
                  )
                )
                .limit(1)
            : Promise.resolve([]),
        ]);

        branchName = brRows[0]?.name ?? clinicName;
        doctorName = aptRows[0]?.doctorName ?? null;
        appointmentDate = aptRows[0]?.appointmentDate ?? null;
        timeSlot = aptRows[0]?.timeSlot ?? null;
        tokenNumber = aptRows[0]?.tokenNumber ?? null;

        const queued = await NotificationDomainService.enqueueEvent({
          organizationId,
          eventType: isConsent
            ? "appointment.consent_form_sent"
            : "appointment.post_visit_thank_you",
          payload: {
            patientId: patient.id,
            patientName: patient.fullName,
            recipientPhone: targetPhone,
            branchId: effectiveBranchId,
            branchName,
            branchCode: brRows[0]?.branchCode ?? null,
            doctorName,
            appointmentId: input.appointmentId ?? null,
            appointmentDate,
            timeSlot,
            tokenNumber,
            formTitle: template.title,
            formShortTitle: template.shortTitle,
            formCategory: template.category,
            formLink: publicUrl,
            formLinkLine: isConsent
              ? `\nPlease review & digitally sign your *${template.shortTitle}*:\n${publicUrl}`
              : `\nPlease fill & submit your *${template.shortTitle}*:\n${publicUrl}`,
            messageText: waText,
            whatsappText: waText,
            channels: ["WHATSAPP"],
            source: "CRM_CLINICAL_FORM_SEND",
            forceSend: true,
          },
        });

        await db
          .update(patientFormSubmissions)
          .set({ whatsappOutboxId: queued.id })
          .where(
            and(
              eq(patientFormSubmissions.organizationId, organizationId),
              eq(patientFormSubmissions.id, created.id)
            )
          );

        const dispatch = await NotificationDomainService.dispatchPendingOutboxEvents({
          organizationId,
          outboxId: queued.id,
          batchSize: 1,
        });

        whatsappDelivered = dispatch.sent > 0;
        if (!whatsappDelivered) {
          whatsappWarning =
            "Link created! WhatsApp webhook did not confirm delivery — use Copy Link, Tablet Mode, or WhatsApp Web below.";
        }
      } catch {
        whatsappWarning =
          "Link created! WhatsApp auto-dispatch unavailable — use Copy Link, Tablet Mode, or WhatsApp Web below.";
      }
    }

    return {
      submission: created,
      publicUrl,
      whatsappFallbackUrl,
      whatsappDelivered,
      whatsappWarning,
    };
  }

  static async getSubmissionById(organizationId: string, submissionId: string) {
    const [row] = await db
      .select({
        submission: patientFormSubmissions,
        template: {
          id: clinicalFormTemplates.id,
          slug: clinicalFormTemplates.slug,
          category: clinicalFormTemplates.category,
          conditionKey: clinicalFormTemplates.conditionKey,
          title: clinicalFormTemplates.title,
          shortTitle: clinicalFormTemplates.shortTitle,
          version: clinicalFormTemplates.version,
          sectionsJson: clinicalFormTemplates.sectionsJson,
        },
        patient: {
          id: patients.id,
          fullName: patients.fullName,
          uhid: patients.uhid,
          age: patients.age,
          gender: patients.gender,
          phone: patients.phone,
        },
      })
      .from(patientFormSubmissions)
      .innerJoin(
        clinicalFormTemplates,
        eq(patientFormSubmissions.templateId, clinicalFormTemplates.id)
      )
      .innerJoin(patients, eq(patientFormSubmissions.patientId, patients.id))
      .where(
        and(
          eq(patientFormSubmissions.organizationId, organizationId),
          eq(patientFormSubmissions.id, submissionId)
        )
      )
      .limit(1);

    return row ?? null;
  }

  static async revokeSubmission(organizationId: string, submissionId: string) {
    const [updated] = await db
      .update(patientFormSubmissions)
      .set({
        status: "REVOKED",
        revokedAt: new Date(),
        revokedReason: "Revoked by staff",
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(patientFormSubmissions.organizationId, organizationId),
          eq(patientFormSubmissions.id, submissionId),
          eq(patientFormSubmissions.status, "PENDING")
        )
      )
      .returning();

    return updated ?? null;
  }

  /**
   * Public unauthenticated token lookup — returns MINIMAL non-PII context only.
   */
  static async getPublicFormByToken(rawToken: string) {
    if (!rawToken || rawToken.length < 20) {
      throw new FormServiceError("Invalid form link.", 404, "TOKEN_INVALID");
    }

    const tokenHash = hashToken(rawToken);
    const [row] = await db
      .select({
        submission: patientFormSubmissions,
        template: clinicalFormTemplates,
        orgName: organizations.name,
        orgLogoUrl: organizations.logoUrl,
        orgPhone: organizations.primaryContactPhone,
        patientFullName: patients.fullName,
        patientAge: patients.age,
        patientDob: patients.dateOfBirth,
        patientAgeGroup: patients.ageGroup,
        branchName: branches.name,
        branchPhone: branches.phone,
      })
      .from(patientFormSubmissions)
      .innerJoin(
        clinicalFormTemplates,
        eq(patientFormSubmissions.templateId, clinicalFormTemplates.id)
      )
      .innerJoin(organizations, eq(patientFormSubmissions.organizationId, organizations.id))
      .innerJoin(patients, eq(patientFormSubmissions.patientId, patients.id))
      .leftJoin(branches, eq(patientFormSubmissions.branchId, branches.id))
      .where(eq(patientFormSubmissions.tokenHash, tokenHash))
      .limit(1);

    if (!row) {
      throw new FormServiceError("Form link not found or invalid.", 404, "TOKEN_NOT_FOUND");
    }

    let doctorName: string | null = null;
    let appointmentDate: string | null = null;
    if (row.submission.appointmentId) {
      const [apt] = await db
        .select({
          appointmentDate: appointments.appointmentDate,
          doctorName: doctors.fullName,
        })
        .from(appointments)
        .leftJoin(doctors, eq(appointments.doctorId, doctors.id))
        .where(
          and(
            eq(appointments.organizationId, row.submission.organizationId),
            eq(appointments.id, row.submission.appointmentId)
          )
        )
        .limit(1);
      doctorName = apt?.doctorName ?? null;
      appointmentDate = apt?.appointmentDate ?? null;
    }

    const now = Date.now();
    const isExpired =
      row.submission.status === "PENDING" && row.submission.expiresAt.getTime() < now;

    if (isExpired) {
      await db
        .update(patientFormSubmissions)
        .set({ status: "EXPIRED", updatedAt: new Date() })
        .where(eq(patientFormSubmissions.id, row.submission.id));
    }

    const isMinor = computeIsMinor({
      age: row.patientAge,
      dateOfBirth: row.patientDob,
      ageGroup: row.patientAgeGroup,
    });

    const effectiveStatus = isExpired ? "EXPIRED" : row.submission.status;

    return {
      status: effectiveStatus,
      clinicName: row.branchName || row.orgName,
      clinicLogoUrl: row.orgLogoUrl,
      clinicPhone: row.branchPhone || row.orgPhone || null,
      patientFirstName: extractFirstName(row.patientFullName),
      isMinor,
      requiresGuardianIfMinor: row.template.requiresGuardianIfMinor,
      doctorName,
      appointmentDate,
      expiresAt: row.submission.expiresAt.toISOString(),
      signedAt: row.submission.signedAt?.toISOString() ?? null,
      signerName: effectiveStatus === "SUBMITTED" ? row.submission.signerName : null,
      template: {
        id: row.template.id,
        category: row.template.category,
        conditionKey: row.template.conditionKey,
        title: row.template.title,
        shortTitle: row.template.shortTitle,
        version: row.template.version,
        description: row.template.description,
        requiresSignature: row.template.requiresSignature,
        sections: row.submission.templateSnapshotJson?.sections ?? row.template.sectionsJson,
      },
    };
  }

  /**
   * Public submission with SVG sanitization, minor/guardian check, immutable snapshot,
   * SHA-256 content integrity hash, and atomic PENDING -> SUBMITTED transition.
   */
  static async submitPublicForm(
    rawToken: string,
    payload: {
      responses: FormResponsesPayload;
      assistanceMode: "SELF" | "ASSISTED";
      helperName?: string | null;
      helperRelation?: string | null;
      signerName: string;
      signerRelation: "SELF" | "PARENT" | "GUARDIAN";
      guideName?: string | null;
      guideRole?: string | null;
      signatureSvg: string;
    },
    meta: { ip?: string | null; userAgent?: string | null }
  ) {
    const tokenHash = hashToken(rawToken);
    const [row] = await db
      .select({
        submission: patientFormSubmissions,
        template: clinicalFormTemplates,
        patientAge: patients.age,
        patientDob: patients.dateOfBirth,
        patientAgeGroup: patients.ageGroup,
      })
      .from(patientFormSubmissions)
      .innerJoin(
        clinicalFormTemplates,
        eq(patientFormSubmissions.templateId, clinicalFormTemplates.id)
      )
      .innerJoin(patients, eq(patientFormSubmissions.patientId, patients.id))
      .where(eq(patientFormSubmissions.tokenHash, tokenHash))
      .limit(1);

    if (!row) {
      throw new FormServiceError("Invalid form link.", 404, "TOKEN_NOT_FOUND");
    }
    if (row.submission.status === "SUBMITTED") {
      throw new FormServiceError("This form has already been submitted.", 409, "ALREADY_SUBMITTED");
    }
    if (row.submission.status === "REVOKED") {
      throw new FormServiceError("This link is no longer active. Please request a new link from the clinic.", 410, "LINK_REVOKED");
    }
    if (row.submission.expiresAt.getTime() < Date.now()) {
      await db
        .update(patientFormSubmissions)
        .set({ status: "EXPIRED", updatedAt: new Date() })
        .where(eq(patientFormSubmissions.id, row.submission.id));
      throw new FormServiceError("This form link has expired. Please request a new link.", 410, "LINK_EXPIRED");
    }

    const isMinor = computeIsMinor({
      age: row.patientAge,
      dateOfBirth: row.patientDob,
      ageGroup: row.patientAgeGroup,
    });

    if (
      row.template.requiresGuardianIfMinor &&
      isMinor &&
      payload.signerRelation === "SELF"
    ) {
      throw new FormServiceError(
        "Patient is a minor (under 18). A Parent or Legal Guardian must sign this form.",
        400,
        "GUARDIAN_REQUIRED"
      );
    }

    const svgResult = sanitizeSignatureSvg(payload.signatureSvg);
    if (!svgResult.valid || !svgResult.svg) {
      throw new FormServiceError(
        svgResult.error || "Invalid signature data.",
        400,
        "INVALID_SIGNATURE"
      );
    }

    // Validate required acknowledgement checkboxes, rating scales & radio choices
    for (const sec of row.template.sectionsJson) {
      if (sec.type === "acknowledgement_list" && sec.required && sec.items) {
        for (const item of sec.items) {
          if (item.required !== false) {
            const key = `${sec.id}.${item.id}`;
            if (!payload.responses.checks?.[key]) {
              throw new FormServiceError(
                `Please acknowledge all required consent items before submitting.`,
                400,
                "MISSING_ACKNOWLEDGEMENTS"
              );
            }
          }
        }
      }
      if (sec.type === "rating_scale_1_5" && sec.required && sec.items) {
        for (const item of sec.items) {
          const key = `${sec.id}.${item.id}`;
          const val = payload.responses.ratings?.[key];
          if (typeof val !== "number" || val < 1 || val > 5) {
            throw new FormServiceError(
              `Please rate every question in "${sec.title}" (1 to 5).`,
              400,
              "MISSING_RATINGS"
            );
          }
        }
      }
      if (sec.type === "radio_choice" && sec.required) {
        if (!payload.responses.radios?.[sec.id]) {
          throw new FormServiceError(
            `Please select an option for "${sec.title}".`,
            400,
            "MISSING_CHOICE"
          );
        }
      }
    }

    const signedAt = new Date();
    const snapshot = {
      title: row.template.title,
      shortTitle: row.template.shortTitle,
      category: row.template.category,
      conditionKey: row.template.conditionKey,
      version: row.template.version,
      sections: row.template.sectionsJson,
    };

    const canonical = JSON.stringify({
      submissionId: row.submission.id,
      templateVersion: row.template.version,
      signerName: payload.signerName,
      signerRelation: payload.signerRelation,
      responses: payload.responses,
      signedAt: signedAt.toISOString(),
    });
    const contentHashSha256 = crypto.createHash("sha256").update(canonical).digest("hex");

    const [updated] = await db
      .update(patientFormSubmissions)
      .set({
        status: "SUBMITTED",
        templateVersion: row.template.version,
        templateSnapshotJson: snapshot,
        responsesJson: payload.responses,
        assistanceMode: payload.assistanceMode,
        helperName: payload.assistanceMode === "ASSISTED" ? payload.helperName?.trim() || null : null,
        helperRelation:
          payload.assistanceMode === "ASSISTED" ? payload.helperRelation?.trim() || null : null,
        signerName: payload.signerName.trim(),
        signerRelation: payload.signerRelation,
        isMinorAtSigning: isMinor,
        guideName: payload.guideName?.trim() || null,
        guideRole: payload.guideRole?.trim() || null,
        guideSignedAt: payload.guideName?.trim() ? signedAt : null,
        signatureSvg: svgResult.svg,
        contentHashSha256,
        signedAt,
        submittedIp: meta.ip ?? null,
        submittedUserAgent: meta.userAgent?.slice(0, 300) ?? null,
        updatedAt: signedAt,
      })
      .where(
        and(
          eq(patientFormSubmissions.id, row.submission.id),
          eq(patientFormSubmissions.status, "PENDING")
        )
      )
      .returning();

    if (!updated) {
      throw new FormServiceError("This form was already submitted.", 409, "ALREADY_SUBMITTED");
    }

    return {
      success: true,
      signedAt: signedAt.toISOString(),
      contentHashSha256,
      templateTitle: row.template.title,
    };
  }

  /**
   * Dispatches any pending consent forms that were queued awaiting doctor approval.
   */
  static async dispatchQueuedForAppointment(organizationId: string, appointmentId: string) {
    const queued = await db
      .select()
      .from(patientFormSubmissions)
      .where(
        and(
          eq(patientFormSubmissions.organizationId, organizationId),
          eq(patientFormSubmissions.appointmentId, appointmentId),
          eq(patientFormSubmissions.status, "PENDING"),
          eq(patientFormSubmissions.sendOnApproval, true)
        )
      );

    if (queued.length === 0) return;

    for (const sub of queued) {
      await db
        .update(patientFormSubmissions)
        .set({ sendOnApproval: false, updatedAt: new Date() })
        .where(
          and(
            eq(patientFormSubmissions.organizationId, organizationId),
            eq(patientFormSubmissions.id, sub.id)
          )
        );
    }

    // Re-issue a fresh link & send via WhatsApp cleanly (avoid storing raw tokens)
    const ids = queued.map((q) => q.id);
    const active = await db
      .select()
      .from(patientFormSubmissions)
      .where(
        and(
          eq(patientFormSubmissions.organizationId, organizationId),
          inArray(patientFormSubmissions.id, ids)
        )
      );

    for (const sub of active) {
      await this.createAndSendSubmission(organizationId, {
        templateId: sub.templateId,
        patientId: sub.patientId,
        appointmentId: sub.appointmentId,
        branchId: sub.branchId,
        seriesId: sub.seriesId,
        sentByUserId: sub.sentByUserId,
        sendWhatsapp: true,
        sendOnApproval: false,
      });
    }
  }
}
