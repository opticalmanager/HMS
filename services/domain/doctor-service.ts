import "server-only";
import crypto from "node:crypto";
import { eq, and, desc, asc, sql, gte, isNotNull, isNull, inArray } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import {
  doctors,
  doctorBranchAssignments,
  type DoctorEntity,
  type DoctorBranchAssignmentEntity,
} from "@/db/schema/doctors";
import { branches } from "@/db/schema/branches";
import { organizations } from "@/db/schema/organizations";
import { clinicProfiles } from "@/db/schema/clinic-profiles";
import { agentAuditLog } from "@/db/schema/audit";
import { appointmentTypes } from "@/db/schema/appointment-types";
import { getOrSetCache, invalidateCachePrefix } from "@/lib/server-cache";
import { isPractitionerEligibleForType } from "./appointment-type-service";
import { normalizePhoneE164 } from "@/lib/phone";
import { AgentRateLimitError } from "@/lib/agent-auth";
import type { z } from "zod";
import type {
  createDoctorSchema,
  updateDoctorSchema,
  upsertDoctorBranchAssignmentSchema,
} from "@/lib/validations/master-data";

export type PublicDoctorEntity = Omit<DoctorEntity, "agentToken"> & {
  hasAgentToken: boolean;
};

export interface DoctorWithAssignments extends PublicDoctorEntity {
  branchAssignments: DoctorBranchAssignmentEntity[];
}

const PUBLIC_DOCTOR_SELECTION = {
  id: doctors.id,
  organizationId: doctors.organizationId,
  userId: doctors.userId,
  primaryBranchId: doctors.primaryBranchId,
  fullName: doctors.fullName,
  roleTitle: doctors.roleTitle,
  specialty: doctors.specialty,
  phoneE164: doctors.phoneE164,
  consultationFee: doctors.consultationFee,
  minAdvanceNoticeHours: doctors.minAdvanceNoticeHours,
  isVisitingConsultant: doctors.isVisitingConsultant,
  coveredAppointmentTypeCodes: doctors.coveredAppointmentTypeCodes,
  blockedAppointmentTypeCodes: doctors.blockedAppointmentTypeCodes,
  notes: doctors.notes,
  isActive: doctors.isActive,
  agentTokenCreatedAt: doctors.agentTokenCreatedAt,
  agentEnabled: doctors.agentEnabled,
  whatsappPhone: doctors.whatsappPhone,
  createdAt: doctors.createdAt,
  updatedAt: doctors.updatedAt,
  hasAgentToken: sql<boolean>`(${doctors.agentToken} IS NOT NULL)`.as("has_agent_token"),
};

function toPublicDoctor(row: DoctorEntity): PublicDoctorEntity {
  const { agentToken, ...rest } = row;
  return {
    ...rest,
    hasAgentToken: Boolean(agentToken),
  };
}

export function normalizeWhatsappDigits(raw: string | null | undefined): string | null {
  if (!raw || !raw.trim()) return null;
  const digits = raw.replace(/\D/g, "");
  if (!digits) return null;
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    return `91${digits}`;
  }
  if (digits.length === 11 && digits.startsWith("0") && /^0[6-9]\d{9}$/.test(digits)) {
    return `91${digits.slice(1)}`;
  }
  if (digits.length < 10 || digits.length > 15) {
    throw new DoctorReferenceError(
      "WhatsApp phone must contain 10 to 15 digits (e.g. 918699381887)."
    );
  }
  return digits;
}

export class DoctorReferenceError extends Error {
  code = "DOCTOR_INVALID_REF";
  status = 400;
  constructor(message: string) {
    super(message);
    this.name = "DoctorReferenceError";
  }
}

export class DoctorService {
  /**
   * Lists all doctors for a clinic organization (never exposing agent_token).
   */
  static async listDoctors(
    organizationId: string,
    options: { isActiveOnly?: boolean } = {}
  ): Promise<PublicDoctorEntity[]> {
    const cacheKey = `clinic:${organizationId}:doctors:${Boolean(options.isActiveOnly)}`;
    return getOrSetCache(cacheKey, 60_000, async () => {
      const conditions = [eq(doctors.organizationId, organizationId)];
      if (options.isActiveOnly) {
        conditions.push(eq(doctors.isActive, true));
      }

      return db
        .select(PUBLIC_DOCTOR_SELECTION)
        .from(doctors)
        .where(and(...conditions))
        .orderBy(asc(doctors.createdAt), asc(doctors.fullName));
    });
  }

