import "server-only";
import crypto from "node:crypto";
import { eq, and, desc, gt, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import {
  opdConsultations,
  type OpdConsultationEntity,
} from "@/db/schema/clinical";
import { appointments } from "@/db/schema/appointments";
import { carePlans } from "@/db/schema/care-plans";
import { appointmentTypes } from "@/db/schema/appointment-types";
import { patients } from "@/db/schema/patients";
import { auditLogs } from "@/db/schema/audit";
import { doctors } from "@/db/schema/doctors";
import { branches } from "@/db/schema/branches";
import {
  type OpdWorkupReason,
  validateWorkupData,
  inferWorkupReasonFromAppointmentType,
} from "@/lib/validations/opd-workup";

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export class OpdNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OpdNotFoundError";
  }
}

export class OpdValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OpdValidationError";
  }
}

export const FINALIZED_MESSAGE =
  "This OPD form is finalized. Only someone who can approve OPD notes may change it.";

export class OpdLockedError extends Error {
  constructor() {
    super(FINALIZED_MESSAGE);
    this.name = "OpdLockedError";
  }
}

/** Someone else saved the same form in between. Carries their version, so the edits can be joined. */
export class OpdConflictError extends Error {
  constructor(public readonly current: OpdConsultationEntity) {
    super("This form was changed on another computer.");
    this.name = "OpdConflictError";
  }
}

export interface UpsertOpdConsultationInput {
  appointmentId?: string | null;
  patientId: string;
  doctorId?: string | null;
  workupReason: OpdWorkupReason;
  workupData: Record<string, unknown>;
  chiefComplaints?: string[];
  physicalExamination?: string | null;
  advice?: string | null;
  followUpDate?: string | null;
  /** The version the edits started from, null for a new form. Left out: no check. */
  expectedUpdatedAt?: string | null;
}

export interface OpdConsultationResponse {
  consultation: OpdConsultationEntity | null;
  consultations: OpdConsultationEntity[];
  inferredReason: OpdWorkupReason;
  appointmentTypeName: string | null;
  appointmentTypeCode: string | null;
}

function generateConsultationNumber(): string {
  const year = new Date().getFullYear();
  const suffix = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `OPD-${year}-${suffix}`;
}

export class OpdDomainService {
  /** The branch of an appointment, or null when it has none or is not in this clinic. */
  static async getAppointmentBranchId(
    clinicId: string,
    appointmentId: string
  ): Promise<string | null> {
    const [row] = await db
      .select({ branchId: appointments.branchId })
      .from(appointments)
      .where(and(eq(appointments.id, appointmentId), eq(appointments.organizationId, clinicId)))
      .limit(1);
    return row?.branchId ?? null;
  }

  /**
   * Loads the saved OPD consultation + workup for a given appointment, along with
   * the inferred OPD workup reason from the appointment's AppointmentType.
   */
  static async getConsultationByAppointment(
    clinicId: string,
    appointmentId: string
  ): Promise<OpdConsultationResponse> {
    const [appt] = await db
      .select({
        id: appointments.id,
        patientId: appointments.patientId,
        appointmentTypeId: appointments.appointmentTypeId,
        department: appointments.department,
      })
      .from(appointments)
      .where(
        and(
          eq(appointments.id, appointmentId),
          eq(appointments.organizationId, clinicId)
        )
      )
      .limit(1);

    if (!appt) {
      throw new OpdNotFoundError("Appointment not found in this clinic.");
    }

    let appointmentTypeName: string | null = null;
    let appointmentTypeCode: string | null = null;

    if (appt.appointmentTypeId) {
      const [atype] = await db
        .select({
          code: appointmentTypes.code,
          name: appointmentTypes.name,
        })
        .from(appointmentTypes)
        .where(
          and(
            eq(appointmentTypes.id, appt.appointmentTypeId),
            eq(appointmentTypes.organizationId, clinicId)
          )
        )
        .limit(1);

      if (atype) {
        appointmentTypeCode = atype.code;
        appointmentTypeName = atype.name;
      }
    }

    const inferredReason = inferWorkupReasonFromAppointmentType(
      appointmentTypeCode,
      appointmentTypeName || appt.department
    );

    const consultationRows = await db
      .select()
      .from(opdConsultations)
      .where(
        and(
          eq(opdConsultations.organizationId, clinicId),
          eq(opdConsultations.appointmentId, appointmentId)
        )
      )
      .orderBy(desc(opdConsultations.updatedAt));

    const consultation = consultationRows[0] || null;

    return {
      consultation,
      consultations: consultationRows,
      inferredReason: consultation?.workupReason || inferredReason,
      appointmentTypeName,
      appointmentTypeCode,
    };
  }

