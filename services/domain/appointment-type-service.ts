import "server-only";
import { eq, and, asc, inArray } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import {
  appointmentTypes,
  type AppointmentTypeEntity,
} from "@/db/schema/appointment-types";
import { branches } from "@/db/schema/branches";
import { doctors, doctorBranchAssignments, type DoctorEntity, type DoctorBranchAssignmentEntity } from "@/db/schema/doctors";
import { serviceTariffs } from "@/db/schema/catalog";
import type { z } from "zod";
import type {
  createAppointmentTypeSchema,
  updateAppointmentTypeSchema,
} from "@/lib/validations/master-data";

export class AppointmentTypeConflictError extends Error {
  code = "APPOINTMENT_TYPE_CONFLICT";
  status = 409;
  constructor(message: string) {
    super(message);
    this.name = "AppointmentTypeConflictError";
  }
}

export class AppointmentTypeValidationError extends Error {
  code = "APPOINTMENT_TYPE_INVALID_REF";
  status = 400;
  constructor(message: string) {
    super(message);
    this.name = "AppointmentTypeValidationError";
  }
}

export function isPractitionerEligibleForType(params: {
  appointmentType: AppointmentTypeEntity;
  doctor: Pick<
    DoctorEntity,
    "id" | "isActive" | "blockedAppointmentTypeCodes" | "coveredAppointmentTypeCodes"
  >;
  assignment?: DoctorBranchAssignmentEntity | null;
  branchId?: string;
}): boolean {
  const { appointmentType, doctor, assignment, branchId } = params;

  if (!appointmentType.isActive || !doctor.isActive) return false;

  // 1. Branch restriction on appointmentType
  const allowedBranchIds = appointmentType.allowedBranchIds || [];
  if (branchId && allowedBranchIds.length > 0 && !allowedBranchIds.includes(branchId)) {
    return false;
  }

  // 2. Doctor explicit exclusions (e.g., Kartik does not cover Neuro Rehab, Custom Ocular, Low Vision)
  const blockedCodes = doctor.blockedAppointmentTypeCodes || [];
  if (blockedCodes.includes(appointmentType.code)) {
    return false;
  }

  // 3. Doctor explicit covered list (if non-empty)
  const coveredCodes = doctor.coveredAppointmentTypeCodes || [];
  if (coveredCodes.length > 0 && !coveredCodes.includes(appointmentType.code)) {
    return false;
  }

  // 4. Branch assignment matrix constraints
  if (branchId) {
    if (!assignment || !assignment.isActive || assignment.assignmentMode === "UNAVAILABLE") {
      return false;
    }
    const branchAllowedCodes = assignment.allowedAppointmentTypeCodes || [];
    if (branchAllowedCodes.length > 0 && !branchAllowedCodes.includes(appointmentType.code)) {
      return false;
    }
  }

  // 5. Appointment type practitioner rule
  const allowedDocIds = appointmentType.allowedDoctorIds || [];
  switch (appointmentType.practitionerRule) {
    case "REQUIRED":
      if (appointmentType.preferredDoctorId && doctor.id !== appointmentType.preferredDoctorId) {
        return false;
      }
      if (allowedDocIds.length > 0 && !allowedDocIds.includes(doctor.id)) {
        return false;
      }
      return true;
    case "SPECIFIC_LIST":
      if (allowedDocIds.length > 0 && !allowedDocIds.includes(doctor.id)) {
        return false;
      }
      return true;
    case "PREFERRED":
      if (allowedDocIds.length > 0 && !allowedDocIds.includes(doctor.id)) {
        return false;
      }
      return true;
    case "ANY_AVAILABLE":
    default:
      if (allowedDocIds.length > 0 && !allowedDocIds.includes(doctor.id)) {
        return false;
      }
      return true;
  }
}

