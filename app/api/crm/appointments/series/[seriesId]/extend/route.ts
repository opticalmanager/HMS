import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  requireApiAccess,
  handleAuthError,
  getEffectiveBranchScope,
} from "@/lib/auth-guard";
import {
  AppointmentDomainService,
  AppointmentReferenceError,
  SchedulingRuleError,
  SlotBlockedError,
  SlotConflictError,
} from "@/services/domain/appointment-service";
import { NotificationDomainService } from "@/services/domain/notification-service";

const extendSeriesSchema = z.object({
  sessions: z
    .array(
      z.object({
        appointmentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format: YYYY-MM-DD"),
        timeSlot: z.string().min(1, "Time slot is required"),
        slotStart: z.string().datetime({ offset: true }).or(z.date()).optional().nullable(),
        slotEnd: z.string().datetime({ offset: true }).or(z.date()).optional().nullable(),
        doctorId: z.string().uuid("Invalid doctor UUID").optional(),
        appointmentTypeId: z
          .string()
          .uuid("Invalid appointment type UUID")
          .nullable()
          .optional(),
        durationMinutes: z.number().int().min(5).max(240).nullable().optional(),
        durationOverrideReason: z.string().trim().nullable().optional(),
        department: z.string().trim().min(1).optional(),
      })
    )
    .min(1)
    .max(30),
});

interface RouteContext {
  params: Promise<{ seriesId: string }>;
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { seriesId } = await context.params;
    const { clinicId, role, user } = await requireApiAccess(
      { appointment: ["create"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    if (!z.string().uuid().safeParse(seriesId).success) {
      return NextResponse.json(
        { success: false, error: "Invalid therapy plan UUID" },
        { status: 400 }
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid JSON request body" },
        { status: 400 }
      );
    }

    const parsed = extendSeriesSchema.safeParse(body);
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
      const result = await AppointmentDomainService.extendSeries(
        clinicId,
        seriesId,
        { sessions: parsed.data.sessions },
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
        addedCount: result.added.length,
        totalSessions: result.totalSessions,
        added: result.added,
      });
    } catch (err) {
      if (err instanceof SlotConflictError || err instanceof SlotBlockedError) {
        return NextResponse.json(
          {
            success: false,
            error: err.message,
            code: err.code,
            suggestedSlots: err.suggestedSlots,
          },
          { status: 409 }
        );
      }
      if (err instanceof SchedulingRuleError) {
        return NextResponse.json(
          { success: false, error: err.message, code: err.code },
          { status: err.status }
        );
      }
      if (err instanceof AppointmentReferenceError) {
        return NextResponse.json(
          { success: false, error: err.message, code: err.code },
          { status: 400 }
        );
      }
      throw err;
    }
  } catch (error) {
    return handleAuthError(error);
  }
}
