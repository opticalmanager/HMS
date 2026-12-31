import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError, getEffectiveBranchScope } from "@/lib/auth-guard";
import { AuditService } from "@/services/domain/audit-service";
import {
  BillingDomainService,
  InvoiceNotFoundError,
  CannotModifyIssuedInvoiceError,
  InvalidPaymentError,
} from "@/services/domain/billing-service";

const recordPaymentSchema = z.object({
  amount: z.coerce.number().positive("Payment amount must be greater than zero."),
  paymentMode: z.enum(["cash", "upi", "card", "netbanking", "insurance"]),
  transactionReference: z.string().trim().max(120).optional().nullable(),
  isAdvance: z.boolean().optional(),
  paymentDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Format: YYYY-MM-DD")
    .optional()
    .nullable(),
});

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { clinicId, user, role } = await requireApiAccess(
      { billing: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );
    const scope = await getEffectiveBranchScope(clinicId, user.id, role);

    const { id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json({ success: false, error: "Invalid invoice UUID" }, { status: 400 });
    }

    const existing = await BillingDomainService.getInvoiceById(clinicId, id);
    if (!existing) {
      return NextResponse.json(
        { success: false, error: "Invoice not found.", code: "INVOICE_NOT_FOUND" },
        { status: 404 }
      );
    }
    if (scope.isRestricted && (!existing.branchId || !scope.allowedBranchIds.includes(existing.branchId))) {
      return NextResponse.json(
        { success: false, error: "Forbidden: Invoice belongs to another branch" },
        { status: 403 }
      );
    }

    const list = await BillingDomainService.listPayments(clinicId, id);
    return NextResponse.json({
      success: true,
      count: list.length,
      payments: list,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}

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
      return NextResponse.json({ success: false, error: "Invalid invoice UUID" }, { status: 400 });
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

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid JSON request body" },
        { status: 400 }
      );
    }

    const parsed = recordPaymentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    try {
      const result = await BillingDomainService.recordPayment({
        organizationId: clinicId,
        invoiceId: id,
        amount: parsed.data.amount,
        paymentMode: parsed.data.paymentMode,
        transactionReference: parsed.data.transactionReference,
        isAdvance: parsed.data.isAdvance,
        paymentDate: parsed.data.paymentDate,
        collectedByUserId: user.id,
      });
      await AuditService.record({
        organizationId: clinicId,
        branchId: result.invoice.branchId,
        actor: { id: user.id, email: user.email, role },
        action: "PAYMENT_RECORDED",
        module: "billing",
        entityType: "invoice",
        entityId: result.invoice.id,
        newData: {
          receiptNumber: result.payment.receiptNumber,
          amount: result.payment.amount,
          paymentMode: result.payment.paymentMode,
          balanceDue: result.invoice.balanceDue,
        },
      });

      return NextResponse.json(
        {
          success: true,
          ...result,
        },
        { status: 201 }
      );
    } catch (err: unknown) {
      if (err instanceof InvoiceNotFoundError) {
        return NextResponse.json(
          { success: false, error: err.message, code: err.code },
          { status: 404 }
        );
      }
      if (err instanceof CannotModifyIssuedInvoiceError) {
        return NextResponse.json(
          { success: false, error: err.message, code: err.code },
          { status: 409 }
        );
      }
      if (err instanceof InvalidPaymentError) {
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