  /**
   * Lists doctors along with their branch assignment matrix, optionally filtered by branchId
   * and/or appointmentTypeId (applying SOP practitioner eligibility & exclusion rules).
   */
  static async listDoctorsWithAssignments(
    organizationId: string,
    options: { isActiveOnly?: boolean; branchId?: string; appointmentTypeId?: string } = {}
  ): Promise<DoctorWithAssignments[]> {
    const cacheKey = `clinic:${organizationId}:doctors_assign:${Boolean(options.isActiveOnly)}:${options.branchId ?? "all"}:${options.appointmentTypeId ?? "all"}`;
    return getOrSetCache(cacheKey, 60_000, async () => {
      const docList = await this.listDoctors(organizationId, {
        isActiveOnly: options.isActiveOnly,
      });

      const assignmentConditions = [eq(doctorBranchAssignments.organizationId, organizationId)];
      if (options.branchId) {
        assignmentConditions.push(eq(doctorBranchAssignments.branchId, options.branchId));
      }

      const assignments = await db
        .select()
        .from(doctorBranchAssignments)
        .where(and(...assignmentConditions))
        .orderBy(desc(doctorBranchAssignments.createdAt));

      const byDoctor = new Map<string, DoctorBranchAssignmentEntity[]>();
      for (const a of assignments) {
        const list = byDoctor.get(a.doctorId) ?? [];
        list.push(a);
        byDoctor.set(a.doctorId, list);
      }

      let result: DoctorWithAssignments[] = docList.map((doc) => ({
        ...doc,
        branchAssignments: byDoctor.get(doc.id) ?? [],
      }));

      if (options.branchId) {
        result = result.filter((doc) =>
          doc.branchAssignments.some(
            (a) => a.branchId === options.branchId && a.isActive && a.assignmentMode !== "UNAVAILABLE"
          )
        );
      }

      if (options.appointmentTypeId) {
        const [at] = await db
          .select()
          .from(appointmentTypes)
          .where(
            and(
              eq(appointmentTypes.organizationId, organizationId),
              eq(appointmentTypes.id, options.appointmentTypeId),
              eq(appointmentTypes.isActive, true)
            )
          )
          .limit(1);

        if (!at) {
          return [];
        }

        result = result.filter((doc) => {
          const branchAssign = options.branchId
            ? doc.branchAssignments.find((a) => a.branchId === options.branchId) ?? null
            : null;
          return isPractitionerEligibleForType({
            appointmentType: at,
            doctor: doc,
            assignment: branchAssign,
            branchId: options.branchId,
          });
        });
      }

      return result;
    });
  }

  /**
   * Finds a doctor by ID with strict tenant isolation (never exposing agent_token).
   */
  static async getDoctorById(
    organizationId: string,
    doctorId: string
  ): Promise<PublicDoctorEntity | null> {
    const [doc] = await db
      .select(PUBLIC_DOCTOR_SELECTION)
      .from(doctors)
      .where(and(eq(doctors.organizationId, organizationId), eq(doctors.id, doctorId)))
      .limit(1);

    return doc || null;
  }

  /**
   * Finds a doctor associated with a specific Better Auth user ID (never exposing agent_token).
   */
  static async getDoctorByUserId(
    organizationId: string,
    userId: string
  ): Promise<PublicDoctorEntity | null> {
    const [doc] = await db
      .select(PUBLIC_DOCTOR_SELECTION)
      .from(doctors)
      .where(and(eq(doctors.organizationId, organizationId), eq(doctors.userId, userId)))
      .limit(1);

    return doc || null;
  }

