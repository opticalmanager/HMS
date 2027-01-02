import "server-only";
import { eq, and, asc } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { branches, type Branch, type OperatingHoursMap } from "@/db/schema/branches";
import { normalizeClinicPhoneE164 } from "@/lib/phone";
import { getOrSetCache, invalidateCachePrefix } from "@/lib/server-cache";
import type { z } from "zod";
import type { createBranchSchema, updateBranchSchema } from "@/lib/validations/master-data";

export class BranchConflictError extends Error {
  code = "BRANCH_CONFLICT";
  status = 409;
  constructor(message: string) {
    super(message);
    this.name = "BranchConflictError";
  }
}

export class BranchValidationError extends Error {
  code = "BRANCH_VALIDATION_ERROR";
  status = 400;
  constructor(message: string) {
    super(message);
    this.name = "BranchValidationError";
  }
}

export class BranchNotFoundError extends Error {
  code = "BRANCH_NOT_FOUND";
  status = 404;
  constructor(message = "Branch not found") {
    super(message);
    this.name = "BranchNotFoundError";
  }
}

export const DEFAULT_BRANCH_OPERATING_HOURS: OperatingHoursMap = {
  monday: { start: "09:30", end: "19:00", enabled: true },
  tuesday: { start: "09:30", end: "19:00", enabled: true },
  wednesday: { start: "09:30", end: "19:00", enabled: true },
  thursday: { start: "09:30", end: "19:00", enabled: true },
  friday: { start: "09:30", end: "19:00", enabled: true },
  saturday: { start: "09:30", end: "19:00", enabled: true },
  sunday: { start: "09:30", end: "19:00", enabled: false },
};

export class BranchService {
  static async listBranches(
    organizationId: string,
    options: { isActiveOnly?: boolean; branchType?: "PRIMARY" | "OUTSTATION" } = {}
  ): Promise<Branch[]> {
    const cacheKey = `clinic:${organizationId}:branches:${Boolean(options.isActiveOnly)}:${options.branchType ?? "ALL"}`;
    return getOrSetCache(cacheKey, 5 * 60_000, async () => {
      const conditions = [eq(branches.organizationId, organizationId)];
      if (options.isActiveOnly) {
        conditions.push(eq(branches.isActive, true));
      }
      if (options.branchType) {
        conditions.push(eq(branches.branchType, options.branchType));
      }

      return db
        .select()
        .from(branches)
        .where(and(...conditions))
        .orderBy(asc(branches.createdAt), asc(branches.name));
    });
  }

  static async getBranchById(organizationId: string, branchId: string): Promise<Branch | null> {
    const [row] = await db
      .select()
      .from(branches)
      .where(and(eq(branches.organizationId, organizationId), eq(branches.id, branchId)))
      .limit(1);

    return row || null;
  }

  static async getBranchByCode(organizationId: string, branchCode: string): Promise<Branch | null> {
    const normalizedCode = branchCode.trim().toUpperCase();
    const [row] = await db
      .select()
      .from(branches)
      .where(and(eq(branches.organizationId, organizationId), eq(branches.branchCode, normalizedCode)))
      .limit(1);

    return row || null;
  }

  static async createBranch(
    organizationId: string,
    input: z.input<typeof createBranchSchema> & Partial<z.output<typeof createBranchSchema>>
  ): Promise<Branch> {
    const normalizedCode = input.branchCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
    if (normalizedCode.length < 2) {
      throw new BranchValidationError("Branch code must contain at least 2 alphanumeric characters.");
    }
    if (input.isPrimary && input.isActive === false) {
      throw new BranchConflictError("Primary HQ branch must be active.");
    }
    const existing = await this.getBranchByCode(organizationId, normalizedCode);
    if (existing) {
      throw new BranchConflictError(`Branch code '${normalizedCode}' already exists for this clinic.`);
    }

    const wabaPhone = input.wabaPhoneNumber
      ? normalizeClinicPhoneE164(input.wabaPhoneNumber)
      : null;
    if (input.wabaPhoneNumber && input.wabaPhoneNumber.trim() && !wabaPhone) {
      throw new BranchValidationError("Invalid WABA phone number format.");
    }

    try {
      return await db.transaction(async (tx) => {
        if (input.isPrimary) {
          await tx
            .update(branches)
            .set({ isPrimary: false, updatedAt: new Date() })
            .where(eq(branches.organizationId, organizationId));
        }

        const [created] = await tx
          .insert(branches)
          .values({
            organizationId,
            name: input.name.trim(),
            branchCode: normalizedCode,
            branchType: input.branchType ?? "PRIMARY",
            isPrimary: input.isPrimary ?? false,
            gstin: input.gstin ? input.gstin.trim().toUpperCase() : null,
            stateCode: input.stateCode ?? "27",
            addressLine1: input.addressLine1.trim(),
            addressLine2: input.addressLine2?.trim() || null,
            city: input.city.trim(),
            pincode: input.pincode.trim(),
            phone: input.phone.trim(),
            wabaPhoneNumber: wabaPhone,
            wabaPhoneNumberId: input.wabaPhoneNumberId?.trim() || null,
            email: input.email ? input.email.trim() : null,
            timezone: input.timezone ?? "Asia/Kolkata",
            operatingHoursJson: input.operatingHoursJson ?? DEFAULT_BRANCH_OPERATING_HOURS,
            advanceBookingWindowDays: input.advanceBookingWindowDays ?? 30,
            visitsPerMonth: input.visitsPerMonth ?? null,
            isActive: input.isActive ?? true,
          })
          .returning();

        return created;
      }).then((created) => {
        invalidateCachePrefix(`clinic:${organizationId}:branches:`);
        return created;
      });
    } catch (err: unknown) {
      const pgCode = (err as { code?: string; cause?: { code?: string } })?.code ||
        (err as { cause?: { code?: string } })?.cause?.code;
      if (pgCode === "23505") {
        throw new BranchConflictError(`Branch code '${normalizedCode}' already exists for this clinic.`);
      }
      throw err;
    }
  }

