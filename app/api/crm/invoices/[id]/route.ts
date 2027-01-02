import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { patients } from "@/db/schema/patients";
import { branches } from "@/db/schema/branches";
import { appointments } from "@/db/schema/appointments";
import { doctors } from "@/db/schema/doctors";
import { invoices } from "@/db/schema/billing";
import { requireApiAccess, handleAuthError, getEffectiveBranchScope, assertControl, roleHasPermission, ForbiddenError } from "@/lib/auth-guard";
import {
  BillingDomainService,
  CannotModifyIssuedInvoiceError,
  InvalidPaymentError,
  InvoiceNotFoundError,
} from "@/services/domain/billing-service";
import { TestOrderNotBillableError } from "@/services/domain/test-order-service";
import { TherapyOrderError } from "@/services/domain/therapy-order-service";
import { MedicineNotBillableError } from "@/services/domain/medicine-billing-service";
import { collectMedicineLinks } from "@/lib/patients/medicine-billing";
import { BillingEntityError } from "@/services/domain/billing-entity-service";
import {
  BillReferenceError,
  CounterBillService,
  DraftBillChangedError,
} from "@/services/domain/counter-bill-service";
import { replaceDraftBillSchema } from "@/lib/validations/billing";

const patchInvoiceSchema = z.object({
  notes: z.string().nullable().optional(),
  items: z
    .array(
      z.object({
        id: z.string().optional(),
        description: z.string().trim().min(1, "Item description is required"),
        quantity: z.number().min(1),
        unitPrice: z.number().min(0),
        discountPercent: z.number().min(0).max(100).optional(),
        taxRatePercent: z.number().min(0).max(100).optional(),
        category: z.enum(["consultation", "procedure", "medicine", "lab_test", "nursing", "room_rent", "other"]).optional(),
      })
    )
    .min(1, "At least one line item is required")
    .optional(),
});

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { clinicId, role, user } = await requireApiAccess(
      { billing: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );
    const scope = await getEffectiveBranchScope(clinicId, user.id, role);

    const { id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json(
        { success: false, error: "Invalid invoice UUID" },
        { status: 400 }
      );
    }

    const invoice = await BillingDomainService.getInvoiceById(clinicId, id);
    if (!invoice) {
      return NextResponse.json(
        { success: false, error: "Invoice not found.", code: "INVOICE_NOT_FOUND" },
        { status: 404 }
      );
    }
    if (scope.isRestricted && (!invoice.branchId || !scope.allowedBranchIds.includes(invoice.branchId))) {
      return NextResponse.json(
        { success: false, error: "Forbidden: Invoice belongs to another branch" },
        { status: 403 }
      );
    }

    const [payments, patientRows, branchRows, appointmentDocRows] = await Promise.all([
      BillingDomainService.listPayments(clinicId, id),
      db
        .select({
          id: patients.id,
          uhid: patients.uhid,
          fullName: patients.fullName,
          phone: patients.phone,
          phoneE164: patients.phoneE164,
          age: patients.age,
          gender: patients.gender,
          address: patients.address,
        })
        .from(patients)
        .where(and(eq(patients.organizationId, clinicId), eq(patients.id, invoice.patientId)))
        .limit(1),
      db
        .select({
          id: branches.id,
          name: branches.name,
          branchCode: branches.branchCode,
        })
        .from(branches)
        .where(and(eq(branches.organizationId, clinicId), eq(branches.id, invoice.branchId)))
        .limit(1),
      invoice.appointmentId
        ? db
            .select({
              doctorName: doctors.fullName,
              specialty: doctors.specialty,
            })
            .from(appointments)
            .innerJoin(doctors, eq(appointments.doctorId, doctors.id))
            .where(
              and(
                eq(appointments.organizationId, clinicId),
                eq(appointments.id, invoice.appointmentId)
              )
            )
            .limit(1)
        : Promise.resolve([]),
    ]);

    return NextResponse.json({
      success: true,
      invoice,
      payments,
      patient: patientRows[0] ?? null,
      branch: branchRows[0] ?? null,
      doctorName: appointmentDocRows[0]?.doctorName ?? "",
      operatorName: user.name || "",
    });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { clinicId, user, role } = await requireApiAccess(
      { billing: ["draft"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    const { id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json(
        { success: false, error: "Invalid invoice UUID" },
        { status: 400 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = patchInvoiceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid invoice update payload",
        },
        { status: 400 }
      );
    }

    // Discounts are a privileged concession — enforce the per-staff operational control.
    const requestsDiscount = (parsed.data.items ?? []).some(
      (item) => typeof item.discountPercent === "number" && item.discountPercent > 0
    );
    if (requestsDiscount) {
      await assertControl(clinicId, user.id, role, "canGiveDiscounts");
    }

    const [existing, scope] = await Promise.all([
      BillingDomainService.getInvoiceById(clinicId, id),
      getEffectiveBranchScope(clinicId, user.id, role),
    ]);
    if (!existing) {
      return NextResponse.json(
        { success: false, error: "Invoice not found." },
        { status: 404 }
      );
    }
    if (scope.isRestricted && (!existing.branchId || !scope.allowedBranchIds.includes(existing.branchId))) {
      return NextResponse.json(
        { success: false, error: "Forbidden: Invoice belongs to another branch" },
        { status: 403 }
      );
    }

    if (existing.status !== "DRAFT") {
      return NextResponse.json(
        {
          success: false,
          error: `Cannot edit ${existing.status} invoice. Only DRAFT invoices can be modified.`,
        },
        { status: 409 }
      );
    }

    let computedItems = existing.items;
    let subtotalNum = Number(existing.subtotal || 0);
    let taxTotalNum = Number(existing.taxTotal || 0);
    let discountTotalNum = Number(existing.discountTotal || 0);
    let grandTotalNum = Number(existing.grandTotal || 0);

    if (parsed.data.items) {
      subtotalNum = 0;
      taxTotalNum = 0;
      discountTotalNum = 0;
      // The editor does not know about ordered tests and therapies, so their link is carried over.
      const existingItems = new Map(existing.items.map((item) => [item.id, item]));
      computedItems = parsed.data.items.map((item, idx) => {
        const previous = item.id ? existingItems.get(item.id) : undefined;
        const { testOrderId, carePlanId } = previous ?? {};
        const lineGross = item.quantity * item.unitPrice;
        const discountPct = item.discountPercent ?? 0;
        const taxPct = item.taxRatePercent ?? 0;
        const lineDiscount = (lineGross * discountPct) / 100;
        const taxable = lineGross - lineDiscount;
        const lineTax = (taxable * taxPct) / 100;
        const lineAmount = taxable + lineTax;
        subtotalNum += lineGross;
        discountTotalNum += lineDiscount;
        taxTotalNum += lineTax;
        return {
          id: item.id || `item-${idx + 1}`,
          description: item.description,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          discountPercent: discountPct,
          taxRatePercent: taxPct,
          gstRate: taxPct,
          amount: Number(lineAmount.toFixed(2)),
          category: item.category || "consultation",
          ...(testOrderId ? { testOrderId } : {}),
          ...(carePlanId ? { carePlanId } : {}),
          ...collectMedicineLinks([previous ?? null])[0],
        };
      });
      grandTotalNum = Math.max(0, subtotalNum - discountTotalNum + taxTotalNum);
    }

    const amountPaidNum = Number(existing.amountPaid || 0);
    const balanceDueNum = Math.max(0, grandTotalNum - amountPaidNum);

    const [updated] = await db
      .update(invoices)
      .set({
        ...(parsed.data.notes !== undefined ? { notes: parsed.data.notes } : {}),
        ...(parsed.data.items
          ? {
              items: computedItems,
              subtotal: subtotalNum.toFixed(2),
              taxTotal: taxTotalNum.toFixed(2),
              discountTotal: discountTotalNum.toFixed(2),
              grandTotal: grandTotalNum.toFixed(2),
              balanceDue: balanceDueNum.toFixed(2),
            }
          : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(invoices.id, id), eq(invoices.organizationId, clinicId)))
      .returning();

    return NextResponse.json({
      success: true,
      invoice: updated,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}

/**
 * Saves the New Bill form over an existing draft, and issues it when `issueImmediately` is set.
 */
export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { clinicId, user, role } = await requireApiAccess(
      { billing: ["draft"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    const { id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json({ success: false, error: "Invalid invoice UUID" }, { status: 400 });
    }

    const parsed = replaceDraftBillSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid bill" },
        { status: 400 }
      );
    }
    const bill = parsed.data;

    if (bill.items.some((item) => item.discount > 0)) {
      await assertControl(clinicId, user.id, role, "canGiveDiscounts");
    }
    if (bill.issueImmediately || bill.payment) {
      if (!roleHasPermission(role, { billing: ["issue"] })) {
        throw new ForbiddenError("Access forbidden: you cannot issue bills");
      }
      await assertControl(clinicId, user.id, role, "canIssueInvoices");
    }

    const [existing, scope] = await Promise.all([
      BillingDomainService.getInvoiceById(clinicId, id),
      getEffectiveBranchScope(clinicId, user.id, role),
    ]);
    if (!existing) throw new InvoiceNotFoundError();
    if (scope.isRestricted && !scope.allowedBranchIds.includes(existing.branchId)) {
      throw new ForbiddenError("Forbidden: Invoice belongs to another branch");
    }

    const draft = await CounterBillService.replaceDraft(clinicId, id, bill);
    const invoice = await CounterBillService.settle(clinicId, { id: user.id, email: user.email, role }, draft, {
      issue: bill.issueImmediately,
      payment: bill.payment,
    });
    return NextResponse.json({ success: true, invoice });
  } catch (error) {
    if (
      error instanceof InvoiceNotFoundError ||
      error instanceof CannotModifyIssuedInvoiceError ||
      error instanceof DraftBillChangedError ||
      error instanceof BillReferenceError ||
      error instanceof TestOrderNotBillableError ||
      error instanceof TherapyOrderError ||
      error instanceof MedicineNotBillableError ||
      error instanceof BillingEntityError ||
      error instanceof InvalidPaymentError
    ) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code },
        { status: error.status }
      );
    }
    return handleAuthError(error);
  }
}
