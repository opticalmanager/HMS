import "server-only";
import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { invoices, type InvoiceEntity } from "@/db/schema/billing";
import { patients } from "@/db/schema/patients";
import { appointments } from "@/db/schema/appointments";
import { computeLineItemGst } from "@/lib/indian-states";
import { buildBillNotes } from "@/lib/billing/draft-bill";
import type { BillHeader, BillPayment, CounterBillItem } from "@/lib/validations/billing";
import { collectTestOrderIds } from "@/lib/opd/test-orders";
import { collectBilledPlans } from "@/lib/opd/therapy-plan";
import { AuditService, type AuditActor } from "@/services/domain/audit-service";
import { TestOrderService } from "@/services/domain/test-order-service";
import { TherapyOrderService } from "@/services/domain/therapy-order-service";
import { MedicineBillingService } from "@/services/domain/medicine-billing-service";
import { collectMedicineLinks } from "@/lib/patients/medicine-billing";
import {
  BillingDomainService,
  CannotModifyIssuedInvoiceError,
  InvoiceNotFoundError,
  type GroundedInvoiceItem,
} from "@/services/domain/billing-service";
import {
  BillingEntityError,
  BillingEntityService,
  buildBillingEntitySnapshot,
} from "@/services/domain/billing-entity-service";

type CounterBillLine = GroundedInvoiceItem & {
  discount: number;
  gstRate: number;
  category?: string;
  testOrderId?: string;
  carePlanId?: string;
};

type BillInput = Omit<BillHeader, "issueImmediately" | "payment" | "branchId"> & {
  items: CounterBillItem[];
};

/** Someone else saved the draft after it was opened. Carries the copy that is saved now. */
export class DraftBillChangedError extends Error {
  code = "DRAFT_CHANGED";
  status = 409;
  constructor(public current: InvoiceEntity) {
    super("This draft was changed by someone else after you opened it. Open it again to see the latest copy.");
    this.name = "DraftBillChangedError";
  }
}

export class BillReferenceError extends Error {
  status = 404;
  constructor(message: string, public code: string) {
    super(message);
    this.name = "BillReferenceError";
  }
}

/** Bills typed into the built-in New Bill form, as drafts or issued straight away. */
export class CounterBillService {
  private static async resolveEntity(organizationId: string, billingEntityId?: string | null) {
    // Cached active entities avoid a round trip on every invoice
    const active = await BillingEntityService.listEntities(organizationId, { includeInactive: false });
    if (!billingEntityId) return active.find((e) => e.isDefault) ?? active[0] ?? null;

    const cached = active.find((e) => e.id === billingEntityId);
    if (cached) return cached;
    const entity = await BillingEntityService.getEntityById(organizationId, billingEntityId);
    if (!entity) {
      throw new BillingEntityError("Selected billing entity not found in this clinic.", 404, "NOT_FOUND");
    }
    if (!entity.isActive) {
      throw new BillingEntityError(
        "Selected billing entity is inactive. Please activate it in Settings first.",
        400,
        "ENTITY_INACTIVE"
      );
    }
    return entity;
  }

  private static async assertReferences(organizationId: string, input: BillInput) {
    const [patientRows, appointmentRows] = await Promise.all([
      db
        .select({ id: patients.id })
        .from(patients)
        .where(and(eq(patients.organizationId, organizationId), eq(patients.id, input.patientId)))
        .limit(1),
      input.appointmentId
        ? db
            .select({ id: appointments.id })
            .from(appointments)
            .where(
              and(
                eq(appointments.organizationId, organizationId),
                eq(appointments.id, input.appointmentId)
              )
            )
            .limit(1)
        : null,
    ]);
    if (patientRows.length === 0) {
      throw new BillReferenceError("Patient not found in this clinic.", "PATIENT_NOT_FOUND");
    }
    if (appointmentRows && appointmentRows.length === 0) {
      throw new BillReferenceError("Appointment not found in this clinic.", "APPOINTMENT_NOT_FOUND");
    }
  }

  private static async prepare(organizationId: string, input: BillInput) {
    const [entity] = await Promise.all([
      this.resolveEntity(organizationId, input.billingEntityId),
      this.assertReferences(organizationId, input),
      TestOrderService.assertBillable(
        organizationId,
        input.patientId,
        collectTestOrderIds(input.items)
      ),
      TherapyOrderService.assertBillable(organizationId, input.patientId, [
        ...collectBilledPlans(input.items).keys(),
      ]),
      MedicineBillingService.assertBillable(organizationId, input.patientId, input.items),
    ]);

    // Enforce non-GST entity default server-side unless explicitly overridden
    const gstMode =
      entity && !entity.isGstEnabled && !input.allowGstOverride ? "exempt" : input.gstMode;

    let itemDiscountTotal = 0;
    const items = input.items.map((it): CounterBillLine => {
      const calc = computeLineItemGst({
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        discount: it.discount,
        gstRate: gstMode === "exempt" ? 0 : it.gstRate,
        gstMode,
      });
      itemDiscountTotal += calc.discount;
      return {
        id: crypto.randomUUID(),
        name: it.description,
        description: it.description,
        category: it.category,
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
        ...(it.testOrderId ? { testOrderId: it.testOrderId } : {}),
        ...(it.carePlanId ? { carePlanId: it.carePlanId } : {}),
        ...collectMedicineLinks([it])[0],
      };
    });

    // `amount` already has the line discount taken off, so the invoice-level discount stays 0
    // and the discount is kept on the line and in the notes.
    return {
      entity,
      items,
      notes: buildBillNotes({
        placeOfSupply: input.placeOfSupply,
        gstMode,
        itemDiscountTotal,
        notes: input.notes,
      }),
    };
  }

