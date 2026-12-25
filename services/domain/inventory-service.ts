import "server-only";

import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { branches } from "@/db/schema/branches";
import {
  inventoryBatches,
  inventoryItems,
  stockMovements,
} from "@/db/schema/inventory";
import type { InventoryItem } from "@/types/hms";

export type InventoryStockStatusFilter =
  | "all"
  | "in_stock"
  | "low_stock"
  | "out_of_stock";

export interface ListInventoryParams {
  organizationId: string;
  branchId?: string | null;
  allowedBranchIds?: string[] | null;
  isRestrictedScope?: boolean;
  category?: string | null;
  search?: string | null;
  stockStatus?: InventoryStockStatusFilter | null;
}

export interface GrnLineInput {
  itemName: string;
  sku?: string;
  category?: InventoryItem["category"];
  batchNumber: string;
  expiryDate?: string;
  quantity: number;
  purchaseRate: number;
  sellingRate: number;
  manufacturer?: string;
  rackLocation?: string;
  notes?: string;
  gstRate?: number;
  reorderLevel?: number;
}

export interface ReceiveGrnParams {
  organizationId: string;
  branchId: string;
  supplierName: string;
  supplierInvoice: string;
  poNumber?: string;
  receivedDate?: string;
  actorLabel?: string;
  items: GrnLineInput[];
}

export interface AdjustStockParams {
  organizationId: string;
  branchId?: string | null;
  allowedBranchIds?: string[] | null;
  isRestrictedScope?: boolean;
  sku: string;
  batchNumber: string;
  delta: number;
  reason: string;
  actorLabel?: string;
}

export class InventoryDomainError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 400, code = "INVENTORY_ERROR") {
    super(message);
    this.name = "InventoryDomainError";
    this.status = status;
    this.code = code;
  }
}

function buildAutoSku(branchCode: string, itemName: string): string {
  const prefix = (branchCode || "OPT")
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(0, 3)
    .toUpperCase();
  const slug = itemName
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 12);
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `OPT-${prefix}-${slug || "ITEM"}-${rand}`;
}

export class InventoryService {
  static async listStock(params: ListInventoryParams): Promise<InventoryItem[]> {
    const {
      organizationId,
      branchId,
      allowedBranchIds,
      isRestrictedScope,
      category,
      search,
      stockStatus,
    } = params;

    if (isRestrictedScope && (!allowedBranchIds || allowedBranchIds.length === 0)) {
      return [];
    }

    const conditions = [
      eq(inventoryItems.organizationId, organizationId),
      eq(inventoryItems.isActive, "true"),
    ];

    if (isRestrictedScope && allowedBranchIds && allowedBranchIds.length > 0) {
      conditions.push(inArray(inventoryItems.branchId, allowedBranchIds));
    }

    if (branchId && branchId !== "ALL") {
      conditions.push(eq(inventoryItems.branchId, branchId));
    }

    if (category && category !== "all") {
      conditions.push(
        eq(inventoryItems.category, category as InventoryItem["category"])
      );
    }

    const rows = await db
      .select({
        batchId: inventoryBatches.id,
        itemId: inventoryItems.id,
        organizationId: inventoryItems.organizationId,
        branchId: inventoryItems.branchId,
        branchName: branches.name,
        branchCode: branches.branchCode,
        sku: inventoryItems.sku,
        name: inventoryItems.name,
        genericName: inventoryItems.genericName,
        category: inventoryItems.category,
        batchNumber: inventoryBatches.batchNumber,
        expiryDate: inventoryBatches.expiryDate,
        quantityInStock: inventoryBatches.quantityInStock,
        reorderLevel: inventoryItems.reorderLevel,
        purchasePrice: inventoryBatches.purchasePrice,
        sellingPrice: inventoryBatches.sellingPrice,
        gstRate: inventoryItems.gstRate,
        manufacturer: inventoryItems.manufacturer,
        rackLocation: inventoryItems.rackLocation,
      })
      .from(inventoryBatches)
      .innerJoin(
        inventoryItems,
        and(
          eq(inventoryBatches.itemId, inventoryItems.id),
          eq(inventoryBatches.organizationId, inventoryItems.organizationId)
        )
      )
      .innerJoin(
        branches,
        and(
          eq(inventoryItems.branchId, branches.id),
          eq(inventoryItems.organizationId, branches.organizationId)
        )
      )
      .where(and(...conditions))
      .orderBy(asc(branches.branchCode), asc(inventoryItems.sku), asc(inventoryItems.name));

    const searchLower = search?.trim().toLowerCase() ?? "";

    const mapped: InventoryItem[] = rows.map((row) => ({
      id: row.batchId,
      itemId: row.itemId,
      organizationId: row.organizationId,
      branchId: row.branchId,
      branchName: row.branchName,
      branchCode: row.branchCode,
      sku: row.sku,
      name: row.name,
      genericName: row.genericName ?? undefined,
      category: row.category,
      batchNumber: row.batchNumber,
      expiryDate: row.expiryDate,
      quantityInStock: row.quantityInStock,
      reorderLevel: row.reorderLevel,
      purchasePrice: Number(row.purchasePrice),
      sellingPrice: Number(row.sellingPrice),
      gstRate: Number(row.gstRate),
      manufacturer: row.manufacturer ?? undefined,
      rackLocation: row.rackLocation ?? undefined,
    }));

    return mapped.filter((item) => {
      if (searchLower) {
        const hay = [
          item.name,
          item.sku,
          item.batchNumber,
          item.genericName ?? "",
          item.manufacturer ?? "",
          item.rackLocation ?? "",
          item.branchName ?? "",
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(searchLower)) return false;
      }

      if (stockStatus === "in_stock" && item.quantityInStock <= 0) return false;
      if (stockStatus === "out_of_stock" && item.quantityInStock > 0) return false;
      if (
        stockStatus === "low_stock" &&
        (item.quantityInStock <= 0 || item.quantityInStock > item.reorderLevel)
      ) {
        return false;
      }

      return true;
    });
  }