export class AppointmentTypeService {
  private static async validateTenantReferences(
    organizationId: string,
    input: {
      allowedBranchIds?: string[];
      allowedDoctorIds?: string[];
      preferredDoctorId?: string | null;
      defaultTariffId?: string | null;
    }
  ): Promise<void> {
    if (input.allowedBranchIds && input.allowedBranchIds.length > 0) {
      const foundBranches = await db
        .select({ id: branches.id })
        .from(branches)
        .where(and(eq(branches.organizationId, organizationId), inArray(branches.id, input.allowedBranchIds)));
      if (foundBranches.length !== new Set(input.allowedBranchIds).size) {
        throw new AppointmentTypeValidationError("One or more branch IDs do not belong to this clinic.");
      }
    }

    if (input.allowedDoctorIds && input.allowedDoctorIds.length > 0) {
      const foundDoctors = await db
        .select({ id: doctors.id })
        .from(doctors)
        .where(and(eq(doctors.organizationId, organizationId), inArray(doctors.id, input.allowedDoctorIds)));
      if (foundDoctors.length !== new Set(input.allowedDoctorIds).size) {
        throw new AppointmentTypeValidationError("One or more doctor IDs do not belong to this clinic.");
      }
    }

    if (input.preferredDoctorId) {
      const [doc] = await db
        .select({ id: doctors.id })
        .from(doctors)
        .where(and(eq(doctors.organizationId, organizationId), eq(doctors.id, input.preferredDoctorId)))
        .limit(1);
      if (!doc) {
        throw new AppointmentTypeValidationError("Preferred doctor does not belong to this clinic.");
      }
    }

    if (input.defaultTariffId) {
      const [tariff] = await db
        .select({ id: serviceTariffs.id })
        .from(serviceTariffs)
        .where(and(eq(serviceTariffs.organizationId, organizationId), eq(serviceTariffs.id, input.defaultTariffId)))
        .limit(1);
      if (!tariff) {
        throw new AppointmentTypeValidationError("Default service tariff does not belong to this clinic.");
      }
    }
  }

  static async listAppointmentTypes(
    organizationId: string,
    options: { isActiveOnly?: boolean; branchId?: string; doctorId?: string } = {}
  ): Promise<AppointmentTypeEntity[]> {
    const conditions = [eq(appointmentTypes.organizationId, organizationId)];
    if (options.isActiveOnly) {
      conditions.push(eq(appointmentTypes.isActive, true));
    }

    const allTypes = await db
      .select()
      .from(appointmentTypes)
      .where(and(...conditions))
      .orderBy(asc(appointmentTypes.displayOrder), asc(appointmentTypes.name));

    let filtered = allTypes;

    if (options.branchId) {
      filtered = filtered.filter((t) => {
        const branchIds = t.allowedBranchIds || [];
        return branchIds.length === 0 || branchIds.includes(options.branchId!);
      });
    }

    if (options.doctorId) {
      const [doc] = await db
        .select()
        .from(doctors)
        .where(and(eq(doctors.organizationId, organizationId), eq(doctors.id, options.doctorId)))
        .limit(1);

      if (!doc) {
        return [];
      }

      let assignment: DoctorBranchAssignmentEntity | null = null;
      if (options.branchId) {
        const [a] = await db
          .select()
          .from(doctorBranchAssignments)
          .where(
            and(
              eq(doctorBranchAssignments.organizationId, organizationId),
              eq(doctorBranchAssignments.doctorId, options.doctorId),
              eq(doctorBranchAssignments.branchId, options.branchId)
            )
          )
          .limit(1);
        assignment = a || null;
      }

      filtered = filtered.filter((t) =>
        isPractitionerEligibleForType({
          appointmentType: t,
          doctor: doc,
          assignment,
          branchId: options.branchId,
        })
      );
    }

    return filtered;
  }

  static async getAppointmentTypeById(
    organizationId: string,
    id: string
  ): Promise<AppointmentTypeEntity | null> {
    const [row] = await db
      .select()
      .from(appointmentTypes)
      .where(and(eq(appointmentTypes.organizationId, organizationId), eq(appointmentTypes.id, id)))
      .limit(1);
    return row || null;
  }

  static async getAppointmentTypeByCode(
    organizationId: string,
    code: string
  ): Promise<AppointmentTypeEntity | null> {
    const normalized = code.trim().toUpperCase();
    const [row] = await db
      .select()
      .from(appointmentTypes)
      .where(and(eq(appointmentTypes.organizationId, organizationId), eq(appointmentTypes.code, normalized)))
      .limit(1);
    return row || null;
  }