  /**
   * Registers a new doctor under a clinic organization.
   */
  static async createDoctor(
    organizationId: string,
    input: z.input<typeof createDoctorSchema> & Partial<z.output<typeof createDoctorSchema>>
  ): Promise<PublicDoctorEntity> {
    const normalizedPhone = input.phone ? normalizePhoneE164(input.phone) : null;

    if (input.primaryBranchId) {
      const [branch] = await db
        .select({ id: branches.id })
        .from(branches)
        .where(and(eq(branches.organizationId, organizationId), eq(branches.id, input.primaryBranchId)))
        .limit(1);
      if (!branch) {
        throw new DoctorReferenceError("Primary branch does not belong to this clinic.");
      }
    }

    const [newDoc] = await db
      .insert(doctors)
      .values({
        organizationId,
        userId: input.userId || null,
        primaryBranchId: input.primaryBranchId || null,
        fullName: input.fullName.trim(),
        roleTitle: input.roleTitle?.trim() || null,
        specialty: input.specialty.trim(),
        phoneE164: normalizedPhone,
        consultationFee: input.consultationFee !== undefined ? String(input.consultationFee) : "500.00",
        minAdvanceNoticeHours: input.minAdvanceNoticeHours ?? 0,
        isVisitingConsultant: input.isVisitingConsultant ?? false,
        coveredAppointmentTypeCodes: input.coveredAppointmentTypeCodes ?? [],
        blockedAppointmentTypeCodes: input.blockedAppointmentTypeCodes ?? [],
        notes: input.notes?.trim() || null,
        isActive: input.isActive ?? true,
      })
      .returning();

    invalidateCachePrefix(`clinic:${organizationId}:doctors`);
    return toPublicDoctor(newDoc);
  }

  /**
   * Updates an existing doctor under a clinic organization.
   */
  static async updateDoctor(
    organizationId: string,
    doctorId: string,
    input: z.infer<typeof updateDoctorSchema>
  ): Promise<PublicDoctorEntity | null> {
    if (input.primaryBranchId) {
      const [branch] = await db
        .select({ id: branches.id })
        .from(branches)
        .where(and(eq(branches.organizationId, organizationId), eq(branches.id, input.primaryBranchId)))
        .limit(1);
      if (!branch) {
        throw new DoctorReferenceError("Primary branch does not belong to this clinic.");
      }
    }

    const updateValues: Partial<typeof doctors.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (input.fullName !== undefined) updateValues.fullName = input.fullName.trim();
    if (input.roleTitle !== undefined) updateValues.roleTitle = input.roleTitle?.trim() || null;
    if (input.specialty !== undefined) updateValues.specialty = input.specialty.trim();
    if (input.phone !== undefined) {
      updateValues.phoneE164 = input.phone ? normalizePhoneE164(input.phone) : null;
    }
    if (input.consultationFee !== undefined) updateValues.consultationFee = input.consultationFee;
    if (input.userId !== undefined) updateValues.userId = input.userId || null;
    if (input.primaryBranchId !== undefined) updateValues.primaryBranchId = input.primaryBranchId || null;
    if (input.minAdvanceNoticeHours !== undefined) {
      updateValues.minAdvanceNoticeHours = input.minAdvanceNoticeHours;
    }
    if (input.isVisitingConsultant !== undefined) {
      updateValues.isVisitingConsultant = input.isVisitingConsultant;
    }
    if (input.coveredAppointmentTypeCodes !== undefined) {
      updateValues.coveredAppointmentTypeCodes = input.coveredAppointmentTypeCodes;
    }
    if (input.blockedAppointmentTypeCodes !== undefined) {
      updateValues.blockedAppointmentTypeCodes = input.blockedAppointmentTypeCodes;
    }
    if (input.notes !== undefined) updateValues.notes = input.notes?.trim() || null;
    if (input.isActive !== undefined) updateValues.isActive = input.isActive;

    const [updated] = await db
      .update(doctors)
      .set(updateValues)
      .where(and(eq(doctors.organizationId, organizationId), eq(doctors.id, doctorId)))
      .returning();

    invalidateCachePrefix(`clinic:${organizationId}:doctors`);
    return updated ? toPublicDoctor(updated) : null;
  }

  /**
   * Updates WhatsApp Assistant settings (digits-only phone & enable/disable kill switch).
   */
  static async updateDoctorAgentSettings(
    organizationId: string,
    doctorId: string,
    input: { whatsappPhone?: string | null; agentEnabled?: boolean }
  ): Promise<PublicDoctorEntity | null> {
    const updateValues: Partial<typeof doctors.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (input.whatsappPhone !== undefined) {
      updateValues.whatsappPhone = normalizeWhatsappDigits(input.whatsappPhone);
    }
    if (input.agentEnabled !== undefined) {
      updateValues.agentEnabled = input.agentEnabled;
    }

    const [updated] = await db
      .update(doctors)
      .set(updateValues)
      .where(and(eq(doctors.organizationId, organizationId), eq(doctors.id, doctorId)))
      .returning();

    invalidateCachePrefix(`clinic:${organizationId}:doctors`);
    return updated ? toPublicDoctor(updated) : null;
  }

