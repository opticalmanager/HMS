import "server-only";
import crypto from "node:crypto";
import { eq, and, desc } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import {
  opdConsultations,
  type OpdConsultationEntity,
} from "@/db/schema/clinical";
import { appointments } from "@/db/schema/appointments";
import { appointmentTypes } from "@/db/schema/appointment-types";
import { patients } from "@/db/schema/patients";
import { doctors } from "@/db/schema/doctors";
import { branches } from "@/db/schema/branches";
import {
  type OpdWorkupReason,
  validateWorkupData,
  inferWorkupReasonFromAppointmentType,
} from "@/lib/validations/opd-workup";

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

  /**
   * Lists historical OPD workup records for a patient in this clinic.
   */
  static async listPatientWorkupHistory(
    clinicId: string,
    patientId: string,
    limit = 20
  ): Promise<OpdConsultationEntity[]> {
    return db
      .select()
      .from(opdConsultations)
      .where(
        and(
          eq(opdConsultations.organizationId, clinicId),
          eq(opdConsultations.patientId, patientId)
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
    input: UpsertOpdConsultationInput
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

      // 3. Check if a consultation already exists for this (appointmentId, workupReason)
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
    consultationId: string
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

      if (!existing) {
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
            updatedAt: now,
          })
          .where(
            and(
              eq(appointments.id, existing.appointmentId),
              eq(appointments.organizationId, clinicId)
            )
          );
      }

      return updated;
    });
  }
}
