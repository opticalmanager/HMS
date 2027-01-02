import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError, getEffectiveBranchScope } from "@/lib/auth-guard";
import { AuditService } from "@/services/domain/audit-service";
import {
  BillingDomainService,
  InvoiceNotFoundError,
  CannotModifyIssuedInvoiceError,
} from "@/services/domain/billing-service";
import { TestOrderNotBillableError } from "@/services/domain/test-order-service";
import { TherapyOrderError } from "@/services/domain/therapy-order-service";
import { MedicineNotBillableError } from "@/services/domain/medicine-billing-service";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { clinicId, user, role } = await requireApiAccess(
      { billing: ["issue"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname, control: "canIssueInvoices" }
    );

    const { id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json(
        { success: false, error: "Invalid invoice UUID" },
        { status: 400 }
      );
    }

    const scope = await getEffectiveBranchScope(clinicId, user.id, role);
    if (scope.isRestricted) {
      const existing = await BillingDomainService.getInvoiceById(clinicId, id);
      if (existing && (!existing.branchId || !scope.allowedBranchIds.includes(existing.branchId))) {
        return NextResponse.json(
          { success: false, error: "Forbidden: Invoice belongs to another branch" },
          { status: 403 }
        );
      }
    }

    try {
      const issued = await BillingDomainService.issueInvoice({
        organizationId: clinicId,
        invoiceId: id,
        issuedByUserId: user.id,
      });
      await AuditService.record({
        organizationId: clinicId,
        branchId: issued.branchId,
        actor: { id: user.id, email: user.email, role },
        action: "INVOICE_ISSUED",
        module: "billing",
        entityType: "invoice",
        entityId: issued.id,
        newData: { total: issued.grandTotal },
      });

      return NextResponse.json({
        success: true,
        invoice: issued,
      });
    } catch (err: unknown) {
      if (err instanceof InvoiceNotFoundError) {
        return NextResponse.json(
          { success: false, error: err.message, code: err.code },
          { status: 404 }
        );
      }
      if (
        err instanceof CannotModifyIssuedInvoiceError ||
        err instanceof TestOrderNotBillableError ||
        err instanceof TherapyOrderError ||
        err instanceof MedicineNotBillableError
      ) {
        return NextResponse.json(
          { success: false, error: err.message, code: err.code },
          { status: 409 }
        );
      }
      throw err;
    }
  } catch (error) {
    return handleAuthError(error);
  }
}