  /**
   * Generates or rotates a doctor's 32-byte hex bearer token, immediately invalidating any prior token.
   * Returns plaintext token ONCE for one-time admin display/copy.
   */
  static async rotateDoctorAgentToken(
    organizationId: string,
    doctorId: string
  ): Promise<{ doctor: PublicDoctorEntity; agentToken: string } | null> {
    const newToken = crypto.randomBytes(32).toString("hex");
    const now = new Date();

    const [updated] = await db
      .update(doctors)
      .set({
        agentToken: newToken,
        agentTokenCreatedAt: now,
        updatedAt: now,
      })
      .where(and(eq(doctors.organizationId, organizationId), eq(doctors.id, doctorId)))
      .returning();

    if (!updated) return null;
    invalidateCachePrefix(`clinic:${organizationId}:doctors`);
    return {
      doctor: toPublicDoctor(updated),
      agentToken: newToken,
    };
  }

  /**
   * Lists doctor-branch assignments strictly scoped by organization.
   */
  static async listBranchAssignments(
    organizationId: string,
    options: { doctorId?: string; branchId?: string } = {}
  ): Promise<DoctorBranchAssignmentEntity[]> {
    const conditions = [eq(doctorBranchAssignments.organizationId, organizationId)];
    if (options.doctorId) {
      conditions.push(eq(doctorBranchAssignments.doctorId, options.doctorId));
    }
    if (options.branchId) {
      conditions.push(eq(doctorBranchAssignments.branchId, options.branchId));
    }

    return db
      .select()
      .from(doctorBranchAssignments)
      .where(and(...conditions))
      .orderBy(asc(doctorBranchAssignments.createdAt));
  }

  /**
   * Upserts a practitioner's assignment mode & overrides for a specific branch.
   */
  static async upsertBranchAssignment(
    organizationId: string,
    input: z.input<typeof upsertDoctorBranchAssignmentSchema>
  ): Promise<DoctorBranchAssignmentEntity> {
    const [doc] = await db
      .select({ id: doctors.id })
      .from(doctors)
      .where(and(eq(doctors.organizationId, organizationId), eq(doctors.id, input.doctorId)))
      .limit(1);
    if (!doc) {
      throw new DoctorReferenceError("Doctor does not belong to this clinic.");
    }

    const [branch] = await db
      .select({ id: branches.id })
      .from(branches)
      .where(and(eq(branches.organizationId, organizationId), eq(branches.id, input.branchId)))
      .limit(1);
    if (!branch) {
      throw new DoctorReferenceError("Branch does not belong to this clinic.");
    }

    const now = new Date();
    const values = {
      organizationId,
      doctorId: input.doctorId,
      branchId: input.branchId,
      assignmentMode: input.assignmentMode ?? "PRIMARY",
      allowedAppointmentTypeCodes: input.allowedAppointmentTypeCodes ?? [],
      minNoticeHours: input.minNoticeHours ?? 0,
      isActive: input.isActive ?? true,
      notes: input.notes?.trim() || null,
      updatedAt: now,
    };

    const [upserted] = await db
      .insert(doctorBranchAssignments)
      .values({ ...values, createdAt: now })
      .onConflictDoUpdate({
        target: [
          doctorBranchAssignments.organizationId,
          doctorBranchAssignments.doctorId,
          doctorBranchAssignments.branchId,
        ],
        set: values,
      })
      .returning();

    invalidateCachePrefix(`clinic:${organizationId}:doctors`);
    return upserted;
  }

  /**
   * Removes a practitioner-branch assignment.
   */
  static async deleteBranchAssignment(
    organizationId: string,
    doctorId: string,
    branchId: string
  ): Promise<boolean> {
    const deleted = await db
      .delete(doctorBranchAssignments)
      .where(
        and(
          eq(doctorBranchAssignments.organizationId, organizationId),
          eq(doctorBranchAssignments.doctorId, doctorId),
          eq(doctorBranchAssignments.branchId, branchId)
        )
      )
      .returning();

    invalidateCachePrefix(`clinic:${organizationId}:doctors`);
    return deleted.length > 0;
  }

