import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError, getEffectiveBranchScope, assertControl, roleHasPermission, ForbiddenError } from "@/lib/auth-guard";
import { BillingDomainService } from "@/services/domain/billing-service";
import { BillReferenceError, CounterBillService } from "@/services/domain/counter-bill-service";
import { TestOrderNotBillableError } from "@/services/domain/test-order-service";
import { TherapyOrderError } from "@/services/domain/therapy-order-service";
import { MedicineNotBillableError } from "@/services/domain/medicine-billing-service";
import { BillingEntityError } from "@/services/domain/billing-entity-service";
import { ExtractedBillableItemSchema } from "@/lib/validations/clinical-ai";
import {
  billHeaderSchema,
  counterBillItemSchema,
  type CounterBillItem,
} from "@/lib/validations/billing";

const createInvoiceApiSchema = billHeaderSchema.extend({
  items: z
    .array(z.union([ExtractedBillableItemSchema, counterBillItemSchema]))
    .min(1, "At least one billable item is required"),
});

export async function GET(request: NextRequest) {
  try {
    const { clinicId, role, user } = await requireApiAccess(
      { billing: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );
    const scope = await getEffectiveBranchScope(clinicId, user.id, role);

    const { searchParams } = new URL(request.url);
    const patientId = searchParams.get("patientId") || undefined;
    const branchId = searchParams.get("branchId") || undefined;
    const billingEntityIdParam = searchParams.get("billingEntityId") || undefined;
    const status = (searchParams.get("status") as "DRAFT" | "ISSUED" | "PAID" | "VOID" | undefined) || undefined;
    const limit = searchParams.get("limit") ? parseInt(searchParams.get("limit")!, 10) : 50;

    const isValidBranchUuid = Boolean(
      branchId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(branchId)
    );
    const isValidEntityUuid = Boolean(
      billingEntityIdParam &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(billingEntityIdParam)
    );

    const data = await BillingDomainService.listInvoices(clinicId, {
      patientId,
      branchId: isValidBranchUuid ? branchId : undefined,
      billingEntityId: isValidEntityUuid ? billingEntityIdParam : undefined,
      allowedBranchIds: scope.isRestricted ? scope.allowedBranchIds : undefined,
      status,
      limit,
    });

    return NextResponse.json({
      success: true,
      count: data.length,
      invoices: data,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { clinicId, role, user } = await requireApiAccess(
      { billing: ["draft"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );
    const scope = await getEffectiveBranchScope(clinicId, user.id, role);

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid JSON request body" },
        { status: 400 }
      );
    }

    const parsed = createInvoiceApiSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    // Discounts are a privileged concession — enforce the per-staff operational control.
    const requestsDiscount = parsed.data.items.some(
      (item) => "discount" in item && typeof item.discount === "number" && item.discount > 0
    );
    if (requestsDiscount) {
      await assertControl(clinicId, user.id, role, "canGiveDiscounts");
    }

    // Issuing a bill or taking a payment follows the person's "Issue Bills" toggle, the same
    // as the /issue and /payments routes.
    if (parsed.data.issueImmediately || (parsed.data.payment?.amount ?? 0) > 0) {
      if (!roleHasPermission(role, { billing: ["issue"] })) {
        throw new ForbiddenError("Access forbidden: you cannot issue bills");
      }
      await assertControl(clinicId, user.id, role, "canIssueInvoices");
    }

    if (
      scope.isRestricted &&
      parsed.data.branchId &&
      !scope.allowedBranchIds.includes(parsed.data.branchId)
    ) {
      return NextResponse.json(
        { success: false, error: "Forbidden: You do not have access to this branch" },
        { status: 403 }
      );
    }

    const firstItem = parsed.data.items[0];
    const isDirectCounterItems = "description" in firstItem;

    if (isDirectCounterItems) {
      const draft = await CounterBillService.createDraft(clinicId, user.id, {
        ...parsed.data,
        items: parsed.data.items as CounterBillItem[],
      });
      const invoice = await CounterBillService.settle(clinicId, { id: user.id, email: user.email, role }, draft, {
        issue: parsed.data.issueImmediately,
        payment: parsed.data.payment,
      });
      return NextResponse.json({ success: true, invoice }, { status: 201 });
    }

    const invoice = await BillingDomainService.createDraftInvoiceFromItems({
      organizationId: clinicId,
      patientId: parsed.data.patientId,
      appointmentId: parsed.data.appointmentId,
      items: parsed.data.items as Array<z.infer<typeof ExtractedBillableItemSchema>>,
      billerUserId: user.id,
      branchId: parsed.data.branchId,
      billingEntityId: parsed.data.billingEntityId ?? null,
      invoiceType: parsed.data.invoiceType,
      notes: parsed.data.notes,
    });

    return NextResponse.json(
      {
        success: true,
        invoice,
      },
      { status: 201 }
    );
  } catch (error) {
    if (
      error instanceof BillingEntityError ||
      error instanceof BillReferenceError ||
      error instanceof TestOrderNotBillableError ||
      error instanceof TherapyOrderError ||
      error instanceof MedicineNotBillableError
    ) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code },
        { status: error.status }
      );
    }
    return handleAuthError(error);
  }
}
