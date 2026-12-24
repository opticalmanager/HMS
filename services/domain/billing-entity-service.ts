import "server-only";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { getOrSetCache, invalidateCachePrefix } from "@/lib/server-cache";
import {
  billingEntities,
  type BillingEntityGstMode,
  type BillingEntityRecord,
  type BillingEntitySnapshot,
} from "@/db/schema/billing-entities";
import { clinicProfiles } from "@/db/schema/clinic-profiles";

export interface UpsertBillingEntityInput {
  name: string;
  legalName?: string | null;
  code: string;
  invoicePrefix: string;
  logoUrl?: string | null;
  isGstEnabled?: boolean;
  defaultGstMode?: BillingEntityGstMode;
  gstin?: string | null;
  stateCode?: string;
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  pincode?: string | null;
  phone?: string | null;
  email?: string | null;
  bannerTitle?: string | null;
  isDefault?: boolean;
  isActive?: boolean;
  sortOrder?: number;
}

export class BillingEntityError extends Error {
  code: string;
  status: number;
  constructor(message: string, status = 400, code = "BILLING_ENTITY_ERROR") {
    super(message);
    this.name = "BillingEntityError";
    this.status = status;
    this.code = code;
  }
}

export function formatEntityAddress(entity: Pick<
  BillingEntityRecord,
  "addressLine1" | "addressLine2" | "city" | "pincode"
>): string {
  return [entity.addressLine1, entity.addressLine2, entity.city, entity.pincode]
    .map((p) => (p ? p.trim() : ""))
    .filter(Boolean)
    .join(", ");
}

export function buildBillingEntitySnapshot(
  entity: BillingEntityRecord
): BillingEntitySnapshot {
  return {
    id: entity.id,
    name: entity.name,
    legalName: entity.legalName ?? null,
    code: entity.code,
    invoicePrefix: entity.invoicePrefix,
    logoUrl: entity.logoUrl ?? null,
    isGstEnabled: entity.isGstEnabled,
    defaultGstMode: entity.defaultGstMode,
    gstin: entity.gstin ?? null,
    stateCode: entity.stateCode,
    address: formatEntityAddress(entity),
    phone: entity.phone ?? null,
    email: entity.email ?? null,
    bannerTitle: entity.bannerTitle ?? null,
  };
}

export class BillingEntityService {
  static async listEntities(
    organizationId: string,
    options: { includeInactive?: boolean } = {}
  ): Promise<BillingEntityRecord[]> {
    if (!options.includeInactive) {
      return getOrSetCache(
        `clinic:${organizationId}:billing_entities:active`,
        2 * 60_000,
        () =>
          db
            .select()
            .from(billingEntities)
            .where(
              and(
                eq(billingEntities.organizationId, organizationId),
                eq(billingEntities.isActive, true)
              )
            )
            .orderBy(asc(billingEntities.sortOrder), asc(billingEntities.createdAt))
      );
    }

    return db
      .select()
      .from(billingEntities)
      .where(eq(billingEntities.organizationId, organizationId))
      .orderBy(asc(billingEntities.sortOrder), asc(billingEntities.createdAt));
  }

  static async getEntityById(
    organizationId: string,
    entityId: string
  ): Promise<BillingEntityRecord | null> {
    const [row] = await db
      .select()
      .from(billingEntities)
      .where(
        and(
          eq(billingEntities.organizationId, organizationId),
          eq(billingEntities.id, entityId)
        )
      )
      .limit(1);
    return row ?? null;
  }

  static async getDefaultEntity(
    organizationId: string
  ): Promise<BillingEntityRecord | null> {
    const active = await this.listEntities(organizationId, { includeInactive: false });
    if (active.length === 0) return null;
    return active.find((e) => e.isDefault) ?? active[0];
  }