  /**
   * Lists every active, agent-enabled doctor with a valid WhatsApp phone and token
   * for Hermes self-provisioning, enforcing a 10 req/min/source rate limit and
   * writing an immutable `agent_token_sync` audit entry.
   */
  static async syncDoctorAgentTokens(params: {
    ipAddress: string | null;
    rateLimitPerMinute?: number;
  }): Promise<{
    generatedAt: string;
    doctors: Array<{
      doctorId: string;
      fullName: string;
      whatsappPhone: string;
      agentToken: string;
      agentEnabled: boolean;
      branchCode: string | null;
      timezone: string;
    }>;
  }> {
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
          eq(agentAuditLog.action, "agent_token_sync"),
          gte(agentAuditLog.createdAt, windowStart),
          ipFilter
        )
      );

    if ((rateRes?.count ?? 0) >= rateLimit) {
      throw new AgentRateLimitError(`Rate limit exceeded (${rateLimit} requests/minute).`);
    }

    const rows = await db
      .select({
        doctorId: doctors.id,
        organizationId: doctors.organizationId,
        fullName: doctors.fullName,
        whatsappPhone: doctors.whatsappPhone,
        agentToken: doctors.agentToken,
        agentEnabled: doctors.agentEnabled,
        primaryBranchId: doctors.primaryBranchId,
        primaryBranchCode: branches.branchCode,
        primaryBranchTimezone: branches.timezone,
        clinicTimezone: clinicProfiles.timezone,
      })
      .from(doctors)
      .innerJoin(organizations, eq(doctors.organizationId, organizations.id))
      .leftJoin(clinicProfiles, eq(doctors.organizationId, clinicProfiles.organizationId))
      .leftJoin(branches, eq(doctors.primaryBranchId, branches.id))
      .where(
        and(
          eq(doctors.agentEnabled, true),
          isNotNull(doctors.agentToken),
          isNotNull(doctors.whatsappPhone),
          eq(doctors.isActive, true),
          eq(organizations.isActive, true)
        )
      )
      .orderBy(asc(doctors.fullName), asc(doctors.id));

    const missingPrimaryIds = rows
      .filter((r) => !r.primaryBranchId)
      .map((r) => r.doctorId);

    const fallbackBranches = new Map<
      string,
      { branchCode: string | null; timezone: string | null }
    >();

    if (missingPrimaryIds.length > 0) {
      const assigned = await db
        .select({
          doctorId: doctorBranchAssignments.doctorId,
          branchCode: branches.branchCode,
          timezone: branches.timezone,
        })
        .from(doctorBranchAssignments)
        .innerJoin(branches, eq(doctorBranchAssignments.branchId, branches.id))
        .where(
          and(
            inArray(doctorBranchAssignments.doctorId, missingPrimaryIds),
            eq(doctorBranchAssignments.isActive, true)
          )
        )
        .orderBy(asc(branches.createdAt));

      for (const item of assigned) {
        if (!fallbackBranches.has(item.doctorId)) {
          fallbackBranches.set(item.doctorId, {
            branchCode: item.branchCode,
            timezone: item.timezone,
          });
        }
      }
    }

    const issued: Array<{
      doctorId: string;
      fullName: string;
      whatsappPhone: string;
      agentToken: string;
      agentEnabled: boolean;
      branchCode: string | null;
      timezone: string;
    }> = [];
    const orgIds = new Set<string>();

    for (const row of rows) {
      const digitsOnlyPhone = (row.whatsappPhone ?? "").replace(/\D/g, "");
      if (!digitsOnlyPhone || !row.agentToken) continue;

      const fallback = fallbackBranches.get(row.doctorId);
      const branchCode = row.primaryBranchCode ?? fallback?.branchCode ?? null;
      const timezone =
        row.primaryBranchTimezone || fallback?.timezone || row.clinicTimezone || "Asia/Kolkata";

      orgIds.add(row.organizationId);
      issued.push({
        doctorId: row.doctorId,
        fullName: row.fullName,
        whatsappPhone: digitsOnlyPhone,
        agentToken: row.agentToken,
        agentEnabled: row.agentEnabled,
        branchCode,
        timezone,
      });
    }

    await db.insert(agentAuditLog).values({
      organizationId: orgIds.size === 1 ? Array.from(orgIds)[0] : null,
      doctorId: null,
      action: "agent_token_sync",
      payloadJson: { count: issued.length },
      ipAddress: params.ipAddress,
    });

    for (const doc of issued) {
      console.info(`[agent-token-sync] doctorId=${doc.doctorId} token issued`);
    }

    return {
      generatedAt: new Date().toISOString(),
      doctors: issued,
    };
  }
}
