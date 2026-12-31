import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { eq, and, desc, ne } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { patients } from "@/db/schema/patients";
import { doctors } from "@/db/schema/doctors";
import { prescriptions } from "@/db/schema/prescriptions";
import { invoices } from "@/db/schema/billing";
import { opdConsultations } from "@/db/schema/clinical";
import { appointments } from "@/db/schema/appointments";
import { requireApiAccess, handleAuthError, getEffectiveBranchScope } from "@/lib/auth-guard";
import { ClinicService } from "@/services/domain/clinic-service";
import { BranchService } from "@/services/domain/branch-service";
import { NotificationDomainService } from "@/services/domain/notification-service";
import { AppointmentDomainService } from "@/services/domain/appointment-service";
import { normalizePhoneE164 } from "@/lib/phone";
import { env } from "@/lib/env";
import { buildPublicInvoiceUrl } from "@/lib/public-invoice-token";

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
    action: z.literal("send_patient_document"),
    patientId: z.string().uuid("Invalid patient UUID"),
    recipientPhone: z.string().trim().min(10, "Valid mobile number is required"),
    documentType: z.enum(["prescription", "invoice", "medical_record", "appointment"]),
    documentId: z.string().uuid("Invalid document UUID").optional().nullable(),
    branchId: z.string().uuid().optional().nullable(),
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
    const { clinicId, role, user } = await requireApiAccess(
      { clinic: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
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
    const { clinicId } = await requireApiAccess(
      { appointment: ["create"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname, control: "canSendWhatsapp" }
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

      const isRescheduled = (apt.rescheduleCount ?? 0) > 0;
      const isCancelled = apt.status === "cancelled";
      const eventType = isCancelled
        ? "appointment.cancelled"
        : isRescheduled
        ? "appointment.rescheduled"
        : "appointment.confirmed";
      const doctorEventType = isCancelled
        ? "appointment.doctor_cancelled"
        : isRescheduled
        ? "appointment.doctor_rescheduled"
        : "appointment.doctor_notified";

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
          reason: apt.cancellationReason ?? null,
          channels: ["WHATSAPP"],
        },
      });

      const skippedByTrigger = Boolean(
        (queued.payloadJson as Record<string, unknown> | null)?.skippedByTrigger
      );

      // Also notify the assigned doctor if they have a WhatsApp or mobile number
      let doctorQueuedId: string | null = null;
      if (apt.doctorId) {
        const [docRow] = await db
          .select({
            fullName: doctors.fullName,
            whatsappPhone: doctors.whatsappPhone,
            phoneE164: doctors.phoneE164,
          })
          .from(doctors)
          .where(and(eq(doctors.organizationId, clinicId), eq(doctors.id, apt.doctorId)))
          .limit(1);
        const docPhone = docRow?.whatsappPhone || docRow?.phoneE164 || null;
        if (docPhone) {
          const docQueued = await NotificationDomainService.enqueueEvent({
            organizationId: clinicId,
            eventType: doctorEventType,
            payload: {
              appointmentId: apt.id,
              recipientRole: "DOCTOR",
              recipientName: docRow?.fullName || apt.doctorName || "Consulting Physician",
              recipientPhone: docPhone,
              branchId: apt.branchId,
              branchCode: apt.branchCode ?? null,
              branchName: apt.branchName ?? null,
              patientId: apt.patientId,
              patientName: apt.patientName ?? "Patient",
              patientPhone: normalizedPhone,
              doctorId: apt.doctorId,
              doctorName: docRow?.fullName || apt.doctorName || "Consulting Physician",
              department: apt.department,
              appointmentDate: apt.appointmentDate,
              timeSlot: apt.timeSlot,
              tokenNumber: apt.tokenNumber,
              reason: apt.cancellationReason ?? null,
              channels: ["WHATSAPP"],
            },
          });
          if (!docQueued.id.startsWith("skipped-")) {
            doctorQueuedId = docQueued.id;
          }
        }
      }

      if (skippedByTrigger && !doctorQueuedId) {
        return NextResponse.json(
          {
            success: false,
            delivered: false,
            event: queued,
            error:
              queued.lastError ||
              "This WhatsApp trigger is disabled in Settings → WhatsApp Notifications.",
          },
          { status: 409 }
        );
      }

      const dispatch = await NotificationDomainService.dispatchPendingOutboxEvents({
        organizationId: clinicId,
        batchSize: 5,
      });

      const finalEvent = skippedByTrigger
        ? queued
        : (await NotificationDomainService.getOutboxEventById(clinicId, queued.id)) || queued;
      const delivered = !skippedByTrigger && (finalEvent.status === "SENT" || dispatch.sent > 0);

      return NextResponse.json(
        {
          success: delivered,
          delivered,
          doctorNotified: Boolean(doctorQueuedId),
          event: finalEvent,
          dispatch,
          error: delivered
            ? undefined
            : finalEvent.lastError ||
              "Notification queued in outbox. Configure Hermes Webhook URL in Settings → Clinic Profile if needed.",
        },
        { status: delivered ? 200 : 202 }
      );
    }

    if (parsed.data.action === "send_patient_document") {
      const docInput = parsed.data;
      const normalizedPhone = normalizePhoneE164(docInput.recipientPhone);
      if (!normalizedPhone) {
        return NextResponse.json(
          { success: false, error: "Please enter a valid 10-digit mobile number." },
          { status: 400 }
        );
      }

      const [patientRow] = await db
        .select({
          id: patients.id,
          fullName: patients.fullName,
          uhid: patients.uhid,
          branchId: patients.branchId,
        })
        .from(patients)
        .where(
          and(eq(patients.organizationId, clinicId), eq(patients.id, docInput.patientId))
        )
        .limit(1);

      if (!patientRow) {
        return NextResponse.json(
          { success: false, error: "Patient not found in this clinic." },
          { status: 404 }
        );
      }

      const activeBranches = await BranchService.listBranches(clinicId, { isActiveOnly: true });
      const resolveBranch = (preferredBranchId?: string | null) =>
        (preferredBranchId
          ? activeBranches.find((b) => b.id === preferredBranchId)
          : null) ||
        (docInput.branchId
          ? activeBranches.find((b) => b.id === docInput.branchId)
          : null) ||
        (patientRow.branchId
          ? activeBranches.find((b) => b.id === patientRow.branchId)
          : null) ||
        activeBranches.find((b) => b.wabaPhoneNumber) ||
        activeBranches[0] ||
        null;

      let eventType = "prescription.approved";
      let payload: Record<string, unknown> = {};
      let resolvedBranch = resolveBranch(null);

      if (docInput.documentType === "prescription") {
        const rxConditions = [
          eq(prescriptions.organizationId, clinicId),
          eq(prescriptions.patientId, patientRow.id),
        ];
        if (docInput.documentId) {
          rxConditions.push(eq(prescriptions.id, docInput.documentId));
        }

        const [rx] = await db
          .select({
            id: prescriptions.id,
            diagnosis: prescriptions.diagnosis,
            chiefComplaint: prescriptions.chiefComplaint,
            itemsJson: prescriptions.itemsJson,
            followUpDate: prescriptions.followUpDate,
            createdAt: prescriptions.createdAt,
            doctorName: doctors.fullName,
          })
          .from(prescriptions)
          .leftJoin(doctors, eq(prescriptions.doctorId, doctors.id))
          .where(and(...rxConditions))
          .orderBy(desc(prescriptions.createdAt))
          .limit(1);

        if (!rx) {
          return NextResponse.json(
            {
              success: false,
              code: "DOCUMENT_NOT_FOUND",
              error:
                "No prescription has been created for this patient yet. Create or approve an Rx first.",
            },
            { status: 404 }
          );
        }

        const meds = Array.isArray(rx.itemsJson) ? rx.itemsJson : [];
        const medsSummary = meds
          .slice(0, 6)
          .map((m: { brandName?: string; genericName?: string; dosage?: string }) =>
            `${m.brandName || m.genericName || "Medicine"}${m.dosage ? ` (${m.dosage})` : ""}`
          )
          .join(", ");

        eventType = "prescription.approved";
        payload = {
          prescriptionId: rx.id,
          patientId: patientRow.id,
          patientName: patientRow.fullName,
          recipientPhone: normalizedPhone,
          doctorName: rx.doctorName || "Consulting Physician",
          appointmentDate: new Date(rx.createdAt).toISOString().slice(0, 10),
          diagnosis: rx.diagnosis || "OPD Consultation",
          followUpDate: rx.followUpDate || null,
          documentSummary: [
            rx.diagnosis ? `Diagnosis: ${rx.diagnosis}` : null,
            medsSummary ? `Rx: ${medsSummary}` : null,
          ]
            .filter(Boolean)
            .join(" | "),
        };
      } else if (docInput.documentType === "invoice") {
        const invConditions = [
          eq(invoices.organizationId, clinicId),
          eq(invoices.patientId, patientRow.id),
          // Patients never receive a bill that is still a draft
          ne(invoices.status, "DRAFT"),
        ];
        if (docInput.documentId) {
          invConditions.push(eq(invoices.id, docInput.documentId));
        }

        const [inv] = await db
          .select()
          .from(invoices)
          .where(and(...invConditions))
          .orderBy(desc(invoices.createdAt))
          .limit(1);

        if (!inv) {
          return NextResponse.json(
            {
              success: false,
              code: "DOCUMENT_NOT_FOUND",
              error:
                "No issued bill was found for this patient. Issue the bill first, then send it.",
            },
            { status: 404 }
          );
        }

        resolvedBranch = resolveBranch(inv.branchId);
        const grandTotal = Number(inv.grandTotal ?? 0);
        const paidAmount = Number(inv.amountPaid ?? 0);
        const balanceDue = Math.max(0, grandTotal - paidAmount);
        const isPaid = inv.status === "PAID" || balanceDue <= 0.01;
        const receiptUrl = buildPublicInvoiceUrl(env.NEXT_PUBLIC_APP_URL, clinicId, inv.id);

        eventType = isPaid ? "payment.received" : "invoice.issued";
        payload = {
          invoiceId: inv.id,
          patientId: patientRow.id,
          patientName: patientRow.fullName,
          recipientPhone: normalizedPhone,
          invoiceNumber: inv.invoiceNumber,
          amount: (isPaid ? paidAmount || grandTotal : grandTotal).toFixed(2),
          grandTotal: grandTotal.toFixed(2),
          amountPaid: paidAmount.toFixed(2),
          balanceDue: balanceDue.toFixed(2),
          paymentMode: inv.paymentMode || "upi",
          receiptUrl,
          documentSummary: `Invoice ${inv.invoiceNumber} ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â Total ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¹${grandTotal.toFixed(2)} (${inv.status})`,
        };
      } else if (docInput.documentType === "medical_record") {
        const workupConditions = [
          eq(opdConsultations.organizationId, clinicId),
          eq(opdConsultations.patientId, patientRow.id),
        ];
        if (docInput.documentId) {
          workupConditions.push(eq(opdConsultations.id, docInput.documentId));
        }

        const [workup] = await db
          .select({
            id: opdConsultations.id,
            consultationNumber: opdConsultations.consultationNumber,
            consultationDate: opdConsultations.consultationDate,
            workupReason: opdConsultations.workupReason,
            chiefComplaints: opdConsultations.chiefComplaints,
            advice: opdConsultations.advice,
            followUpDate: opdConsultations.followUpDate,
            doctorName: doctors.fullName,
          })
          .from(opdConsultations)
          .leftJoin(doctors, eq(opdConsultations.doctorRecordId, doctors.id))
          .where(and(...workupConditions))
          .orderBy(desc(opdConsultations.updatedAt))
          .limit(1);

        if (!workup) {
          return NextResponse.json(
            {
              success: false,
              code: "DOCUMENT_NOT_FOUND",
              error:
                "No OPD medical record or clinical workup has been created for this patient yet.",
            },
            { status: 404 }
          );
        }

        const complaints = Array.isArray(workup.chiefComplaints)
          ? workup.chiefComplaints.join(", ")
          : "";
        eventType = "appointment.post_visit_thank_you";
        payload = {
          consultationId: workup.id,
          consultationNumber: workup.consultationNumber,
          patientId: patientRow.id,
          patientName: patientRow.fullName,
          recipientPhone: normalizedPhone,
          doctorName: workup.doctorName || "Consulting Physician",
          appointmentDate: workup.consultationDate,
          followUpDate: workup.followUpDate || null,
          documentSummary: [
            workup.workupReason ? `Workup: ${workup.workupReason}` : null,
            complaints ? `Complaints: ${complaints}` : null,
            workup.advice ? `Advice: ${workup.advice}` : null,
          ]
            .filter(Boolean)
            .join(" | "),
        };
      } else {
        // appointment
        const aptConditions = [
          eq(appointments.organizationId, clinicId),
          eq(appointments.patientId, patientRow.id),
        ];
        if (docInput.documentId) {
          aptConditions.push(eq(appointments.id, docInput.documentId));
        }

        const [apt] = await db
          .select({
            id: appointments.id,
            branchId: appointments.branchId,
            appointmentDate: appointments.appointmentDate,
            timeSlot: appointments.timeSlot,
            tokenNumber: appointments.tokenNumber,
            department: appointments.department,
            doctorName: doctors.fullName,
          })
          .from(appointments)
          .leftJoin(doctors, eq(appointments.doctorId, doctors.id))
          .where(and(...aptConditions))
          .orderBy(desc(appointments.appointmentDate), desc(appointments.createdAt))
          .limit(1);

        if (!apt) {
          return NextResponse.json(
            {
              success: false,
              code: "DOCUMENT_NOT_FOUND",
              error: "No appointment found for this patient.",
            },
            { status: 404 }
          );
        }

        resolvedBranch = resolveBranch(apt.branchId);
        eventType = "appointment.confirmed";
        payload = {
          appointmentId: apt.id,
          patientId: patientRow.id,
          patientName: patientRow.fullName,
          recipientPhone: normalizedPhone,
          doctorName: apt.doctorName || "Consulting Physician",
          department: apt.department,
          appointmentDate: apt.appointmentDate,
          timeSlot: apt.timeSlot,
          tokenNumber: apt.tokenNumber,
        };
      }

      const queued = await NotificationDomainService.enqueueEvent({
        organizationId: clinicId,
        eventType,
        payload: {
          ...payload,
          branchId: resolvedBranch?.id ?? null,
          branchCode: resolvedBranch?.branchCode ?? null,
          branchName: resolvedBranch?.name ?? null,
          branchPhone: resolvedBranch?.phone ?? null,
          senderWabaPhone:
            resolvedBranch?.wabaPhoneNumber || resolvedBranch?.phone || null,
          senderBranchCode: resolvedBranch?.branchCode ?? null,
          channels: ["WHATSAPP"],
          source: "CRM_PATIENT_DOCUMENT_SEND",
          forceSend: true,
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
          action: "send_patient_document",
          eventType,
          webhookUrl: profile.broadcastWebhookUrl,
          event: finalEvent,
          dispatch,
          ...(delivered
            ? {}
            : {
                error:
                  finalEvent.lastError ||
                  "Hermes webhook did not confirm delivery. Check your Hermes VPS service and Broadcast Webhook URL.",
              }),
        },
        { status: delivered ? 200 : 502 }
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
