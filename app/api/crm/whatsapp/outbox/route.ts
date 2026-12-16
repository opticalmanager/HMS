import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireClinicSession, handleAuthError, getEffectiveBranchScope } from "@/lib/auth-guard";
import { ClinicService } from "@/services/domain/clinic-service";
import { BranchService } from "@/services/domain/branch-service";
import { NotificationDomainService } from "@/services/domain/notification-service";
import { AppointmentDomainService } from "@/services/domain/appointment-service";
import { normalizePhoneE164 } from "@/lib/phone";
import { env } from "@/lib/env";

const outboxPostSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("send_test"),
    recipientPhone: z.string().trim().min(10, "Valid mobile number is required"),
    patientName: z.string().trim().min(1, "Patient name is required"),
    templateName: z.enum([
      "prescription_ready_v1",
      "appointment_confirmation_v1",
      "bill_receipt_v1",
      "appointment_reminder_2h",
    ]),
    branchId: z.string().uuid().optional().nullable(),
    doctorName: z.string().trim().optional(),
    consultationNumber: z.string().trim().optional(),
    invoiceNumber: z.string().trim().optional(),
    amount: z.string().trim().optional(),
    appointmentDate: z.string().trim().optional(),
    timeSlot: z.string().trim().optional(),
    tokenNumber: z.number().int().optional().nullable(),
    documentSummary: z.string().trim().optional(),
  }),
  z.object({
    action: z.literal("dispatch_pending"),
  }),
  z.object({
    action: z.literal("retry"),
    outboxId: z.string().uuid("Invalid outbox event ID"),
  }),
  z.object({
    action: z.literal("send_appointment_update"),
    appointmentId: z.string().uuid("Invalid appointment ID"),
  }),
]);