  static async createDraft(
    organizationId: string,
    userId: string,
    input: BillInput & { branchId?: string | null }
  ): Promise<InvoiceEntity> {
    const { entity, items, notes } = await this.prepare(organizationId, input);
    return BillingDomainService.createDraftInvoiceFromGroundedItems({
      organizationId,
      patientId: input.patientId,
      appointmentId: input.appointmentId,
      branchId: input.branchId,
      billingEntityId: entity?.id ?? null,
      skipEntityCheck: Boolean(entity),
      invoiceType: input.invoiceType,
      invoiceDate: input.invoiceDate ?? null,
      groundedItems: items,
      billerUserId: userId,
      notes,
    });
  }

  /** Saves the form over a draft. The bill number changes only when the billing entity does. */
  static async replaceDraft(
    organizationId: string,
    invoiceId: string,
    input: BillInput & { expectedUpdatedAt?: string | null }
  ): Promise<InvoiceEntity> {
    const { entity, items, notes } = await this.prepare(organizationId, input);
    const totals = BillingDomainService.computeInvoiceTotals(items);

    return db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(invoices)
        .where(and(eq(invoices.organizationId, organizationId), eq(invoices.id, invoiceId)))
        .for("update");
      if (!existing) throw new InvoiceNotFoundError();
      if (existing.status !== "DRAFT") {
        throw new CannotModifyIssuedInvoiceError(
          `Bill ${existing.invoiceNumber} is already ${existing.status.toLowerCase()} and can no longer be edited.`
        );
      }
      if (
        input.expectedUpdatedAt &&
        new Date(input.expectedUpdatedAt).getTime() !== existing.updatedAt.getTime()
      ) {
        throw new DraftBillChangedError(existing);
      }

      let numbering = {};
      if (entity && entity.id !== existing.billingEntityId) {
        const reserved = await BillingEntityService.reserveNextInvoiceNumber(
          tx,
          organizationId,
          entity.id
        );
        numbering = {
          invoiceNumber: reserved.invoiceNumber,
          billingEntityId: entity.id,
          billingEntitySnapshotJson: reserved.entity
            ? buildBillingEntitySnapshot(reserved.entity)
            : null,
        };
      }

      const [updated] = await tx
        .update(invoices)
        .set({
          ...numbering,
          patientId: input.patientId,
          appointmentId: input.appointmentId ?? null,
          invoiceType: input.invoiceType,
          items: items as unknown as InvoiceEntity["items"],
          subtotal: totals.subtotal,
          taxTotal: totals.taxTotal,
          discountTotal: totals.discountTotal,
          grandTotal: totals.grandTotal,
          // A draft cannot hold payments, so everything on it is still due.
          balanceDue: totals.grandTotal,
          notes,
          ...(input.invoiceDate ? { createdAt: new Date(`${input.invoiceDate}T12:00:00+05:30`) } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(invoices.organizationId, organizationId), eq(invoices.id, invoiceId)))
        .returning();
      return updated;
    });
  }

  /** Issues the bill and records the payment, when the person asked for either. */
  static async settle(
    organizationId: string,
    actor: AuditActor,
    invoice: InvoiceEntity,
    options: { issue: boolean; payment?: BillPayment | null }
  ): Promise<InvoiceEntity> {
    let current = invoice;
    if (options.issue) {
      current = await BillingDomainService.issueInvoice({
        organizationId,
        invoiceId: current.id,
        preloadedInvoice: current,
      });
      await AuditService.record({
        organizationId,
        branchId: current.branchId,
        actor,
        action: "INVOICE_ISSUED",
        module: "billing",
        entityType: "invoice",
        entityId: current.id,
        newData: { total: current.grandTotal },
      });
    }
    if (options.payment && options.payment.amount > 0) {
      const result = await BillingDomainService.recordPayment({
        organizationId,
        invoiceId: current.id,
        collectedByUserId: actor.id,
        amount: options.payment.amount,
        paymentMode: options.payment.paymentMode,
        transactionReference: options.payment.transactionReference ?? null,
        isAdvance: options.payment.isAdvance ?? false,
        preloadedInvoice: current,
      });
      current = result.invoice;
      await AuditService.record({
        organizationId,
        branchId: current.branchId,
        actor,
        action: "PAYMENT_RECORDED",
        module: "billing",
        entityType: "invoice",
        entityId: current.id,
        newData: {
          receiptNumber: result.payment.receiptNumber,
          amount: result.payment.amount,
          paymentMode: result.payment.paymentMode,
          balanceDue: current.balanceDue,
        },
      });
    }
    return current;
  }
}