  static async createEntity(
    organizationId: string,
    input: UpsertBillingEntityInput
  ): Promise<BillingEntityRecord> {
    const normalizedCode = input.code.trim().toUpperCase();
    const normalizedPrefix = input.invoicePrefix.trim().toUpperCase();
    const isGstEnabled = Boolean(input.isGstEnabled);
    const defaultGstMode: BillingEntityGstMode = isGstEnabled
      ? (input.defaultGstMode ?? "exclude")
      : "exempt";

    const [dup] = await db
      .select({ id: billingEntities.id })
      .from(billingEntities)
      .where(
        and(
          eq(billingEntities.organizationId, organizationId),
          eq(billingEntities.code, normalizedCode)
        )
      )
      .limit(1);

    if (dup) {
      throw new BillingEntityError(
        `A billing entity with code "${normalizedCode}" already exists.`,
        409,
        "DUPLICATE_CODE"
      );
    }

    return db.transaction(async (tx) => {
      if (input.isDefault) {
        await tx
          .update(billingEntities)
          .set({ isDefault: false, updatedAt: new Date() })
          .where(eq(billingEntities.organizationId, organizationId));
      }

      const [created] = await tx
        .insert(billingEntities)
        .values({
          organizationId,
          name: input.name.trim(),
          legalName: input.legalName?.trim() || null,
          code: normalizedCode,
          invoicePrefix: normalizedPrefix,
          logoUrl: input.logoUrl?.trim() || null,
          isGstEnabled,
          defaultGstMode,
          gstin: input.gstin?.trim().toUpperCase() || null,
          stateCode: (input.stateCode || "09").trim(),
          addressLine1: input.addressLine1?.trim() || null,
          addressLine2: input.addressLine2?.trim() || null,
          city: input.city?.trim() || null,
          pincode: input.pincode?.trim() || null,
          phone: input.phone?.trim() || null,
          email: input.email?.trim() || null,
          bannerTitle: input.bannerTitle?.trim() || (isGstEnabled ? "TAX INVOICE" : "OPD BILL"),
          isDefault: Boolean(input.isDefault),
          isActive: input.isActive ?? true,
          sortOrder: input.sortOrder ?? 0,
        })
        .returning();

      return created;
    }).then((row) => {
      invalidateCachePrefix(`clinic:${organizationId}:billing_entities:`);
      return row;
    });
  }

  static async updateEntity(
    organizationId: string,
    entityId: string,
    input: Partial<UpsertBillingEntityInput>
  ): Promise<BillingEntityRecord> {
    const existing = await this.getEntityById(organizationId, entityId);
    if (!existing) {
      throw new BillingEntityError("Billing entity not found.", 404, "NOT_FOUND");
    }

    if (input.code !== undefined) {
      const normalizedCode = input.code.trim().toUpperCase();
      if (normalizedCode !== existing.code) {
        const [dup] = await db
          .select({ id: billingEntities.id })
          .from(billingEntities)
          .where(
            and(
              eq(billingEntities.organizationId, organizationId),
              eq(billingEntities.code, normalizedCode),
              ne(billingEntities.id, entityId)
            )
          )
          .limit(1);
        if (dup) {
          throw new BillingEntityError(
            `Another billing entity already uses code "${normalizedCode}".`,
            409,
            "DUPLICATE_CODE"
          );
        }
      }
    }

    return db.transaction(async (tx) => {
      if (input.isDefault === true) {
        await tx
          .update(billingEntities)
          .set({ isDefault: false, updatedAt: new Date() })
          .where(
            and(
              eq(billingEntities.organizationId, organizationId),
              ne(billingEntities.id, entityId)
            )
          );
      }

      const nextGstEnabled =
        input.isGstEnabled !== undefined ? input.isGstEnabled : existing.isGstEnabled;
      const nextIsActive =
        input.isActive !== undefined ? input.isActive : existing.isActive;

      if (existing.isActive && !nextIsActive) {
        const otherActive = await tx
          .select({ id: billingEntities.id })
          .from(billingEntities)
          .where(
            and(
              eq(billingEntities.organizationId, organizationId),
              eq(billingEntities.isActive, true),
              ne(billingEntities.id, entityId)
            )
          )
          .orderBy(asc(billingEntities.sortOrder), asc(billingEntities.createdAt));

        if (otherActive.length === 0) {
          throw new BillingEntityError(
            "Cannot deactivate the only active billing entity.",
            400,
            "CANNOT_DEACTIVATE_LAST_ENTITY"
          );
        }

        if (existing.isDefault) {
          await tx
            .update(billingEntities)
            .set({ isDefault: true, updatedAt: new Date() })
            .where(
              and(
                eq(billingEntities.organizationId, organizationId),
                eq(billingEntities.id, otherActive[0].id)
              )
            );
        }
      }

      const patch: Partial<typeof billingEntities.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (input.name !== undefined) patch.name = input.name.trim();
      if (input.legalName !== undefined) patch.legalName = input.legalName?.trim() || null;
      if (input.code !== undefined) patch.code = input.code.trim().toUpperCase();
      if (input.invoicePrefix !== undefined)
        patch.invoicePrefix = input.invoicePrefix.trim().toUpperCase();
      if (input.logoUrl !== undefined) patch.logoUrl = input.logoUrl?.trim() || null;
      if (input.isGstEnabled !== undefined) patch.isGstEnabled = nextGstEnabled;
      if (!nextGstEnabled) {
        patch.defaultGstMode = "exempt";
      } else if (input.defaultGstMode !== undefined) {
        patch.defaultGstMode = input.defaultGstMode;
      } else if (!existing.isGstEnabled) {
        patch.defaultGstMode = "exclude";
      }
      if (input.gstin !== undefined) patch.gstin = input.gstin?.trim().toUpperCase() || null;
      if (input.stateCode !== undefined) patch.stateCode = input.stateCode.trim();
      if (input.addressLine1 !== undefined)
        patch.addressLine1 = input.addressLine1?.trim() || null;
      if (input.addressLine2 !== undefined)
        patch.addressLine2 = input.addressLine2?.trim() || null;
      if (input.city !== undefined) patch.city = input.city?.trim() || null;
      if (input.pincode !== undefined) patch.pincode = input.pincode?.trim() || null;
      if (input.phone !== undefined) patch.phone = input.phone?.trim() || null;
      if (input.email !== undefined) patch.email = input.email?.trim() || null;
      if (input.bannerTitle !== undefined)
        patch.bannerTitle = input.bannerTitle?.trim() || null;
      if (input.isDefault !== undefined) patch.isDefault = input.isDefault;
      if (input.isActive !== undefined) patch.isActive = input.isActive;
      if (input.sortOrder !== undefined) patch.sortOrder = input.sortOrder;

      const [updated] = await tx
        .update(billingEntities)
        .set(patch)
        .where(
          and(
            eq(billingEntities.organizationId, organizationId),
            eq(billingEntities.id, entityId)
          )
        )
        .returning();

      return updated;
    }).then((row) => {
      invalidateCachePrefix(`clinic:${organizationId}:billing_entities:`);
      return row;
    });
  }