function mapTemplateToHermesEvent(
  templateName:
    | "prescription_ready_v1"
    | "appointment_confirmation_v1"
    | "bill_receipt_v1"
    | "appointment_reminder_2h",
  input: {
    patientName: string;
    recipientPhone: string;
    doctorName: string;
    branch: {
      id: string;
      branchCode: string;
      name: string;
      phone: string | null;
      wabaPhoneNumber: string | null;
    } | null;
    consultationNumber?: string;
    invoiceNumber?: string;
    amount?: string;
    appointmentDate?: string;
    timeSlot?: string;
    tokenNumber?: number | null;
    documentSummary?: string;
  }
): { eventType: string; payload: Record<string, unknown> } {
  const now = new Date();
  const todayStr = now.toISOString().split("T")[0];
  const basePayload = {
    patientName: input.patientName,
    recipientPhone: input.recipientPhone,
    doctorName: input.doctorName,
    branchId: input.branch?.id ?? null,
    branchCode: input.branch?.branchCode ?? null,
    branchName: input.branch?.name ?? null,
    branchPhone: input.branch?.phone ?? null,
    senderWabaPhone: input.branch?.wabaPhoneNumber || input.branch?.phone || null,
    senderBranchCode: input.branch?.branchCode ?? null,
    channels: ["WHATSAPP"],
    source: "CRM_WHATSAPP_DISPATCHER",
    ...(input.documentSummary ? { documentSummary: input.documentSummary } : {}),
  };

  switch (templateName) {
    case "prescription_ready_v1":
      return {
        eventType: "prescription.approved",
        payload: {
          ...basePayload,
          consultationNumber:
            input.consultationNumber ||
            `OPD-${now.getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
          appointmentDate: input.appointmentDate || todayStr,
          timeSlot: input.timeSlot || "Immediate",
          pdfUrl: `${env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}/rx/sample.pdf`,
        },
      };

    case "bill_receipt_v1":
      return {
        eventType: "payment.received",
        payload: {
          ...basePayload,
          receiptNumber: `RCPT-${now.getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
          invoiceNumber:
            input.invoiceNumber ||
            `INV-${now.getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
          amount: input.amount || "500.00",
          grandTotal: input.amount || "500.00",
          amountPaid: input.amount || "500.00",
          balanceDue: "0.00",
          paymentMode: "upi",
        },
      };

    case "appointment_reminder_2h":
      return {
        eventType: "appointment.reminder_2h",
        payload: {
          ...basePayload,
          appointmentDate: input.appointmentDate || todayStr,
          timeSlot: input.timeSlot || "17:00",
          tokenNumber: input.tokenNumber ?? Math.floor(10 + Math.random() * 89),
          preVisitInstructions:
            input.documentSummary || "Please arrive 10 minutes before your scheduled slot.",
        },
      };

    case "appointment_confirmation_v1":
    default:
      return {
        eventType: "appointment.confirmed",
        payload: {
          ...basePayload,
          appointmentDate: input.appointmentDate || todayStr,
          timeSlot: input.timeSlot || "17:00",
          tokenNumber: input.tokenNumber ?? Math.floor(10 + Math.random() * 89),
          preVisitInstructions:
            input.documentSummary || "Please arrive 10 minutes before your scheduled slot.",
        },
      };
  }
}

export async function GET(request: NextRequest) {
  try {
    const { clinicId, role, user } = await requireClinicSession(
      { clinic: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false }
    );
    const scope = await getEffectiveBranchScope(clinicId, user.id, role);
    const branchIdParam = request.nextUrl.searchParams.get("branchId") || undefined;
    const branchId =
      branchIdParam && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(branchIdParam)
        ? branchIdParam
        : undefined;

    const [profile, rawBranchList, outboxRows] = await Promise.all([
      ClinicService.getClinicProfile(clinicId),
      BranchService.listBranches(clinicId, { isActiveOnly: true }),
      NotificationDomainService.listOutboxEvents(clinicId, 60, {
        branchId,
        allowedBranchIds: scope.isRestricted ? scope.allowedBranchIds : undefined,
      }),
    ]);
    const branchList = scope.isRestricted
      ? rawBranchList.filter((b) => scope.allowedBranchIds.includes(b.id))
      : rawBranchList;

    const counts = {
      pending: outboxRows.filter((r) => r.status === "PENDING" || r.status === "PROCESSING").length,
      sent: outboxRows.filter((r) => r.status === "SENT").length,
      failed: outboxRows.filter((r) => r.status === "FAILED" || r.status === "FAILED_PERMANENT").length,
    };

    return NextResponse.json({
      success: true,
      clinicId,
      role,
      hermesConfig: {
        broadcastWebhookUrl: profile.broadcastWebhookUrl,
        hasBroadcastApiKey: profile.hasBroadcastApiKey,
        wabaId: profile.wabaId,
        isConfigured: Boolean(profile.broadcastWebhookUrl?.trim()),
      },
      branches: branchList.map((b) => ({
        id: b.id,
        branchCode: b.branchCode,
        name: b.name,
        wabaPhoneNumber: b.wabaPhoneNumber,
        phone: b.phone,
        isPrimary: b.isPrimary,
      })),
      counts,
      outbox: outboxRows,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { clinicId } = await requireClinicSession(
      { appointment: ["create"] },
      { headers: request.headers, redirectIfUnauthorized: false }
    );

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid JSON request body" },
        { status: 400 }
      );
    }

    const parsed = outboxPostSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const profile = await ClinicService.getClinicProfile(clinicId);
    if (!profile.broadcastWebhookUrl || !profile.broadcastWebhookUrl.trim()) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Hermes Broadcast Webhook URL is not configured for this clinic. Please configure it in System Settings -> Clinic Profile.",
          code: "WEBHOOK_NOT_CONFIGURED",
        },
        { status: 400 }
      );
    }

    if (parsed.data.action === "dispatch_pending") {
      const dispatch = await NotificationDomainService.dispatchPendingOutboxEvents({
        organizationId: clinicId,
        batchSize: 40,
      });
      return NextResponse.json({ success: true, action: "dispatch_pending", dispatch });
    }

    if (parsed.data.action === "retry") {
      const result = await NotificationDomainService.retryOutboxEvent(
        clinicId,
        parsed.data.outboxId
      );
      if (!result.event) {
        return NextResponse.json(
          { success: false, error: "Outbox notification not found" },
          { status: 404 }
        );
      }
      const delivered = result.event.status === "SENT";
      return NextResponse.json(
        {
          success: delivered,
          action: "retry",
          event: result.event,
          dispatch: result.dispatch,
          ...(delivered
            ? {}
            : { error: result.event.lastError || "Hermes delivery failed" }),
        },
        { status: delivered ? 200 : 502 }
      );
    }

    if (parsed.data.action === "send_appointment_update") {
      const apt = await AppointmentDomainService.getAppointmentById(
        clinicId,
        parsed.data.appointmentId
      );
      if (!apt) {
        return NextResponse.json(
          { success: false, error: "Appointment not found" },
          { status: 404 }
        );
      }

      const normalizedPhone = normalizePhoneE164(apt.patientPhone || "");
      if (!normalizedPhone) {
        return NextResponse.json(
          {
            success: false,
            error: "Patient does not have a valid 10-digit WhatsApp/mobile number.",
          },
          { status: 400 }
        );
      }

      const eventType =
        (apt.rescheduleCount ?? 0) > 0
          ? "appointment.rescheduled"
          : "appointment.confirmed";

      const queued = await NotificationDomainService.enqueueEvent({
        organizationId: clinicId,
        eventType,
        payload: {
          appointmentId: apt.id,
          branchId: apt.branchId,
          branchCode: apt.branchCode ?? null,
          branchName: apt.branchName ?? null,
          patientId: apt.patientId,
          patientName: apt.patientName ?? "Patient",
          recipientPhone: normalizedPhone,
          doctorId: apt.doctorId,
          doctorName: apt.doctorName ?? "Consulting Physician",
          department: apt.department,
          appointmentTypeName: apt.appointmentTypeName ?? null,
          appointmentDate: apt.appointmentDate,
          timeSlot: apt.timeSlot,
          tokenNumber: apt.tokenNumber,
          channels: ["WHATSAPP"],
        },
      });

      const dispatch = await NotificationDomainService.dispatchPendingOutboxEvents({
        organizationId: clinicId,
        outboxId: queued.id,
        batchSize: 1,
      });

      const finalEvent =
        (await NotificationDomainService.getOutboxEventById(clinicId, queued.id)) || queued;
      const delivered = dispatch.sent > 0 || finalEvent.status === "SENT";

      return NextResponse.json(
        {
          success: delivered,
          delivered,
          event: finalEvent,
          dispatch,
          error: delivered
            ? undefined
            : finalEvent.lastError ||
              "Notification queued in outbox. Configure Hermes Webhook URL in WhatsApp Alerts if needed.",
        },
        { status: delivered ? 200 : 202 }
      );
    }

    // action === "send_test"
    const sendInput = parsed.data;
    const normalizedPhone = normalizePhoneE164(sendInput.recipientPhone);
    if (!normalizedPhone) {
      return NextResponse.json(
        { success: false, error: "Please enter a valid 10-digit mobile number." },
        { status: 400 }
      );
    }

    const activeBranches = await BranchService.listBranches(clinicId, { isActiveOnly: true });
    const chosenBranch =
      (sendInput.branchId
        ? activeBranches.find((b) => b.id === sendInput.branchId)
        : null) ||
      activeBranches.find((b) => b.wabaPhoneNumber) ||
      activeBranches[0] ||
      null;

    const { eventType, payload } = mapTemplateToHermesEvent(sendInput.templateName, {
      patientName: sendInput.patientName,
      recipientPhone: normalizedPhone,
      doctorName: sendInput.doctorName?.trim() || "Consulting Physician",
      consultationNumber: sendInput.consultationNumber,
      invoiceNumber: sendInput.invoiceNumber,
      amount: sendInput.amount,
      appointmentDate: sendInput.appointmentDate,
      timeSlot: sendInput.timeSlot,
      tokenNumber: sendInput.tokenNumber,
      documentSummary: sendInput.documentSummary,
      branch: chosenBranch
        ? {
            id: chosenBranch.id,
            branchCode: chosenBranch.branchCode,
            name: chosenBranch.name,
            phone: chosenBranch.phone,
            wabaPhoneNumber: chosenBranch.wabaPhoneNumber,
          }
        : null,
    });

    const queued = await NotificationDomainService.enqueueEvent({
      organizationId: clinicId,
      eventType,
      payload,
    });

    const dispatch = await NotificationDomainService.dispatchPendingOutboxEvents({
      organizationId: clinicId,
      outboxId: queued.id,
      batchSize: 1,
    });

    const finalEvent =
      (await NotificationDomainService.getOutboxEventById(clinicId, queued.id)) || queued;

    const delivered = finalEvent.status === "SENT";
    return NextResponse.json(
      {
        success: delivered,
        action: "send_test",
        event: finalEvent,
        dispatch,
        ...(delivered
          ? {}
          : {
              error:
                finalEvent.lastError ||
                "Hermes webhook did not confirm delivery. Check your Hermes service and HMAC secret.",
            }),
      },
      { status: delivered ? 200 : 502 }
    );
  } catch (error) {
    return handleAuthError(error);
  }
}