  private static validateBusinessRules(params: {
    code: string;
    durationMinutes: number;
    durationMaxMinutes: number | null;
    practitionerRule: AppointmentTypeEntity["practitionerRule"];
    preferredDoctorId: string | null;
    allowedDoctorIds: string[];
  }): void {
    if (params.code.length < 2) {
      throw new AppointmentTypeValidationError(
        "Appointment type code must contain at least 2 alphanumeric characters."
      );
    }
    if (
      params.durationMaxMinutes !== null &&
      params.durationMaxMinutes < params.durationMinutes
    ) {
      throw new AppointmentTypeValidationError(
        `Max duration (${params.durationMaxMinutes}) must be >= base duration (${params.durationMinutes}).`
      );
    }
    if (
      params.practitionerRule === "REQUIRED" &&
      !params.preferredDoctorId &&
      params.allowedDoctorIds.length === 0
    ) {
      throw new AppointmentTypeValidationError(
        "REQUIRED practitioner rule must specify a preferred doctor or at least one allowed practitioner."
      );
    }
    if (
      params.practitionerRule === "SPECIFIC_LIST" &&
      params.allowedDoctorIds.length === 0
    ) {
      throw new AppointmentTypeValidationError(
        "SPECIFIC_LIST practitioner rule must specify at least one allowed practitioner."
      );
    }
    if (
      params.preferredDoctorId &&
      params.allowedDoctorIds.length > 0 &&
      !params.allowedDoctorIds.includes(params.preferredDoctorId)
    ) {
      throw new AppointmentTypeValidationError(
        "Preferred doctor must be included in allowed practitioners when a restricted list is configured."
      );
    }
  }

