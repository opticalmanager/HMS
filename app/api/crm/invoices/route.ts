import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError, getEffectiveBranchScope, assertControl, roleHasPermission, ForbiddenError } from "@/lib/auth-guard";
import { AuditService } from "@/services/domain/audit-service";
import {
  BillingDomainService,
  type GroundedInvoiceItem,
} from "@/services/domain/billing-service";
import {
  BillingEntityError,
  BillingEntityService,
} from "@/services/domain/billing-entity-service";
import { ExtractedBillableItemSchema } from "@/lib/validations/clinical-ai";
import { computeLineItemGst } from "@/lib/indian-states";
import crypto from "node:crypto";

const directBillItemSchema = z.object({
  description: z.string().min(1, "Item description is required"),
  category: z.string().optional(),
  quantity: z.coerce.number().positive().default(1),
  unitPrice: z.coerce.number().min(0),
  gstRate: z.coerce.number().min(0).max(100).default(0),
  discount: z.coerce.number().min(0).default(0),
});

const createInvoiceApiSchema = z.object({
  patientId: z.string().uuid("Invalid patient UUID"),
  appointmentId: z.string().uuid("Invalid appointment UUID").optional().nullable(),
  branchId: z.string().uuid("Invalid branch UUID").optional().nullable(),
  billingEntityId: z.string().uuid("Invalid billing entity UUID").optional().nullable(),
  allowGstOverride: z.boolean().optional().default(false),
  invoiceType: z
    .enum(["opd", "ipd", "pharmacy", "lab", "combined"])
    .optional()
    .default("opd"),
  gstMode: z.enum(["exclude", "include", "exempt"]).optional().default("exclude"),
  invoiceDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Invoice date must be YYYY-MM-DD")
    .optional()
    .nullable(),
  placeOfSupply: z.string().trim().max(100).optional().nullable(),
  items: z
    .array(z.union([ExtractedBillableItemSchema, directBillItemSchema]))
    .min(1, "At least one billable item is required"),
  notes: z.string().optional().nullable(),
  issueImmediately: z.boolean().optional().default(false),
  payment: z
    .object({
      amount: z.coerce.number().positive(),
      paymentMode: z.enum(["cash", "upi", "card", "netbanking", "insurance"]),
      transactionReference: z.string().trim().max(120).optional().nullable(),
      isAdvance: z.boolean().optional(),
    })
    .optional()
    .nullable(),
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
      // Use cached active entities list to avoid uncached round-trips on every invoice
      const activeEntities = await BillingEntityService.listEntities(clinicId, {
        includeInactive: false,
      });
      let resolvedEntity = null;
      if (parsed.data.billingEntityId) {
        resolvedEntity = activeEntities.find((e) => e.id === parsed.data.billingEntityId) ?? null;
        if (!resolvedEntity) {
          // Check DB once to distinguish 404 (missing) vs 400 (inactive)
          const anyEntity = await BillingEntityService.getEntityById(
            clinicId,
            parsed.data.billingEntityId
          );
          if (!anyEntity) {
            return NextResponse.json(
              { success: false, error: "Selected billing entity not found in this clinic." },
              { status: 404 }
            );
          }
          if (!anyEntity.isActive) {
            return NextResponse.json(
              {
                success: false,
                error: "Selected billing entity is inactive. Please activate it in Settings first.",
              },
              { status: 400 }
            );
          }
          resolvedEntity = anyEntity;
        }
      } else {
        resolvedEntity = activeEntities.find((e) => e.isDefault) ?? activeEntities[0] ?? null;
      }

      // Enforce non-GST entity default server-side unless explicitly overridden
      const gstMode =
        resolvedEntity && !resolvedEntity.isGstEnabled && !parsed.data.allowGstOverride
          ? "exempt"
          : parsed.data.gstMode;
      let totalLineDiscount = 0;
      const groundedItems: Array<GroundedInvoiceItem & { discount?: number; gstRate?: number }> =
        (parsed.data.items as Array<z.infer<typeof directBillItemSchema>>).map((it) => {
          const calc = computeLineItemGst({
            quantity: it.quantity,
            unitPrice: it.unitPrice,
            discount: it.discount,
            gstRate: gstMode === "exempt" ? 0 : it.gstRate,
            gstMode,
          });
          totalLineDiscount += calc.discount;
          return {
            id: crypto.randomUUID(),
            name: it.description,
            description: it.description,
            quantity: it.quantity,
            unitPrice: it.unitPrice,
            amount: calc.taxableValue,
            taxRate: calc.gstRate,
            gstRate: calc.gstRate,
            discount: calc.discount,
            taxAmount: calc.gstAmount,
            total: calc.lineTotal,
            tariffId: null,
            priceSource: "DOCTOR_OVERRIDE",
            confidence: 1,
            matchScore: 1,
            needsReview: false,
          };
        });

      // computeInvoiceTotals subtracts discountTotal from (subtotal + taxTotal);
      // since calc.taxableValue already reflects line discount, we store totalLineDiscount
      // in notes/meta or pass discountTotal = 0 while preserving line-level discount in items.
      // Let's keep grandTotal exact: subtotal = sum(taxableValue), taxTotal = sum(gstAmount), grandTotal = sum(lineTotal).
      const notesWithMeta = [
        parsed.data.placeOfSupply ? `Place of Supply: ${parsed.data.placeOfSupply}` : null,
        `GST Mode: ${gstMode.toUpperCase()}`,
        totalLineDiscount > 0 ? `Item Discounts: ₹${totalLineDiscount.toFixed(2)}` : null,
        parsed.data.notes || null,
      ]
        .filter(Boolean)
        .join(" · ");

      let invoice = await BillingDomainService.createDraftInvoiceFromGroundedItems({
        organizationId: clinicId,
        patientId: parsed.data.patientId,
        appointmentId: parsed.data.appointmentId,
        branchId: parsed.data.branchId,
        billingEntityId: resolvedEntity?.id ?? null,
        skipEntityCheck: Boolean(resolvedEntity),
        invoiceType: parsed.data.invoiceType,
        invoiceDate: parsed.data.invoiceDate ?? null,
        groundedItems,
        billerUserId: user.id,
        notes: notesWithMeta,
      });

      if (parsed.data.issueImmediately) {
        invoice = await BillingDomainService.issueInvoice({
          organizationId: clinicId,
          invoiceId: invoice.id,
          preloadedInvoice: invoice,
        });
        await AuditService.record({
          organizationId: clinicId,
          branchId: invoice.branchId,
          actor: { id: user.id, email: user.email, role },
          action: "INVOICE_ISSUED",
          module: "billing",
          entityType: "invoice",
          entityId: invoice.id,
          newData: { total: invoice.grandTotal },
        });
      }

      if (parsed.data.payment && parsed.data.payment.amount > 0) {
        const payResult = await BillingDomainService.recordPayment({
          organizationId: clinicId,
          invoiceId: invoice.id,
          collectedByUserId: user.id,
          amount: parsed.data.payment.amount,
          paymentMode: parsed.data.payment.paymentMode,
          transactionReference: parsed.data.payment.transactionReference ?? null,
          isAdvance: parsed.data.payment.isAdvance ?? false,
          preloadedInvoice: invoice,
        });
        invoice = payResult.invoice;
        await AuditService.record({
          organizationId: clinicId,
          branchId: invoice.branchId,
          actor: { id: user.id, email: user.email, role },
          action: "PAYMENT_RECORDED",
          module: "billing",
          entityType: "invoice",
          entityId: invoice.id,
          newData: {
            receiptNumber: payResult.payment.receiptNumber,
            amount: payResult.payment.amount,
            paymentMode: payResult.payment.paymentMode,
            balanceDue: invoice.balanceDue,
          },
        });
      }

      return NextResponse.json(
        {
          success: true,
          invoice,
        },
        { status: 201 }
      );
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
    if (error instanceof BillingEntityError) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code },
        { status: error.status }
      );
    }
    return handleAuthError(error);
  }
}