  static async deactivateEntity(
    organizationId: string,
    entityId: string
  ): Promise<BillingEntityRecord> {
    return this.updateEntity(organizationId, entityId, {
      isActive: false,
      isDefault: false,
    });
  }

  /**
   * Atomically reserves the next sequential invoice number for a billing entity.
   * Falls back to clinic_profiles.invoicePrefix when no billing entity is supplied.
   */
  static async reserveNextInvoiceNumber(
    executor: typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0],
    organizationId: string,
    billingEntityId?: string | null
  ): Promise<{ invoiceNumber: string; entity: BillingEntityRecord | null }> {
    const year = new Date().getFullYear();

    if (billingEntityId) {
      const [updated] = await executor
        .update(billingEntities)
        .set({
          nextInvoiceSeq: sql`${billingEntities.nextInvoiceSeq} + 1`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(billingEntities.organizationId, organizationId),
            eq(billingEntities.id, billingEntityId)
          )
        )
        .returning();

      if (updated) {
        const allocatedSeq = Math.max(1, updated.nextInvoiceSeq - 1);
        const padded = String(allocatedSeq).padStart(4, "0");
        return {
          invoiceNumber: `${updated.invoicePrefix}-${year}-${padded}`,
          entity: updated,
        };
      }
    }

    // Legacy fallback: read clinic_profiles.invoicePrefix (never hardcode "INV")
    const [profile] = await executor
      .select({ invoicePrefix: clinicProfiles.invoicePrefix })
      .from(clinicProfiles)
      .where(eq(clinicProfiles.organizationId, organizationId))
      .limit(1);

    const prefix = (profile?.invoicePrefix || "INV").trim().toUpperCase();
    const randomPart = Math.floor(100000 + Math.random() * 900000);
    return {
      invoiceNumber: `${prefix}-${year}-${randomPart}`,
      entity: null,
    };
  }
}
