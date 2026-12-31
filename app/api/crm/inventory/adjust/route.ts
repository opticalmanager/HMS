import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  handleAuthError,
  requireApiAccess,
} from "@/lib/auth-guard";
import {
  InventoryDomainError,
  InventoryService,
} from "@/services/domain/inventory-service";

const adjustSchema = z.object({
  branchId: z.string().uuid().optional().nullable(),
  sku: z.string().trim().min(1, "SKU is required").max(80),
  batchNumber: z.string().trim().min(1, "Batch/Frame code is required").max(120),
  delta: z.coerce.number().int().refine((v) => v !== 0, {
    message: "Adjustment quantity cannot be 0",
  }),
  reason: z.string().trim().min(2, "Audit reason is required").max(300),
});

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.json();
    const parsed = adjustSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid adjustment payload",
        },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const { clinicId, scope, user } = await requireApiAccess(
      { billing: ["issue"] },
      {
        headers: request.headers,
        redirectIfUnauthorized: false,
        pathname: request.nextUrl.pathname,
        control: "canManageInventory",
        branchId: data.branchId ?? undefined,
      }
    );

    const result = await InventoryService.adjustStock({
      organizationId: clinicId,
      branchId: data.branchId ?? null,
      allowedBranchIds: scope.allowedBranchIds,
      isRestrictedScope: scope.isRestricted,
      sku: data.sku,
      batchNumber: data.batchNumber,
      delta: data.delta,
      reason: data.reason,
      actorLabel: user.name || user.email,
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
