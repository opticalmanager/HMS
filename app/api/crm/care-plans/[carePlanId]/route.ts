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

const updateCarePlanSchema = z.object({
  planName: z.string().trim().min(1).max(160).nullable().optional(),
  diagnosis: z.string().trim().max(2000).nullable().optional(),
  notes: z.string().trim().max(4000).nullable().optional(),
  totalSessions: z.number().int().min(0).max(60).optional(),
  startDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Format: YYYY-MM-DD")
    .nullable()
    .optional(),
  endDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Format: YYYY-MM-DD")
    .nullable()
    .optional(),
  recurrencePattern: z
    .enum(["DAILY", "WEEKLY", "WEEKDAYS", "ALTERNATE", "CUSTOM_DATES"])
    .nullable()
    .optional(),
  packagePrice: z.union([z.number(), z.string()]).nullable().optional(),
  appointmentTypeId: z.string().uuid("Invalid appointment type UUID").nullable().optional(),
  department: z.string().trim().min(1).max(120).nullable().optional(),
});

interface RouteContext {
  params: Promise<{ carePlanId: string }>;
}

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const { carePlanId } = await context.params;
    const { clinicId, role, user } = await requireApiAccess(
      { appointment: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    if (!z.string().uuid().safeParse(carePlanId).success) {
      return NextResponse.json(
        { success: false, error: "Invalid care plan UUID" },
        { status: 400 }
      );
    }

    const scope = await getEffectiveBranchScope(clinicId, user.id, role);
    const detail = await CarePlanDomainService.getCarePlanById(clinicId, carePlanId);

    if (!detail) {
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
      (!detail.carePlan.branchId || !scope.allowedBranchIds.includes(detail.carePlan.branchId))
    ) {
      return NextResponse.json(
        { success: false, error: "Forbidden: Care plan belongs to another branch" },
        { status: 403 }
      );
    }

    return NextResponse.json({
      success: true,
      clinicId,
      role,
      carePlan: detail.carePlan,
      progress: detail.progress,
      appointments: detail.appointments,
      invoice: detail.invoice,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const { carePlanId } = await context.params;
    const { clinicId, role, user } = await requireApiAccess(
      { appointment: ["update"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    if (!z.string().uuid().safeParse(carePlanId).success) {
      return NextResponse.json(
        { success: false, error: "Invalid care plan UUID" },
        { status: 400 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = updateCarePlanSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid care plan payload",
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

    const updated = await CarePlanDomainService.updateCarePlan(
      clinicId,
      carePlanId,
      parsed.data,
      { userId: user.id, role, userEmail: user.email }
    );

    if (!updated) {
      return NextResponse.json(
        { success: false, error: "Care plan not found", code: "NOT_FOUND" },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true, carePlan: updated });
  } catch (error) {
    if (error instanceof CarePlanValidationError) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code },
        { status: error.status }
      );
    }
    return handleAuthError(error);
  }
}