  static async createAppointmentType(
    organizationId: string,
    input: z.input<typeof createAppointmentTypeSchema> & Partial<z.output<typeof createAppointmentTypeSchema>>
  ): Promise<AppointmentTypeEntity> {
    const normalizedCode = input.code
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_]/g, "_")
      .replace(/^_+|_+$/g, "");

    const durationMinutes = input.durationMinutes ?? 30;
    const durationMaxMinutes = input.durationMaxMinutes ?? null;
    const practitionerRule = input.practitionerRule ?? "ANY_AVAILABLE";
    const allowedDoctorIds = input.allowedDoctorIds ?? [];
    const preferredDoctorId = input.preferredDoctorId ?? null;

    this.validateBusinessRules({
      code: normalizedCode,
      durationMinutes,
      durationMaxMinutes,
      practitionerRule,
      preferredDoctorId,
      allowedDoctorIds,
    });

    const existing = await this.getAppointmentTypeByCode(organizationId, normalizedCode);
    if (existing) {
      throw new AppointmentTypeConflictError(`Appointment type code '${normalizedCode}' already exists.`);
    }

    await this.validateTenantReferences(organizationId, {
      allowedBranchIds: input.allowedBranchIds,
      allowedDoctorIds,
      preferredDoctorId,
      defaultTariffId: input.defaultTariffId,
    });

    try {
      const [created] = await db
        .insert(appointmentTypes)
        .values({
          organizationId,
          code: normalizedCode,
          name: input.name.trim(),
          category: input.category ?? "CONSULTATION",
          durationMinutes,
          durationMaxMinutes,
          bufferAfterMinutes: input.bufferAfterMinutes ?? 0,
          allowedBranchIds: input.allowedBranchIds ?? [],
          practitionerRule,
          allowedDoctorIds,
          preferredDoctorId,
          preRegMode: input.preRegMode ?? "NONE",
          requiresReferral: input.requiresReferral ?? false,
          requiresExistingPatient: input.requiresExistingPatient ?? false,
          allowExistingOrReferral: input.allowExistingOrReferral ?? false,
          requiresDoctorApproval: input.requiresDoctorApproval ?? false,
          defaultTariffId: input.defaultTariffId ?? null,
          notes: input.notes?.trim() || null,
          displayOrder: input.displayOrder ?? 0,
          isActive: input.isActive ?? true,
        })
        .returning();

      return created;
    } catch (err: unknown) {
      const pgCode = (err as { code?: string; cause?: { code?: string } })?.code ||
        (err as { cause?: { code?: string } })?.cause?.code;
      if (pgCode === "23505") {
        throw new AppointmentTypeConflictError(`Appointment type code '${normalizedCode}' already exists.`);
      }
      throw err;
    }
  }

  static async updateAppointmentType(
    organizationId: string,
    id: string,
    input: z.infer<typeof updateAppointmentTypeSchema>
  ): Promise<AppointmentTypeEntity | null> {
    const existing = await this.getAppointmentTypeById(organizationId, id);
    if (!existing) return null;

    const normalizedCode =
      input.code !== undefined
        ? input.code
            .trim()
            .toUpperCase()
            .replace(/[^A-Z0-9_]/g, "_")
            .replace(/^_+|_+$/g, "")
        : existing.code;

    const effectiveDuration = input.durationMinutes ?? existing.durationMinutes;
    const effectiveMaxDuration =
      input.durationMaxMinutes !== undefined
        ? input.durationMaxMinutes
        : existing.durationMaxMinutes;
    const effectiveRule = input.practitionerRule ?? existing.practitionerRule;
    const effectivePreferredDoctorId =
      input.preferredDoctorId !== undefined
        ? input.preferredDoctorId
        : existing.preferredDoctorId;
    const effectiveAllowedDoctorIds =
      input.allowedDoctorIds !== undefined
        ? input.allowedDoctorIds
        : existing.allowedDoctorIds || [];

    this.validateBusinessRules({
      code: normalizedCode,
      durationMinutes: effectiveDuration,
      durationMaxMinutes: effectiveMaxDuration,
      practitionerRule: effectiveRule,
      preferredDoctorId: effectivePreferredDoctorId,
      allowedDoctorIds: effectiveAllowedDoctorIds,
    });

    if (input.code !== undefined) {
      const conflict = await this.getAppointmentTypeByCode(organizationId, normalizedCode);
      if (conflict && conflict.id !== id) {
        throw new AppointmentTypeConflictError(`Appointment type code '${normalizedCode}' already exists.`);
      }
    }

    await this.validateTenantReferences(organizationId, {
      allowedBranchIds: input.allowedBranchIds,
      allowedDoctorIds: input.allowedDoctorIds,
      preferredDoctorId: input.preferredDoctorId,
      defaultTariffId: input.defaultTariffId,
    });

    const updateValues: Partial<typeof appointmentTypes.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (input.code !== undefined) {
      updateValues.code = normalizedCode;
    }
    if (input.name !== undefined) updateValues.name = input.name.trim();
    if (input.category !== undefined) updateValues.category = input.category;
    if (input.durationMinutes !== undefined) updateValues.durationMinutes = input.durationMinutes;
    if (input.durationMaxMinutes !== undefined) updateValues.durationMaxMinutes = input.durationMaxMinutes;
    if (input.bufferAfterMinutes !== undefined) updateValues.bufferAfterMinutes = input.bufferAfterMinutes;
    if (input.allowedBranchIds !== undefined) updateValues.allowedBranchIds = input.allowedBranchIds;
    if (input.practitionerRule !== undefined) updateValues.practitionerRule = input.practitionerRule;
    if (input.allowedDoctorIds !== undefined) updateValues.allowedDoctorIds = input.allowedDoctorIds;
    if (input.preferredDoctorId !== undefined) updateValues.preferredDoctorId = input.preferredDoctorId;
    if (input.preRegMode !== undefined) updateValues.preRegMode = input.preRegMode;
    if (input.requiresReferral !== undefined) updateValues.requiresReferral = input.requiresReferral;
    if (input.requiresExistingPatient !== undefined) {
      updateValues.requiresExistingPatient = input.requiresExistingPatient;
    }
    if (input.allowExistingOrReferral !== undefined) {
      updateValues.allowExistingOrReferral = input.allowExistingOrReferral;
    }
    if (input.requiresDoctorApproval !== undefined) {
      updateValues.requiresDoctorApproval = input.requiresDoctorApproval;
    }
    if (input.defaultTariffId !== undefined) updateValues.defaultTariffId = input.defaultTariffId;
    if (input.notes !== undefined) updateValues.notes = input.notes?.trim() || null;
    if (input.displayOrder !== undefined) updateValues.displayOrder = input.displayOrder;
    if (input.isActive !== undefined) updateValues.isActive = input.isActive;

    try {
      const [updated] = await db
        .update(appointmentTypes)
        .set(updateValues)
        .where(and(eq(appointmentTypes.organizationId, organizationId), eq(appointmentTypes.id, id)))
        .returning();

      return updated || null;
    } catch (err: unknown) {
      const pgCode = (err as { code?: string; cause?: { code?: string } })?.code ||
        (err as { cause?: { code?: string } })?.cause?.code;
      if (pgCode === "23505") {
        throw new AppointmentTypeConflictError(`Appointment type code '${normalizedCode}' already exists.`);
      }
      throw err;
    }
  }

  static async deactivateAppointmentType(
    organizationId: string,
    id: string
  ): Promise<AppointmentTypeEntity | null> {
    const [updated] = await db
      .update(appointmentTypes)
      .set({ isActive: false, updatedAt: new Date() })
      .where(and(eq(appointmentTypes.organizationId, organizationId), eq(appointmentTypes.id, id)))
      .returning();

    return updated || null;
  }
}
