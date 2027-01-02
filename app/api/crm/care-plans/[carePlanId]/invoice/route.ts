import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  requireApiAccess,
  handleAuthError,
  getEffectiveBranchScope,
} from "@/lib/auth-guard";
import {
  CarePlanDomainService,
  CarePlanValidationError,
} from "@/services/domain/care-plan-service";
import { TherapyOrderError } from "@/services/domain/therapy-order-service";

const createInvoiceSchema = z.object({
  packagePrice: z.union([z.number(), z.string()]).nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
});

interface RouteContext {
  params: Promise<{ carePlanId: string }>;
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { carePlanId } = await context.params;
    const { clinicId, role, user } = await requireApiAccess(
      { billing: ["issue"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname, control: "canIssueInvoices" }
    );

    if (!z.string().uuid().safeParse(carePlanId).success) {
      return NextResponse.json(
        { success: false, error: "Invalid care plan UUID" },
        { status: 400 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const parsed = createInvoiceSchema.safeParse(body ?? {});
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid invoice payload",
          code: "VALIDATION_ERROR",
        },
        { status: 400 }
      );
    }

    const scope = await getEffectiveBranchScope(clinicId, user.id, role);
    const existing = await CarePlanDomainService.getCarePlanById(clinicId, carePlanId);
    if (!existing) {
      return NextResponse.json(
        {
          success: false,
          error: "Care plan not found or belongs to another clinic organization",
          code: "NOT_FOUND",
        },
        { status: 404 }
      );
    }
    if (
      scope.isRestricted &&
      (!existing.carePlan.branchId || !scope.allowedBranchIds.includes(existing.carePlan.branchId))
    ) {
      return NextResponse.json(
        { success: false, error: "Forbidden: Care plan belongs to another branch" },
        { status: 403 }
      );
    }

    const result = await CarePlanDomainService.createPackageInvoice(
      clinicId,
      carePlanId,
      { packagePrice: parsed.data.packagePrice ?? null, notes: parsed.data.notes ?? null },
      { userId: user.id, role, userEmail: user.email }
    );

    if (!result) {
      return NextResponse.json(
        { success: false, error: "Care plan not found", code: "NOT_FOUND" },
        { status: 404 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        invoice: result.invoice,
        carePlan: result.carePlan,
        alreadyInvoiced: result.alreadyInvoiced,
      },
      { status: result.alreadyInvoiced ? 200 : 201 }
    );
  } catch (error) {
    if (error instanceof CarePlanValidationError || error instanceof TherapyOrderError) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code },
        { status: error.status }
      );
    }
    return handleAuthError(error);
  }
}
