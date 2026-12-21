import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError, getEffectiveBranchScope } from "@/lib/auth-guard";
import {
  AppointmentDomainService,
  SlotConflictError,
  SlotBlockedError,
  SchedulingRuleError,
} from "@/services/domain/appointment-service";
import { NotificationDomainService } from "@/services/domain/notification-service";

const updateAppointmentSchema = z.object({
  appointmentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format: YYYY-MM-DD").optional(),
  timeSlot: z.string().min(1).optional(),
  slotStart: z.string().datetime({ offset: true }).or(z.date()).optional().nullable(),
  slotEnd: z.string().datetime({ offset: true }).or(z.date()).optional().nullable(),
  durationMinutes: z.number().int().min(5).max(240).optional(),
  durationOverrideReason: z.string().trim().optional().nullable(),
  cancellationReason: z.string().trim().optional().nullable(),
  isPatientInitiated: z.boolean().optional(),
  enforceTwoHourCutoff: z.boolean().optional(),
  requestApprovalIfNeeded: z.boolean().optional(),
  practitionerApproved: z.boolean().optional(),
  consultationNotes: z.string().trim().optional().nullable(),
  diagnosisSummary: z.string().trim().optional().nullable(),
  treatmentPlan: z.string().trim().optional().nullable(),
  recommendedFollowUpDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Format: YYYY-MM-DD")
    .optional()
    .nullable(),
  recommendedFollowUpTypeCode: z.string().trim().optional().nullable(),
  arrivalRecordedAt: z.string().datetime({ offset: true }).or(z.date()).optional().nullable(),
  status: z
    .enum([
      "pending_approval",
      "scheduled",
      "arrived",
      "in_consultation",
      "completed",
      "cancelled",
      "no_show",
    ])
    .optional(),
  priority: z.enum(["normal", "urgent", "emergency"]).optional(),
  chiefComplaints: z.string().optional(),
  consultationFee: z.string().optional(),
  isPaid: z.boolean().optional(),
  sessionNotes: z.string().trim().max(1000).nullable().optional(),
});

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    const { clinicId, role, user } = await requireApiAccess(
      { appointment: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );
    const scope = await getEffectiveBranchScope(clinicId, user.id, role);

    // IDOR Protection: Strict compound filter scoping via domain service
    const appointment = await AppointmentDomainService.getAppointmentById(clinicId, id);

    if (!appointment) {
      return NextResponse.json(
        {
          success: false,
          error: "Appointment not found or belongs to another clinic organization",
          code: "NOT_FOUND",
        },
        { status: 404 }
      );
    }
    if (
      scope.isRestricted &&
      (!appointment.branchId || !scope.allowedBranchIds.includes(appointment.branchId))
    ) {
      return NextResponse.json(
        { success: false, error: "Forbidden: Appointment belongs to another branch" },
        { status: 403 }
      );
    }

    return NextResponse.json({
      success: true,
      clinicId,
      role,
      appointment,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    const { clinicId, role, user } = await requireApiAccess(
      { appointment: ["update"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname, control: "canManageAppointments" }
    );
    const scope = await getEffectiveBranchScope(clinicId, user.id, role);
    if (scope.isRestricted) {
      const existing = await AppointmentDomainService.getAppointmentById(clinicId, id);
      if (existing && (!existing.branchId || !scope.allowedBranchIds.includes(existing.branchId))) {
        return NextResponse.json(
          { success: false, error: "Forbidden: Appointment belongs to another branch" },
          { status: 403 }
        );
      }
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

    const parsed = updateAppointmentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    try {
      // IDOR Protection: Update strictly where organizationId == clinicId AND id == id
      const updatedAppointment = await AppointmentDomainService.updateAppointment(
        clinicId,
        id,
        parsed.data,
        {
          userId: user.id,
          role,
          userEmail: user.email,
        }
      );

      if (!updatedAppointment) {
        return NextResponse.json(
          {
            success: false,
            error: "Appointment not found or belongs to another clinic organization",
            code: "NOT_FOUND",
          },
          { status: 404 }
        );
      }

      // Trigger non-blocking Hermes WhatsApp outbox dispatch immediately after update/reschedule/cancel/arrival
      void NotificationDomainService.dispatchPendingOutboxEvents({
        organizationId: clinicId,
        batchSize: 10,
      }).catch((err) => {
        console.warn("[OUTBOX_DISPATCH_DEFERRED]", err);
      });

      return NextResponse.json({
        success: true,
        appointment: updatedAppointment,
      });
    } catch (err: unknown) {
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
          {
            success: false,
            error: err.message,
            code: err.code,
          },
          { status: err.status }
        );
      }
      throw err;
    }
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    const { clinicId, role, user } = await requireApiAccess(
      { appointment: ["cancel"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname, control: "canManageAppointments" }
    );
    const scope = await getEffectiveBranchScope(clinicId, user.id, role);
    if (scope.isRestricted) {
      const existing = await AppointmentDomainService.getAppointmentById(clinicId, id);
      if (existing && (!existing.branchId || !scope.allowedBranchIds.includes(existing.branchId))) {
        return NextResponse.json(
          { success: false, error: "Forbidden: Appointment belongs to another branch" },
          { status: 403 }
        );
      }
    }

    // IDOR Protection: Soft cancel strictly scoped by clinicId and id, freeing slot lock
    const cancelled = await AppointmentDomainService.cancelAppointment(clinicId, id);

    if (!cancelled) {
      return NextResponse.json(
        {
          success: false,
          error: "Appointment not found or belongs to another clinic organization",
          code: "NOT_FOUND",
        },
        { status: 404 }
      );
    }

    // Trigger non-blocking Hermes WhatsApp outbox dispatch immediately after cancellation
    void NotificationDomainService.dispatchPendingOutboxEvents({
      organizationId: clinicId,
      batchSize: 10,
    }).catch((err) => {
      console.warn("[OUTBOX_DISPATCH_DEFERRED]", err);
    });

    return NextResponse.json({
      success: true,
      message: "Appointment successfully cancelled",
      appointment: cancelled,
    });
  } catch (error) {
    if (error instanceof SchedulingRuleError) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code },
        { status: error.status }
      );
    }
    return handleAuthError(error);
  }
}
