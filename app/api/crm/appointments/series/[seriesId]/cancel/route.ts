import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  requireApiAccess,
  handleAuthError,
  getEffectiveBranchScope,
} from "@/lib/auth-guard";
import {
  AppointmentDomainService,
  SchedulingRuleError,
} from "@/services/domain/appointment-service";
import { NotificationDomainService } from "@/services/domain/notification-service";

const cancelSeriesSchema = z.object({
  reason: z.string().trim().max(500).optional().nullable(),
  fromDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Format: YYYY-MM-DD")
    .optional()
    .nullable(),
});

interface RouteContext {
  params: Promise<{ seriesId: string }>;
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { seriesId } = await context.params;
    const { clinicId, role, user } = await requireApiAccess(
      { appointment: ["cancel"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    if (!z.string().uuid().safeParse(seriesId).success) {
      return NextResponse.json(
        { success: false, error: "Invalid therapy plan UUID" },
        { status: 400 }
      );
    }

    let body: unknown = {};
    try {
      body = await request.json();
    } catch {
      body = {};
    }

    const parsed = cancelSeriesSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const scope = await getEffectiveBranchScope(clinicId, user.id, role);
    const existing = await AppointmentDomainService.getSeriesById(clinicId, seriesId);
    if (!existing) {
      return NextResponse.json(
        {
          success: false,
          error: "Therapy plan not found or belongs to another clinic organization",
          code: "NOT_FOUND",
        },
        { status: 404 }
      );
    }
    if (
      scope.isRestricted &&
      (!existing.summary.branchId || !scope.allowedBranchIds.includes(existing.summary.branchId))
    ) {
      return NextResponse.json(
        { success: false, error: "Forbidden: Therapy plan belongs to another branch" },
        { status: 403 }
      );
    }

    try {
      const result = await AppointmentDomainService.cancelSeries(
        clinicId,
        seriesId,
        { reason: parsed.data.reason ?? null, fromDate: parsed.data.fromDate ?? null },
        { userId: user.id, role, userEmail: user.email }
      );
      if (!result) {
        return NextResponse.json(
          { success: false, error: "Therapy plan not found", code: "NOT_FOUND" },
          { status: 404 }
        );
      }

      void NotificationDomainService.dispatchPendingOutboxEvents({
        organizationId: clinicId,
        batchSize: 20,
      }).catch((err) => {
        console.warn("[OUTBOX_DISPATCH_DEFERRED]", err);
      });

      return NextResponse.json({
        success: true,
        seriesId: result.seriesId,
        cancelledCount: result.cancelledAppointments.length,
        skippedCount: result.skippedCount,
        cancelledAppointments: result.cancelledAppointments,
      });
    } catch (err) {
      if (err instanceof SchedulingRuleError) {
        return NextResponse.json(
          { success: false, error: err.message, code: err.code },
          { status: err.status }
        );
      }
      throw err;
    }
  } catch (error) {
    return handleAuthError(error);
  }
}
