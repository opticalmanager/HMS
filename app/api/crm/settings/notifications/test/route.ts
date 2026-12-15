import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireClinicSession, handleAuthError } from "@/lib/auth-guard";
import { NotificationDomainService } from "@/services/domain/notification-service";
import { NotificationConfigService } from "@/services/domain/notification-config-service";
import { DEFAULT_NOTIFICATION_TEMPLATES } from "@/lib/whatsapp/default-notification-catalog";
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
    const { clinicId } = await requireClinicSession(
      { clinic: ["update"] },
      { headers: request.headers, redirectIfUnauthorized: false }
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

    const outboxEvent = await NotificationDomainService.enqueueEvent({
      organizationId: clinicId,
      eventType: input.templateKey,
      payload: {
        forceSend: true,
        source: "SETTINGS_NOTIFICATION_TEST",
        channels: ["WHATSAPP"],
        recipientPhone: normalizedPhone,
        patientName: input.patientName || sample.patientName || "Test Patient",
        doctorName: input.doctorName || sample.doctorName || "Dr. Rajeev Prasad",
        branchId: primaryBranch?.id ?? null,
        branchName: primaryBranch?.name || orgData.organization?.name || "Clinic",
        branchAddress: primaryBranch?.addressLine1 || sample.branchAddress || "",
        appointmentDate: todayStr,
        timeSlot: sample.time || "10:30 AM",
        tokenNumber: 14,
        department: sample.department || "Consultation",
        invoiceNumber: sample.invoiceNumber || "INV-TEST-001",
        amount: sample.amount || "500.00",
        reason: sample.reason || "",
        documentSummary: sample.documentSummary || "",
        ...(input.bodyOverride
          ? {
              messageText: [
                input.headerOverride ? `*${input.headerOverride}*` : "",
                input.bodyOverride,
                input.footerOverride ? `_${input.footerOverride}_` : "",
              ]
                .filter(Boolean)
                .join("\n\n"),
            }
          : {}),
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