  static async receiveGrn(params: ReceiveGrnParams): Promise<{
    processedCount: number;
    referenceDocument: string;
  }> {
    const {
      organizationId,
      branchId,
      supplierName,
      supplierInvoice,
      poNumber,
      receivedDate,
      actorLabel,
      items,
    } = params;

    if (!items.length) {
      throw new InventoryDomainError("At least one GRN item line is required", 400);
    }

    const [branchRow] = await db
      .select({ id: branches.id, branchCode: branches.branchCode })
      .from(branches)
      .where(and(eq(branches.id, branchId), eq(branches.organizationId, organizationId)))
      .limit(1);

    if (!branchRow) {
      throw new InventoryDomainError(
        "Target branch does not belong to active organization",
        404,
        "BRANCH_NOT_FOUND"
      );
    }

    await db.transaction(async (tx) => {
      for (const line of items) {
        const trimmedName = line.itemName.trim();
        const trimmedBatch = line.batchNumber.trim();
        if (!trimmedName || !trimmedBatch || line.quantity <= 0) {
          throw new InventoryDomainError(
            "Each GRN line requires an item name, batch/frame code, and positive quantity",
            400,
            "INVALID_GRN_LINE"
          );
        }

        let itemId: string | undefined;

        if (line.sku?.trim()) {
          const [existingBySku] = await tx
            .select({ id: inventoryItems.id })
            .from(inventoryItems)
            .where(
              and(
                eq(inventoryItems.organizationId, organizationId),
                eq(inventoryItems.branchId, branchId),
                eq(inventoryItems.sku, line.sku.trim())
              )
            )
            .limit(1);
          itemId = existingBySku?.id;
        }

        if (!itemId) {
          const [existingByName] = await tx
            .select({ id: inventoryItems.id })
            .from(inventoryItems)
            .innerJoin(
              inventoryBatches,
              and(
                eq(inventoryBatches.itemId, inventoryItems.id),
                eq(inventoryBatches.batchNumber, trimmedBatch)
              )
            )
            .where(
              and(
                eq(inventoryItems.organizationId, organizationId),
                eq(inventoryItems.branchId, branchId),
                sql`lower(${inventoryItems.name}) = lower(${trimmedName})`
              )
            )
            .limit(1);
          itemId = existingByName?.id;
        }

        if (!itemId) {
          const sku = line.sku?.trim() || buildAutoSku(branchRow.branchCode, trimmedName);
          const inferredCategory =
            line.category ??
            (trimmedName.toLowerCase().includes("sunglass") ? "sunglass" : "frame");

          const [createdItem] = await tx
            .insert(inventoryItems)
            .values({
              organizationId,
              branchId,
              sku,
              name: trimmedName,
              genericName: line.notes?.trim() || null,
              category: inferredCategory,
              manufacturer: line.manufacturer?.trim() || supplierName.trim() || null,
              rackLocation: line.rackLocation?.trim() || "OPTICALS",
              reorderLevel: line.reorderLevel ?? 1,
              gstRate: (line.gstRate ?? 12).toFixed(2),
              isActive: "true",
            })
            .returning({ id: inventoryItems.id });

          itemId = createdItem.id;
        }

        const [existingBatch] = await tx
          .select({
            id: inventoryBatches.id,
            quantityInStock: inventoryBatches.quantityInStock,
          })
          .from(inventoryBatches)
          .where(
            and(
              eq(inventoryBatches.organizationId, organizationId),
              eq(inventoryBatches.itemId, itemId),
              eq(inventoryBatches.batchNumber, trimmedBatch)
            )
          )
          .limit(1);

        let batchId: string;
        if (existingBatch) {
          const [updatedBatch] = await tx
            .update(inventoryBatches)
            .set({
              quantityInStock: existingBatch.quantityInStock + line.quantity,
              purchasePrice: line.purchaseRate.toFixed(2),
              sellingPrice: line.sellingRate.toFixed(2),
              expiryDate: line.expiryDate?.trim() || "N/A",
            })
            .where(eq(inventoryBatches.id, existingBatch.id))
            .returning({ id: inventoryBatches.id });
          batchId = updatedBatch.id;
        } else {
          const [createdBatch] = await tx
            .insert(inventoryBatches)
            .values({
              organizationId,
              itemId,
              batchNumber: trimmedBatch,
              expiryDate: line.expiryDate?.trim() || "N/A",
              quantityInStock: line.quantity,
              purchasePrice: line.purchaseRate.toFixed(2),
              sellingPrice: line.sellingRate.toFixed(2),
            })
            .returning({ id: inventoryBatches.id });
          batchId = createdBatch.id;
        }

        const metaNotes = [
          `GRN from ${supplierName.trim()}`,
          poNumber?.trim() ? `PO: ${poNumber.trim()}` : null,
          receivedDate ? `Date: ${receivedDate}` : null,
          actorLabel ? `By: ${actorLabel}` : null,
        ]
          .filter(Boolean)
          .join(" | ");

        await tx.insert(stockMovements).values({
          organizationId,
          itemId,
          batchId,
          movementType: "purchase_grn",
          quantity: line.quantity,
          referenceDocument: supplierInvoice.trim(),
          notes: metaNotes,
        });
      }
    });

    return {
      processedCount: items.length,
      referenceDocument: supplierInvoice.trim(),
    };
  }

