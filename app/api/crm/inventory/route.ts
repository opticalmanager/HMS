import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  handleAuthError,
  requireApiAccess,
} from "@/lib/auth-guard";
import {
  InventoryDomainError,
  InventoryService,
  type InventoryStockStatusFilter,
} from "@/services/domain/inventory-service";

const grnLineSchema = z.object({
  itemName: z.string().trim().min(1, "Item name is required").max(200),
  sku: z.string().trim().max(80).optional(),
  category: z
    .enum([
      "frame",
      "sunglass",
      "lens",
      "contact_lens",
      "accessory",
      "tablet",
      "syrup",
      "injection",
      "consumable",
      "equipment",
      "software",
    ])
    .optional(),
  batchNumber: z.string().trim().min(1, "Frame/Batch code is required").max(120),
  expiryDate: z.string().trim().max(40).optional(),
  quantity: z.coerce.number().int().positive("Quantity must be greater than 0"),
  purchaseRate: z.coerce.number().min(0).default(0),
  sellingRate: z.coerce.number().min(0).default(0),
  manufacturer: z.string().trim().max(160).optional(),
  rackLocation: z.string().trim().max(160).optional(),
  notes: z.string().trim().max(300).optional(),
  gstRate: z.coerce.number().min(0).max(28).optional(),
  reorderLevel: z.coerce.number().int().min(0).optional(),
});

const grnRequestSchema = z.object({
  branchId: z.string().uuid("A specific store branch must be selected to receive GRN"),
  supplierName: z.string().trim().min(1, "Supplier/Vendor name is required").max(160),
  supplierInvoice: z.string().trim().min(1, "Invoice number is required").max(120),
  poNumber: z.string().trim().max(120).optional(),
  receivedDate: z.string().trim().max(40).optional(),
  items: z.array(grnLineSchema).min(1, "At least one item line is required").max(100),
});

export async function GET(request: NextRequest) {
  try {
    const branchIdParam = request.nextUrl.searchParams.get("branchId")?.trim() || null;
    const categoryParam = request.nextUrl.searchParams.get("category")?.trim() || null;
    const searchParam = request.nextUrl.searchParams.get("search")?.trim() || null;
    const stockStatusParam = (request.nextUrl.searchParams.get("stockStatus")?.trim() ||
      "all") as InventoryStockStatusFilter;

    const { clinicId, scope } = await requireApiAccess(
      { branch: ["read"] },
      {
        headers: request.headers,
        redirectIfUnauthorized: false,
        pathname: request.nextUrl.pathname,
        branchId:
          branchIdParam && branchIdParam !== "ALL" ? branchIdParam : undefined,
      }
    );

    const items = await InventoryService.listStock({
      organizationId: clinicId,
      branchId: branchIdParam,
      allowedBranchIds: scope.allowedBranchIds,
      isRestrictedScope: scope.isRestricted,
      category: categoryParam,
      search: searchParam,
      stockStatus: stockStatusParam,
    });

    return NextResponse.json({
      success: true,
      items,
    });
  } catch (err) {
    if (err instanceof InventoryDomainError) {
      return NextResponse.json(
        { success: false, error: err.message, code: err.code },
        { status: err.status }
      );
    }
    return handleAuthError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.json();
    const parsed = grnRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid GRN payload",
        },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const { clinicId, user } = await requireApiAccess(
      { billing: ["issue"] },
      {
        headers: request.headers,
        redirectIfUnauthorized: false,
        pathname: request.nextUrl.pathname,
        control: "canManageInventory",
        branchId: data.branchId,
      }
    );

    const result = await InventoryService.receiveGrn({
      organizationId: clinicId,
      branchId: data.branchId,
      supplierName: data.supplierName,
      supplierInvoice: data.supplierInvoice,
      poNumber: data.poNumber,
      receivedDate: data.receivedDate,
      actorLabel: user.name || user.email,
      items: data.items,
    });

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (err) {
    if (err instanceof InventoryDomainError) {
      return NextResponse.json(
        { success: false, error: err.message, code: err.code },
        { status: err.status }
      );
    }
    return handleAuthError(err);
  }
}