  /** The forms of an appointment that were saved after `since`. */
  static async listChangedConsultations(
    clinicId: string,
    appointmentId: string,
    since: Date
  ): Promise<OpdConsultationEntity[]> {
    return db
      .select()
      .from(opdConsultations)
      .where(
        and(
          eq(opdConsultations.organizationId, clinicId),
          eq(opdConsultations.appointmentId, appointmentId),
          gt(opdConsultations.updatedAt, since)
        )
      );
  }

  /** Removes a draft form that was opened by mistake. What was on it stays in the audit log. */
  static async removeDraft(
    clinicId: string,
    consultationId: string,
    actor: { id: string; email: string; role: string },
    branchLimit: string[] | null
  ): Promise<void> {
    await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(opdConsultations)
        .where(
          and(eq(opdConsultations.id, consultationId), eq(opdConsultations.organizationId, clinicId))
        )
        .limit(1)
        .for("update");
      if (!row || (branchLimit && (!row.branchId || !branchLimit.includes(row.branchId)))) {
        throw new OpdNotFoundError("This OPD form is no longer there.");
      }
      if (row.status === "FINALIZED") throw new OpdLockedError();
      await tx
        .delete(opdConsultations)
        .where(
          and(eq(opdConsultations.id, consultationId), eq(opdConsultations.organizationId, clinicId))
        );
      await tx.insert(auditLogs).values({
        organizationId: clinicId,
        branchId: row.branchId,
        actorUserId: actor.id,
        userEmail: actor.email,
        userRole: actor.role,
        action: "OPD_DRAFT_REMOVED",
        module: "opd",
        entityType: row.appointmentId ? "appointment" : "patient",
        entityId: row.appointmentId ?? row.patientId,
        oldData: { form: row.workupReason, values: row.workupDataJson },
      });
    });
  }

  /**
   * Lists historical OPD workup records for a patient in this clinic.
   */
  static async listPatientWorkupHistory(
    clinicId: string,
    patientId: string,
    { limit = 20, allowedBranchIds }: { limit?: number; allowedBranchIds?: string[] } = {}
  ): Promise<OpdConsultationEntity[]> {
    if (allowedBranchIds && allowedBranchIds.length === 0) return [];
    return db
      .select()
      .from(opdConsultations)
      .where(
        and(
          eq(opdConsultations.organizationId, clinicId),
          eq(opdConsultations.patientId, patientId),
          allowedBranchIds ? inArray(opdConsultations.branchId, allowedBranchIds) : undefined
        )
      )
      .orderBy(desc(opdConsultations.consultationDate), desc(opdConsultations.updatedAt))
      .limit(limit);
  }

  /**
   * Creates or updates an OPD consultation workup in PostgreSQL.
   * Strictly validates workupData against the selected OPD reason's Zod schema.
   */
  static async upsertConsultationWorkup(
    clinicId: string,
    input: UpsertOpdConsultationInput,
    {
      allowFinalized = true,
      actor,
    }: {
      allowFinalized?: boolean;
      actor?: { id: string; email: string; role: string };
    } = {}
  ): Promise<OpdConsultationEntity> {
    const validated = validateWorkupData(input.workupReason, input.workupData);
    if (!validated.success) {
      throw new OpdValidationError(
        `Invalid workup data for ${input.workupReason}: ${validated.error.issues
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join("; ")}`
      );
    }

    return db.transaction(async (tx) => {
      // 1. Verify patient belongs to clinic
      const [patient] = await tx
        .select({ id: patients.id })
        .from(patients)
        .where(and(eq(patients.id, input.patientId), eq(patients.organizationId, clinicId)))
        .limit(1);

      if (!patient) {
        throw new OpdNotFoundError("Patient not found in this clinic.");
      }

      // 2. Verify appointment (if provided) and resolve branch/doctor
      let resolvedBranchId: string | null = null;
      let resolvedDoctorRecordId: string | null = input.doctorId || null;
      let consultationDate = new Date().toISOString().slice(0, 10);

      if (input.appointmentId) {
        const [appt] = await tx
          .select({
            id: appointments.id,
            patientId: appointments.patientId,
            branchId: appointments.branchId,
            doctorId: appointments.doctorId,
            appointmentDate: appointments.appointmentDate,
          })
          .from(appointments)
          .where(
            and(
              eq(appointments.id, input.appointmentId),
              eq(appointments.organizationId, clinicId)
            )
          )
          .limit(1);

        if (!appt) {
          throw new OpdNotFoundError("Appointment not found in this clinic.");
        }
        if (appt.patientId !== input.patientId) {
          throw new OpdValidationError("Appointment does not belong to the specified patient.");
        }
        resolvedBranchId = appt.branchId;
        if (!resolvedDoctorRecordId) {
          resolvedDoctorRecordId = appt.doctorId;
        }
        if (appt.appointmentDate) {
          consultationDate = appt.appointmentDate;
        }
      }

      if (resolvedDoctorRecordId) {
        const [doc] = await tx
          .select({ id: doctors.id })
          .from(doctors)
          .where(and(eq(doctors.id, resolvedDoctorRecordId), eq(doctors.organizationId, clinicId)))
          .limit(1);
        if (!doc) {
          resolvedDoctorRecordId = null;
        }
      }

      if (!resolvedBranchId) {
        const [branch] = await tx
          .select({ id: branches.id })
          .from(branches)
          .where(eq(branches.organizationId, clinicId))
          .limit(1);
        resolvedBranchId = branch?.id || null;
      }

      // 3. Check if a consultation already exists for this (appointmentId, workupReason).
      // The lock keeps two computers from creating the same form, or saving over each other.
      if (input.appointmentId) {
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtext(${`opd:${input.appointmentId}:${input.workupReason}`}))`
        );
      }
      const existing = input.appointmentId
        ? (
            await tx
              .select()
              .from(opdConsultations)
              .where(
                and(
                  eq(opdConsultations.organizationId, clinicId),
                  eq(opdConsultations.appointmentId, input.appointmentId),
                  eq(opdConsultations.workupReason, input.workupReason)
                )
              )
              .limit(1)
          )[0]
        : undefined;

      const cleanWorkupData = validated.data as Record<string, unknown>;
      const now = new Date();

      if (input.expectedUpdatedAt !== undefined && existing) {
        const expected = input.expectedUpdatedAt ? Date.parse(input.expectedUpdatedAt) : null;
        if (existing.updatedAt.getTime() !== expected) throw new OpdConflictError(existing);
      }
      if (existing?.status === "FINALIZED" && !allowFinalized) throw new OpdLockedError();

      if (existing) {
        const [updated] = await tx
          .update(opdConsultations)
          .set({
            workupReason: input.workupReason,
            workupDataJson: cleanWorkupData,
            doctorRecordId: resolvedDoctorRecordId ?? existing.doctorRecordId,
            branchId: resolvedBranchId ?? existing.branchId,
            chiefComplaints: input.chiefComplaints ?? existing.chiefComplaints,
            physicalExamination:
              input.physicalExamination !== undefined
                ? input.physicalExamination
                : existing.physicalExamination,
            advice: input.advice !== undefined ? input.advice : existing.advice,
            followUpDate:
              input.followUpDate !== undefined ? input.followUpDate : existing.followUpDate,
            updatedAt: now,
          })
          .where(
            and(
              eq(opdConsultations.id, existing.id),
              eq(opdConsultations.organizationId, clinicId)
            )
          )
          .returning();

        if (existing.status === "FINALIZED" && actor) {
          await tx.insert(auditLogs).values({
            organizationId: clinicId,
            branchId: updated.branchId,
            actorUserId: actor.id,
            userEmail: actor.email,
            userRole: actor.role,
            action: "OPD_FINALIZED_AMENDED",
            module: "opd",
            entityType: existing.appointmentId ? "appointment" : "patient",
            entityId: existing.appointmentId ?? existing.patientId,
            oldData: { form: existing.workupReason, values: existing.workupDataJson },
            newData: { form: updated.workupReason, values: updated.workupDataJson },
          });
        }

        return updated;
      }

      const [created] = await tx
        .insert(opdConsultations)
        .values({
          consultationNumber: generateConsultationNumber(),
          organizationId: clinicId,
          branchId: resolvedBranchId,
          patientId: input.patientId,
          doctorRecordId: resolvedDoctorRecordId,
          appointmentId: input.appointmentId || null,
          consultationDate,
          workupReason: input.workupReason,
          workupDataJson: cleanWorkupData,
          status: "DRAFT",
          chiefComplaints: input.chiefComplaints || [],
          physicalExamination: input.physicalExamination || null,
          advice: input.advice || null,
          followUpDate: input.followUpDate || null,
          updatedAt: now,
        })
        .returning();

      return created;
    });
  }

  /**
   * Finalizes an OPD consultation workup and marks the linked appointment completed.
   */
  static async finalizeConsultationWorkup(
    clinicId: string,
    consultationId: string,
    branchLimit?: string[] | null
  ): Promise<OpdConsultationEntity> {
    return db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(opdConsultations)
        .where(
          and(
            eq(opdConsultations.id, consultationId),
            eq(opdConsultations.organizationId, clinicId)
          )
        )
        .limit(1);

      if (
        !existing ||
        (branchLimit && (!existing.branchId || !branchLimit.includes(existing.branchId)))
      ) {
        throw new OpdNotFoundError("OPD consultation not found in this clinic.");
      }

      const now = new Date();
      const [updated] = await tx
        .update(opdConsultations)
        .set({
          status: "FINALIZED",
          finalizedAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(opdConsultations.id, consultationId),
            eq(opdConsultations.organizationId, clinicId)
          )
        )
        .returning();

      if (existing.appointmentId) {
        await tx
          .update(opdConsultations)
          .set({
            status: "FINALIZED",
            finalizedAt: now,
            updatedAt: now,
          })
          .where(
            and(
              eq(opdConsultations.organizationId, clinicId),
              eq(opdConsultations.appointmentId, existing.appointmentId),
              eq(opdConsultations.status, "DRAFT")
            )
          );

        await tx
          .update(appointments)
          .set({
            status: "completed",
            completedAt: sql`coalesce(${appointments.completedAt}, now())`,
            updatedAt: now,
          })
          .where(
            and(
              eq(appointments.id, existing.appointmentId),
              eq(appointments.organizationId, clinicId),
              inArray(appointments.status, ["scheduled", "arrived", "in_consultation"])
            )
          );
      }

      // OPD therapiesJson link: auto-create a DRAFT care plan from prescribed therapies
      const workup = (existing.workupDataJson || {}) as Record<string, unknown>;
      const rawTherapies = Array.isArray(workup.therapies) ? workup.therapies : [];
      const therapies = rawTherapies
        .map((t) => {
          if (typeof t === "string") {
            const [therapyName, frequency, duration] = t.split("•").map((s) => s.trim());
            return {
              therapyName: therapyName || "",
              frequency: frequency || undefined,
              duration: duration || undefined,
              instructions: undefined as string | undefined,
            };
          }
          if (t && typeof t === "object") {
            const obj = t as Record<string, unknown>;
            return {
              therapyName: typeof obj.therapyName === "string" ? obj.therapyName.trim() : "",
              frequency: typeof obj.frequency === "string" ? obj.frequency : undefined,
              duration: typeof obj.duration === "string" ? obj.duration : undefined,
              instructions: typeof obj.instructions === "string" ? obj.instructions : undefined,
            };
          }
          return {
            therapyName: "",
            frequency: undefined,
            duration: undefined,
            instructions: undefined,
          };
        })
        .filter((t) => t.therapyName.length > 0);

      await this.ensureCarePlanFromOpdTherapies(tx, clinicId, updated, therapies, now);

      return updated;
    });
  }

  /**
   * Saves or updates a Doctor AI Copilot dictation summary as a patient's Medical Workup (opd_consultations).
   * Idempotent by workupId or (organizationId, appointmentId, "GENERAL_OPD").
   */
  static async saveCopilotDictationWorkup(
    clinicId: string,
    input: {
      workupId?: string | null;
      patientId: string;
      doctorId?: string | null;
      appointmentId?: string | null;
      chiefComplaint?: string | null;
      symptoms?: string[];
      diagnosis?: string | null;
      clinicalSummary?: string | null;
      rawTranscript?: string | null;
      clinicalAdvice?: string | null;
      followUpInstructions?: string | null;
      followUpDate?: string | null;
      medicines?: Array<{
        brandName?: string;
        genericName?: string | null;
        dosage?: string;
        frequency?: string;
        durationDays?: number;
        instructions?: string;
      }>;
      therapies?: Array<{
        therapyName: string;
        frequency?: string;
        duration?: string;
        instructions?: string;
      }>;
      billableItems?: Array<{
        description: string;
        quantity?: number;
        amount?: number;
      }>;
      missingInfoWarnings?: string[];
      status?: "DRAFT" | "FINALIZED";
    }
  ): Promise<OpdConsultationEntity> {
    return db.transaction(async (tx) => {
      const [patient] = await tx
        .select({ id: patients.id, branchId: patients.branchId })
        .from(patients)
        .where(and(eq(patients.id, input.patientId), eq(patients.organizationId, clinicId)))
        .limit(1);

      if (!patient) {
        throw new OpdNotFoundError("Patient not found in this clinic.");
      }

      let resolvedBranchId: string | null = patient.branchId || null;
      let resolvedDoctorRecordId: string | null = input.doctorId || null;
      let consultationDate = new Date().toISOString().slice(0, 10);

      if (input.appointmentId) {
        const [appt] = await tx
          .select({
            id: appointments.id,
            patientId: appointments.patientId,
            branchId: appointments.branchId,
            doctorId: appointments.doctorId,
            appointmentDate: appointments.appointmentDate,
          })
          .from(appointments)
          .where(
            and(
              eq(appointments.id, input.appointmentId),
              eq(appointments.organizationId, clinicId)
            )
          )
          .limit(1);

        if (appt && appt.patientId === input.patientId) {
          resolvedBranchId = appt.branchId || resolvedBranchId;
          resolvedDoctorRecordId = resolvedDoctorRecordId || appt.doctorId;
          if (appt.appointmentDate) consultationDate = appt.appointmentDate;
        }
      }

      if (resolvedDoctorRecordId) {
        const [doc] = await tx
          .select({ id: doctors.id })
          .from(doctors)
          .where(
            and(eq(doctors.id, resolvedDoctorRecordId), eq(doctors.organizationId, clinicId))
          )
          .limit(1);
        if (!doc) resolvedDoctorRecordId = null;
      }

      if (!resolvedBranchId) {
        const [branch] = await tx
          .select({ id: branches.id })
          .from(branches)
          .where(eq(branches.organizationId, clinicId))
          .limit(1);
        resolvedBranchId = branch?.id || null;
      }

      const combinedComplaints = Array.from(
        new Set(
          [input.chiefComplaint, ...(input.symptoms || [])]
            .map((s) => (s || "").trim())
            .filter(Boolean)
        )
      );

      const diagnosesList = input.diagnosis?.trim()
        ? [
            {
              icdCode: "",
              description: input.diagnosis.trim(),
              type: (input.status === "FINALIZED" ? "final" : "provisional") as
                | "final"
                | "provisional",
            },
          ]
        : [];

      const combinedAdvice =
        [input.clinicalAdvice, input.followUpInstructions]
          .map((s) => (s || "").trim())
          .filter(Boolean)
          .join("\n") || null;

      const normalizedFollowUp =
        input.followUpDate && /^\d{4}-\d{2}-\d{2}/.test(input.followUpDate)
          ? input.followUpDate.slice(0, 10)
          : null;

      // Build formal, patient-shareable clinical summary (NEVER falls back to raw dictation transcript)
      const explicitSummary = (input.clinicalSummary || "").trim();
      let formalClinicalSummary = explicitSummary;
      if (!formalClinicalSummary) {
        const parts: string[] = [];
        if (combinedComplaints.length > 0) {
          parts.push(`Patient presented with ${combinedComplaints.join(", ")}.`);
        }
        if (input.diagnosis && input.diagnosis.trim()) {
          parts.push(`Clinical assessment / provisional diagnosis: ${input.diagnosis.trim()}.`);
        }
        const medNames = (input.medicines || [])
          .map((m) => m.brandName || m.genericName)
          .filter(Boolean);
        if (medNames.length > 0) {
          parts.push(`Prescribed medications: ${medNames.join(", ")}.`);
        }
        const therapyNames = (input.therapies || [])
          .map((t) => t.therapyName)
          .filter(Boolean);
        if (therapyNames.length > 0) {
          parts.push(`Advised therapies/procedures: ${therapyNames.join(", ")}.`);
        }
        if (combinedAdvice) {
          parts.push(`Advice & follow-up: ${combinedAdvice.replace(/\n+/g, "; ")}.`);
        } else if (normalizedFollowUp) {
          parts.push(`Follow-up scheduled for ${normalizedFollowUp}.`);
        }
        formalClinicalSummary = parts.join(" ");
      }

      const workupPayload: Record<string, unknown> = {
        source: "AI_COPILOT_SUMMARY",
        capturedAt: new Date().toISOString(),
        clinicalSummary: formalClinicalSummary || null,
        chiefComplaint: input.chiefComplaint || null,
        symptoms: input.symptoms || [],
        diagnosis: input.diagnosis || null,
        therapies: (input.therapies || []).map((t) =>
          [t.therapyName, t.frequency, t.duration].filter(Boolean).join(" • ")
        ),
        billableServices: (input.billableItems || []).map((b) =>
          `${b.description}${b.quantity && b.quantity > 1 ? ` ×${b.quantity}` : ""}`
        ),
        medicationsSummary: (input.medicines || []).map((m) =>
          [m.brandName || m.genericName, m.dosage, m.frequency, m.durationDays ? `${m.durationDays}d` : ""]
            .filter(Boolean)
            .join(" · ")
        ),
        // Stored strictly internally for clinician audit — NEVER rendered on patient-shareable printouts
        ...(input.rawTranscript?.trim()
          ? { internalDictationTranscript: input.rawTranscript.trim() }
          : {}),
        ...(input.missingInfoWarnings?.length
          ? { clinicalAlerts: input.missingInfoWarnings }
          : {}),
      };

      const targetStatus = input.status || "DRAFT";
      const now = new Date();

      let existingRow: OpdConsultationEntity | undefined;
      if (input.workupId) {
        const [found] = await tx
          .select()
          .from(opdConsultations)
          .where(
            and(
              eq(opdConsultations.id, input.workupId),
              eq(opdConsultations.organizationId, clinicId),
              eq(opdConsultations.patientId, input.patientId)
            )
          )
          .limit(1);
        existingRow = found;
      } else if (input.appointmentId) {
        const [found] = await tx
          .select()
          .from(opdConsultations)
          .where(
            and(
              eq(opdConsultations.organizationId, clinicId),
              eq(opdConsultations.appointmentId, input.appointmentId),
              eq(opdConsultations.workupReason, "GENERAL_OPD")
            )
          )
          .limit(1);
        existingRow = found;
      }

      if (existingRow) {
        const [updated] = await tx
          .update(opdConsultations)
          .set({
            doctorRecordId: resolvedDoctorRecordId ?? existingRow.doctorRecordId,
            branchId: resolvedBranchId ?? existingRow.branchId,
            chiefComplaints:
              combinedComplaints.length > 0 ? combinedComplaints : existingRow.chiefComplaints,
            historyOfPresentIllness:
              formalClinicalSummary || existingRow.historyOfPresentIllness,
            diagnoses: diagnosesList.length > 0 ? diagnosesList : existingRow.diagnoses,
            advice: combinedAdvice ?? existingRow.advice,
            followUpDate: normalizedFollowUp ?? existingRow.followUpDate,
            workupDataJson: {
              ...(existingRow.workupDataJson || {}),
              ...workupPayload,
            },
            status: targetStatus,
            finalizedAt: targetStatus === "FINALIZED" ? now : existingRow.finalizedAt,
            updatedAt: now,
          })
          .where(
            and(
              eq(opdConsultations.id, existingRow.id),
              eq(opdConsultations.organizationId, clinicId)
            )
          )
          .returning();
        if (targetStatus === "FINALIZED" && input.therapies && input.therapies.length > 0) {
          await this.ensureCarePlanFromOpdTherapies(tx, clinicId, updated, input.therapies, now);
        }
        return updated;
      }

      const [created] = await tx
        .insert(opdConsultations)
        .values({
          consultationNumber: generateConsultationNumber(),
          organizationId: clinicId,
          branchId: resolvedBranchId,
          patientId: input.patientId,
          doctorRecordId: resolvedDoctorRecordId,
          appointmentId: input.appointmentId || null,
          consultationDate,
          workupReason: "GENERAL_OPD",
          workupDataJson: workupPayload,
          status: targetStatus,
          finalizedAt: targetStatus === "FINALIZED" ? now : null,
          chiefComplaints: combinedComplaints,
          historyOfPresentIllness: formalClinicalSummary || null,
          diagnoses: diagnosesList,
          advice: combinedAdvice,
          followUpDate: normalizedFollowUp,
        })
        .returning();

      if (targetStatus === "FINALIZED" && input.therapies && input.therapies.length > 0) {
        await this.ensureCarePlanFromOpdTherapies(tx, clinicId, created, input.therapies, now);
      }

      return created;
    });
  }

  /**
   * Creates a DRAFT care plan linked to the finalized OPD consultation when therapies were
   * prescribed. Idempotent per consultation (one care plan per OPD consultation).
   */
  private static async ensureCarePlanFromOpdTherapies(
    tx: DbTransaction,
    clinicId: string,
    consultation: OpdConsultationEntity,
    therapies: Array<{
      therapyName: string;
      frequency?: string;
      duration?: string;
      instructions?: string;
    }>,
    now: Date
  ): Promise<void> {
    const clean = therapies
      .map((t) => ({
        therapyName: (t.therapyName || "").trim(),
        frequency: t.frequency?.trim() || undefined,
        duration: t.duration?.trim() || undefined,
        instructions: t.instructions?.trim() || undefined,
      }))
      .filter((t) => t.therapyName.length > 0);
    if (clean.length === 0 || !consultation.doctorRecordId) return;

    const [existingPlan] = await tx
      .select({ id: carePlans.id })
      .from(carePlans)
      .where(
        and(
          eq(carePlans.organizationId, clinicId),
          eq(carePlans.opdConsultationId, consultation.id)
        )
      )
      .limit(1);
    if (existingPlan) return;

    let department = "General OPD";
    let appointmentTypeId: string | null = null;
    if (consultation.appointmentId) {
      const [apptRow] = await tx
        .select({
          department: appointments.department,
          appointmentTypeId: appointments.appointmentTypeId,
        })
        .from(appointments)
        .where(
          and(
            eq(appointments.organizationId, clinicId),
            eq(appointments.id, consultation.appointmentId)
          )
        )
        .limit(1);
      if (apptRow) {
        department = apptRow.department || department;
        appointmentTypeId = apptRow.appointmentTypeId ?? null;
      }
    }

    await tx.insert(carePlans).values({
      organizationId: clinicId,
      branchId: consultation.branchId,
      patientId: consultation.patientId,
      doctorId: consultation.doctorRecordId,
      appointmentTypeId,
      department,
      planName: `${clean[0].therapyName} Care Plan`,
      status: "DRAFT",
      totalSessions: 0,
      source: "OPD_CONSULTATION",
      opdConsultationId: consultation.id,
      therapiesJson: clean,
      createdAt: now,
      updatedAt: now,
    });
  }
}