  static async updateBranch(
    organizationId: string,
    branchId: string,
    input: z.infer<typeof updateBranchSchema>
  ): Promise<Branch | null> {
    const existing = await this.getBranchById(organizationId, branchId);
    if (!existing) {
      return null;
    }

    let normalizedCode: string | undefined;
    if (input.branchCode !== undefined) {
      normalizedCode = input.branchCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
      if (normalizedCode.length < 2) {
        throw new BranchValidationError("Branch code must contain at least 2 alphanumeric characters.");
      }
      const conflict = await this.getBranchByCode(organizationId, normalizedCode);
      if (conflict && conflict.id !== branchId) {
        throw new BranchConflictError(`Branch code '${normalizedCode}' already exists for this clinic.`);
      }
    }

    if (input.isPrimary === true && !existing.isActive && input.isActive !== true) {
      throw new BranchConflictError("Cannot mark an inactive branch as primary. Activate it first.");
    }
    if (input.isActive === false && (existing.isPrimary || input.isPrimary === true)) {
      throw new BranchConflictError(
        "Cannot deactivate the primary HQ branch. Designate another active branch as primary first."
      );
    }

    let resolvedWabaPhone: string | null | undefined = undefined;
    if (input.wabaPhoneNumber !== undefined) {
      if (!input.wabaPhoneNumber || !input.wabaPhoneNumber.trim()) {
        resolvedWabaPhone = null;
      } else {
        resolvedWabaPhone = normalizeClinicPhoneE164(input.wabaPhoneNumber);
        if (!resolvedWabaPhone) {
          throw new BranchValidationError("Invalid WABA phone number format.");
        }
      }
    }

    try {
      return await db.transaction(async (tx) => {
        if (input.isPrimary === true) {
          await tx
            .update(branches)
            .set({ isPrimary: false, updatedAt: new Date() })
            .where(eq(branches.organizationId, organizationId));
        }

        const updateValues: Partial<typeof branches.$inferInsert> = {
          updatedAt: new Date(),
        };

        if (input.name !== undefined) updateValues.name = input.name.trim();
        if (normalizedCode !== undefined) updateValues.branchCode = normalizedCode;
        if (input.branchType !== undefined) updateValues.branchType = input.branchType;
        if (input.isPrimary !== undefined) updateValues.isPrimary = input.isPrimary;
        if (input.gstin !== undefined) updateValues.gstin = input.gstin ? input.gstin.trim().toUpperCase() : null;
        if (input.stateCode !== undefined) updateValues.stateCode = input.stateCode;
        if (input.addressLine1 !== undefined) updateValues.addressLine1 = input.addressLine1.trim();
        if (input.addressLine2 !== undefined) updateValues.addressLine2 = input.addressLine2?.trim() || null;
        if (input.city !== undefined) updateValues.city = input.city.trim();
        if (input.pincode !== undefined) updateValues.pincode = input.pincode.trim();
        if (input.phone !== undefined) updateValues.phone = input.phone.trim();
        if (resolvedWabaPhone !== undefined) updateValues.wabaPhoneNumber = resolvedWabaPhone;
        if (input.wabaPhoneNumberId !== undefined) {
          updateValues.wabaPhoneNumberId = input.wabaPhoneNumberId?.trim() || null;
        }
        if (input.email !== undefined) updateValues.email = input.email ? input.email.trim() : null;
        if (input.timezone !== undefined) updateValues.timezone = input.timezone;
        if (input.operatingHoursJson !== undefined) updateValues.operatingHoursJson = input.operatingHoursJson;
        if (input.advanceBookingWindowDays !== undefined) {
          updateValues.advanceBookingWindowDays = input.advanceBookingWindowDays;
        }
        if (input.visitsPerMonth !== undefined) updateValues.visitsPerMonth = input.visitsPerMonth ?? null;
        if (input.isActive !== undefined) updateValues.isActive = input.isActive;

        const [updated] = await tx
          .update(branches)
          .set(updateValues)
          .where(and(eq(branches.organizationId, organizationId), eq(branches.id, branchId)))
          .returning();

        return updated || null;
      }).then((updated) => {
        invalidateCachePrefix(`clinic:${organizationId}:branches:`);
        return updated;
      });
    } catch (err: unknown) {
      const pgCode = (err as { code?: string; cause?: { code?: string } })?.code ||
        (err as { cause?: { code?: string } })?.cause?.code;
      if (pgCode === "23505" && normalizedCode) {
        throw new BranchConflictError(`Branch code '${normalizedCode}' already exists for this clinic.`);
      }
      throw err;
    }
  }

  static async deactivateBranch(organizationId: string, branchId: string): Promise<Branch | null> {
    const existing = await this.getBranchById(organizationId, branchId);
    if (!existing) {
      return null;
    }
    if (existing.isPrimary) {
      throw new BranchConflictError(
        "Cannot deactivate the primary HQ branch. Designate another active branch as primary first."
      );
    }

    const [updated] = await db
      .update(branches)
      .set({ isActive: false, updatedAt: new Date() })
      .where(and(eq(branches.organizationId, organizationId), eq(branches.id, branchId)))
      .returning();

    invalidateCachePrefix(`clinic:${organizationId}:branches:`);
    return updated || null;
  }
}
