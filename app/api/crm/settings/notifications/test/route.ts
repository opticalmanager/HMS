import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError } from "@/lib/auth-guard";
import { NotificationDomainService } from "@/services/domain/notification-service";
import { NotificationConfigService } from "@/services/domain/notification-config-service";
import {
  DEFAULT_NOTIFICATION_TEMPLATES,
  renderNotificationTemplate,
} from "@/lib/whatsapp/default-notification-catalog";
import { normalizePhoneE164 } from "@/lib/phone";
import { ClinicService } from "@/services/domain/clinic-service";

const testSchema = z.object({
  templateKey: z.string().trim().min(2).max(100),
  recipientPhone: z.string().trim().min(10, "Valid mobile number is required"),
  patientName: z.string().trim().min(1).max(120).optional(),
  doctorName: z.string().trim().min(1).max(120).optional(),
  bodyOverride: z.string().trim().max(4000).optional(),
  headerOverride: z.string().trim().max(120).optional().nullable(),
  footerOverride: z.string().trim().max(120).optional().nullable(),
});

export async function POST(request: NextRequest) {
  try {
    const { clinicId } = await requireApiAccess(
      { clinic: ["update"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    const body = await request.json().catch(() => null);
    const parsed = testSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid test notification payload",
        },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const normalizedPhone = normalizePhoneE164(input.recipientPhone);
    if (!normalizedPhone) {
      return NextResponse.json(
        { success: false, error: "Invalid phone number format" },
        { status: 400 }
      );
    }

    const [orgData, config] = await Promise.all([
      ClinicService.getClinicOrganizationAndBranches(clinicId),
      NotificationConfigService.getClinicNotificationConfig(clinicId),
    ]);

    const primaryBranch =
      orgData.branches.find((b) => b.isPrimary) || orgData.branches[0] || null;
    const def = DEFAULT_NOTIFICATION_TEMPLATES.find(
      (d) => d.templateKey === input.templateKey
    );
    const activeTpl = config.templates.find(
      (t) => t.templateKey === input.templateKey
    );
    const sample = def?.sampleValues || {};
    const todayStr = new Date().toISOString().split("T")[0];
    const resolvedPatientName =
      input.patientName || sample.patientName || "Test Patient";
    const resolvedDoctorName =
      input.doctorName || sample.doctorName || "Dr. Rajeev Prasad";
    const resolvedBranchName =
      primaryBranch?.name || orgData.organization?.name || "Clinic";
    const resolvedBranchAddress =
      primaryBranch?.addressLine1 || sample.branchAddress || "";
    const resolvedTime = sample.time || "10:30 AM";
    const resolvedDepartment = sample.department || "Consultation";
    const resolvedInvoiceNumber = sample.invoiceNumber || "INV-TEST-001";
    const resolvedAmount = sample.amount || "500.00";

    const renderVars: Record<string, string> = {
      ...sample,
      clinicName: resolvedBranchName,
      branchName: resolvedBranchName,
      branchAddress: resolvedBranchAddress,
      patientName: resolvedPatientName,
      doctorName: resolvedDoctorName,
      appointmentDate: todayStr,
      date: todayStr,
      timeSlot: resolvedTime,
      time: resolvedTime,
      tokenNumber: "#14",
      token: "#14",
      department: resolvedDepartment,
      invoiceNumber: resolvedInvoiceNumber,
      amount: resolvedAmount,
    };

    const renderedOverrideText = input.bodyOverride
      ? [
          input.headerOverride
            ? `*${renderNotificationTemplate(input.headerOverride, renderVars)}*`
            : "",
          renderNotificationTemplate(input.bodyOverride, renderVars),
          input.footerOverride
            ? `_${renderNotificationTemplate(input.footerOverride, renderVars)}_`
            : "",
        ]
          .filter((part) => part.trim().length > 0)
          .join("\n\n")
      : "";

    const outboxEvent = await NotificationDomainService.enqueueEvent({
      organizationId: clinicId,
      eventType: input.templateKey,
      payload: {
        forceSend: true,
        source: "SETTINGS_NOTIFICATION_TEST",
        channels: ["WHATSAPP"],
        recipientPhone: normalizedPhone,
        patientName: resolvedPatientName,
        doctorName: resolvedDoctorName,
        branchId: primaryBranch?.id ?? null,
        branchName: resolvedBranchName,
        branchAddress: resolvedBranchAddress,
        appointmentDate: todayStr,
        timeSlot: resolvedTime,
        tokenNumber: 14,
        department: resolvedDepartment,
        invoiceNumber: resolvedInvoiceNumber,
        amount: resolvedAmount,
        reason: sample.reason || "",
        documentSummary: sample.documentSummary || "",
        ...(renderedOverrideText ? { messageText: renderedOverrideText } : {}),
        templateName: activeTpl?.metaTemplateName || def?.metaTemplateName,
      },
    });

    const dispatch = await NotificationDomainService.dispatchPendingOutboxEvents({
      organizationId: clinicId,
      outboxId: outboxEvent.id,
      batchSize: 5,
    }).catch(() => null);

    return NextResponse.json({
      success: true,
      outboxId: outboxEvent.id,
      dispatch,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
