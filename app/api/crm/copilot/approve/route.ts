import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError, getEffectiveBranchScope, getStaffAccessContext, roleHasPermission } from "@/lib/auth-guard";
import { PrescriptionDomainService } from "@/services/domain/prescription-service";
import { BillingDomainService } from "@/services/domain/billing-service";
import { AuditService } from "@/services/domain/audit-service";
import { NotificationDomainService } from "@/services/domain/notification-service";

const approveSchema = z.object({
  prescriptionId: z.string().uuid("Invalid prescription UUID"),
  invoiceId: z.string().uuid("Invalid invoice UUID").optional().nullable(),
  issueInvoiceNow: z.boolean().optional().default(false),
});

export async function POST(request: NextRequest) {
  try {
    const { clinicId, user, role } = await requireApiAccess(
      { prescription: ["approve"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname, control: ["canUseAiCopilot", "canApprovePrescriptions"] }
    );

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid JSON body" },
        { status: 400 }
      );
    }

    const parsed = approveSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const scope = await getEffectiveBranchScope(clinicId, user.id, role);
    if (scope.isRestricted) {
      const existingRx = await PrescriptionDomainService.getPrescriptionById(
        clinicId,
        parsed.data.prescriptionId
      );
      if (existingRx?.branchId && !scope.allowedBranchIds.includes(existingRx.branchId)) {
        return NextResponse.json(
          { success: false, error: "Forbidden: Prescription belongs to another branch" },
          { status: 403 }
        );
      }
    }

    // 1. Approve prescription (locks Rx, stamps approvedByUserId, enqueues prescription.approved)
    const approvedPrescription = await PrescriptionDomainService.approvePrescription({
      organizationId: clinicId,
      prescriptionId: parsed.data.prescriptionId,
      approvedByUserId: user.id,
    });
    await AuditService.record({
      organizationId: clinicId,
      branchId: approvedPrescription.branchId,
      actor: { id: user.id, email: user.email, role },
      action: "PRESCRIPTION_APPROVED",
      module: "opd",
      entityType: "prescription",
      entityId: approvedPrescription.id,
    });

    // 2. Handle invoice according to RBAC laws
    let approvedInvoice = null;
    let invoiceStatus = "NO_INVOICE";

    if (parsed.data.invoiceId) {
      const access = await getStaffAccessContext(clinicId, user.id, role);
      const canIssueBilling =
        role === "owner" ||
        (roleHasPermission(role, { billing: ["issue"] }) &&
          access.allowedPages.includes("billing") &&
          access.controls.canIssueInvoices === true);

      if (canIssueBilling && parsed.data.issueInvoiceNow) {
        approvedInvoice = await BillingDomainService.issueInvoice({
          organizationId: clinicId,
          invoiceId: parsed.data.invoiceId,
          issuedByUserId: user.id,
        });
        await AuditService.record({
          organizationId: clinicId,
          branchId: approvedInvoice.branchId,
          actor: { id: user.id, email: user.email, role },
          action: "INVOICE_ISSUED",
          module: "billing",
          entityType: "invoice",
          entityId: approvedInvoice.id,
          newData: { total: approvedInvoice.grandTotal },
        });
        invoiceStatus = "ISSUED";
      } else {
        // Without the Billing page, the "Issue Bills" control or the issue flag, keep invoice safely as DRAFT in DB for billing counter / receptionist
        approvedInvoice = await BillingDomainService.getInvoiceById(clinicId, parsed.data.invoiceId);
        invoiceStatus = "DRAFT_READY_FOR_DESK";
      }
    }

    // Trigger deferred WhatsApp outbox dispatch for this clinic only
    void NotificationDomainService.dispatchPendingOutboxEvents({
      organizationId: clinicId,
      batchSize: 10,
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      prescription: approvedPrescription,
      invoice: approvedInvoice,
      invoiceStatus,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
