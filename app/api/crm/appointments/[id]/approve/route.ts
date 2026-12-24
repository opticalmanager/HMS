import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError } from "@/lib/auth-guard";
import {
  AppointmentDomainService,
  SchedulingRuleError,
} from "@/services/domain/appointment-service";
import { NotificationDomainService } from "@/services/domain/notification-service";
import { FormDomainService } from "@/services/domain/form-service";

const reviewApprovalSchema = z.object({
  action: z.enum(["APPROVE", "REJECT"]),
  notes: z.string().trim().optional().nullable(),
  reason: z.string().trim().optional().nullable(),
});

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    const { clinicId, role, user } = await requireApiAccess(
      { appointment: ["approve"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname, control: "canManageAppointments" }
    );

    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json(
        { success: false, error: "Invalid appointment UUID" },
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

    const parsed = reviewApprovalSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    try {
      const updated = await AppointmentDomainService.reviewAppointmentApproval(clinicId, id, {
        ...parsed.data,
        actor: {
          userId: user.id,
          role,
          userEmail: user.email,
        },
      });

      if (!updated) {
        return NextResponse.json(
          { success: false, error: "Appointment not found", code: "NOT_FOUND" },
          { status: 404 }
        );
      }

      if (parsed.data.action === "APPROVE") {
        void NotificationDomainService.sendAppointmentApprovalWhatsAppNotifications({
          organizationId: clinicId,
          appointmentId: updated.id,
        }).catch((err) => {
          console.warn("[WHATSAPP_APPROVAL_NOTIFY_DEFERRED]", err);
        });
        void FormDomainService.dispatchQueuedForAppointment(clinicId, updated.id).catch((err) => {
          console.warn("[CONSENT_FORM_APPROVAL_DISPATCH_DEFERRED]", err);
        });
      } else if (parsed.data.action === "REJECT") {
        void FormDomainService.revokeQueuedForAppointment(
          clinicId,
          updated.id,
          parsed.data.reason || "Appointment request rejected"
        ).catch((err) => {
          console.warn("[CONSENT_FORM_REVOKE_DEFERRED]", err);
        });
      }

      void NotificationDomainService.dispatchPendingOutboxEvents({
        organizationId: clinicId,
        batchSize: 10,
      }).catch((err) => {
        console.warn("[OUTBOX_DISPATCH_DEFERRED]", err);
      });

      return NextResponse.json({
        success: true,
        appointment: updated,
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