  static async adjustStock(params: AdjustStockParams): Promise<{
    sku: string;
    batchNumber: string;
    previousQuantity: number;
    newQuantity: number;
  }> {
    const {
      organizationId,
      branchId,
      allowedBranchIds,
      isRestrictedScope,
      sku,
      batchNumber,
      delta,
      reason,
      actorLabel,
    } = params;

    if (!Number.isFinite(delta) || delta === 0) {
      throw new InventoryDomainError(
        "Adjustment delta must be a non-zero integer",
        400,
        "INVALID_DELTA"
      );
    }

    if (isRestrictedScope && (!allowedBranchIds || allowedBranchIds.length === 0)) {
      throw new InventoryDomainError("No branch access assigned", 403, "FORBIDDEN");
    }

    return await db.transaction(async (tx) => {
      const conditions = [
        eq(inventoryItems.organizationId, organizationId),
        eq(inventoryItems.sku, sku.trim()),
        eq(inventoryBatches.batchNumber, batchNumber.trim()),
      ];

      if (branchId && branchId !== "ALL") {
        conditions.push(eq(inventoryItems.branchId, branchId));
      }

      if (isRestrictedScope && allowedBranchIds && allowedBranchIds.length > 0) {
        conditions.push(inArray(inventoryItems.branchId, allowedBranchIds));
      }

      const [match] = await tx
        .select({
          itemId: inventoryItems.id,
          batchId: inventoryBatches.id,
          quantityInStock: inventoryBatches.quantityInStock,
        })
        .from(inventoryBatches)
        .innerJoin(
          inventoryItems,
          and(
            eq(inventoryBatches.itemId, inventoryItems.id),
            eq(inventoryBatches.organizationId, inventoryItems.organizationId)
          )
        )
        .where(and(...conditions))
        .limit(1);

      if (!match) {
        throw new InventoryDomainError(
          "Optical stock batch not found in current branch scope",
          404,
          "STOCK_NOT_FOUND"
        );
      }

      const newQuantity = Math.max(0, match.quantityInStock + Math.trunc(delta));
      const appliedDelta = newQuantity - match.quantityInStock;

      await tx
        .update(inventoryBatches)
        .set({ quantityInStock: newQuantity })
        .where(eq(inventoryBatches.id, match.batchId));

      await tx.insert(stockMovements).values({
        organizationId,
        itemId: match.itemId,
        batchId: match.batchId,
        movementType: "adjustment",
        quantity: appliedDelta,
        referenceDocument: `ADJ-${Date.now()}`,
        notes: actorLabel ? `[${actorLabel}] ${reason.trim()}` : reason.trim(),
      });

      return {
        sku: sku.trim(),
        batchNumber: batchNumber.trim(),
        previousQuantity: match.quantityInStock,
        newQuantity,
      };
    });
  }
}
