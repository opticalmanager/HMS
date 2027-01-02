import "server-only";
import crypto from "node:crypto";
import { eq, and, desc, sql, inArray } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import {
  invoices,
  payments,
  type InvoiceEntity,
  type NewInvoiceEntity,
  type PaymentEntity,
} from "@/db/schema/billing";
import { branches } from "@/db/schema/branches";
import { patients } from "@/db/schema/patients";
import { profiles, type NewProfile } from "@/db/schema/profiles";
import { member, user } from "@/db/schema/auth";
import { env } from "@/lib/env";
import { getOrSetCache } from "@/lib/server-cache";
import { fuzzyMatchTariffs } from "@/lib/fuzzy-search";
import { formatSequenceNumber } from "@/utils/document-series";
import { enqueueWebhookEvent } from "./notification-service";
import { buildPublicInvoiceUrl } from "@/lib/public-invoice-token";
import {
  BillingEntityError,
  BillingEntityService,
  buildBillingEntitySnapshot,
} from "./billing-entity-service";
import { collectTestOrderIds } from "@/lib/opd/test-orders";
import { collectBilledPlans } from "@/lib/opd/therapy-plan";
import { TestOrderService } from "./test-order-service";
import { TherapyOrderService } from "./therapy-order-service";
import { MedicineBillingService } from "./medicine-billing-service";
import type { ExtractedBillableItem } from "@/lib/validations/clinical-ai";

export class CannotModifyIssuedInvoiceError extends Error {
  code = "INVOICE_ALREADY_FINALIZED";
  status = 409;
  constructor(message = "Only DRAFT invoices can be modified.") {
    super(message);
    this.name = "CannotModifyIssuedInvoiceError";
  }
}

export class InvoiceNotFoundError extends Error {
  code = "INVOICE_NOT_FOUND";
  status = 404;
  constructor(message = "Invoice not found.") {
    super(message);
    this.name = "InvoiceNotFoundError";
  }
}

export class InvalidPaymentError extends Error {
  code: string;
  status: number;
  constructor(message = "Invalid payment amount or invoice state.", status = 400, code = "INVALID_PAYMENT") {
    super(message);
    this.name = "InvalidPaymentError";
    this.status = status;
    this.code = code;
  }
}

export interface GroundedInvoiceItem {
  id: string;
  name: string;
  description?: string;
  quantity: number;
  unitPrice: number;
  amount: number;
  taxRate: number;
  taxAmount: number;
  total: number;
  tariffId?: string | null;
  priceSource: "OFFICIAL_TARIFF" | "DOCTOR_OVERRIDE";
  confidence: number;
  matchScore: number;
  needsReview: boolean;
  /** The prescribed therapy plan that this line bills. */
  carePlanId?: string;
  /** The approved prescription, and the position in it, that this line bills. */
  prescriptionId?: string;
  prescriptionItem?: number;
}

export interface CreateDraftInvoiceInput {
  organizationId: string;
  patientId: string;
  appointmentId?: string | null;
  items: ExtractedBillableItem[];
  billerUserId?: string | null;
  branchId?: string | null;
  billingEntityId?: string | null;
  invoiceType?: "opd" | "ipd" | "pharmacy" | "lab" | "combined";
  notes?: string | null;
}

/**
 * The `profiles` row that bills and payments of this staff member point to. It is made from the
 * signed-in account the first time, so that every bill is credited to the person who made it.
 */
async function ensureBillerProfile(
  organizationId: string,
  userId: string,
  branchId: string
): Promise<string | null> {
  const [account] = await db
    .select({ name: user.name, email: user.email, role: member.role })
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(and(eq(member.organizationId, organizationId), eq(member.userId, userId)))
    .limit(1);
  if (!account) return null;
  const role: NewProfile["role"] =
    account.role === "doctor"
      ? "doctor"
      : account.role === "owner" || account.role === "admin"
        ? "hospital_admin"
        : "receptionist";
  // The id is shared with the account. Someone who works in two clinics already has a row.
  await db
    .insert(profiles)
    .values({ id: userId, organizationId, branchId, email: account.email, fullName: account.name, role })
    .onConflictDoNothing();
  return userId;
}

/**
 * Ensures non-null foreign keys branch_id and biller_id are resolved for invoices.
 */
export async function ensureBillingPrerequisites(
  organizationId: string,
  billerUserId?: string | null,
  preferredBranchId?: string | null
): Promise<{ branchId: string; billerId: string }> {
  const cacheKey = `clinic:${organizationId}:billing_prereq:${billerUserId || "anon"}:${preferredBranchId || "default"}`;
  return getOrSetCache(cacheKey, 5 * 60_000, async () => {
    // Resolve preferred branch and preferred biller profile in parallel (1 RTT instead of 2-4)
    const [prefBranchRows, prefProfileRows] = await Promise.all([
      preferredBranchId
        ? db
            .select({ id: branches.id })
            .from(branches)
            .where(and(eq(branches.organizationId, organizationId), eq(branches.id, preferredBranchId)))
            .limit(1)
        : Promise.resolve([]),
      billerUserId
        ? db
            .select({ id: profiles.id })
            .from(profiles)
            .where(and(eq(profiles.organizationId, organizationId), eq(profiles.id, billerUserId)))
            .limit(1)
        : Promise.resolve([]),
    ]);

    let branchId: string | undefined = prefBranchRows[0]?.id;
    let billerProfile: { id: string } | undefined = prefProfileRows[0];

    // Fallback queries in parallel only when needed
    const [fallbackBranchRows, fallbackProfileRows] = await Promise.all([
      !branchId
        ? db
            .select({ id: branches.id })
            .from(branches)
            .where(eq(branches.organizationId, organizationId))
            .limit(1)
        : Promise.resolve([]),
      !billerProfile
        ? db
            .select({ id: profiles.id })
            .from(profiles)
            .where(eq(profiles.organizationId, organizationId))
            .limit(1)
        : Promise.resolve([]),
    ]);

    if (!branchId) {
      let branch = fallbackBranchRows[0];
      if (!branch) {
        const [newBranch] = await db
          .insert(branches)
          .values({
            organizationId,
            name: "Main Clinic Branch",
            branchCode: "MAIN",
            addressLine1: "Clinic Facility Address",
            city: "Metro City",
            pincode: "110001",
            phone: "+919876543210",
          })
          .returning({ id: branches.id });
        branch = newBranch;
      }
      branchId = branch.id;
    }

    if (!billerProfile && billerUserId) {
      const id = await ensureBillerProfile(organizationId, billerUserId, branchId);
      if (id) billerProfile = { id };
    }

    if (!billerProfile) {
      billerProfile = fallbackProfileRows[0];
    }

    if (!billerProfile) {
      const newProfileId =
        billerUserId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(billerUserId)
          ? billerUserId
          : crypto.randomUUID();

      const [newProfile] = await db
        .insert(profiles)
        .values({
          id: newProfileId,
          organizationId,
          branchId,
          email: `billing-${organizationId.slice(0, 8)}@apexclinic.local`,
          fullName: "Clinic Billing Desk",
          role: "receptionist",
        })
        .returning({ id: profiles.id });
      billerProfile = newProfile;
    }

    return {
      branchId,
      billerId: billerProfile.id,
    };
  });
}

export class BillingDomainService {
  /**
   * Retrieves an invoice by ID with strict tenant isolation.
   */
  static async getInvoiceById(
    organizationId: string,
    invoiceId: string
  ): Promise<InvoiceEntity | null> {
    const [row] = await db
      .select()
      .from(invoices)
      .where(
        and(
          eq(invoices.organizationId, organizationId),
          eq(invoices.id, invoiceId)
        )
      )
      .limit(1);

    return row || null;
  }

  /**
   * Lists invoices for a clinic with optional filters.
   */
  static async listInvoices(
    organizationId: string,
    options: {
      patientId?: string;
      branchId?: string;
      billingEntityId?: string;
      allowedBranchIds?: string[];
      status?: "DRAFT" | "ISSUED" | "PAID" | "VOID";
      limit?: number;
    } = {}
  ): Promise<
    Array<
      InvoiceEntity & {
        patientName: string | null;
        patientPhone: string | null;
        patientUhid: string | null;
        billingEntityName: string | null;
        billingEntityCode: string | null;
      }
    >
  > {
    if (options.allowedBranchIds && options.allowedBranchIds.length === 0) {
      return [];
    }

    const conditions = [eq(invoices.organizationId, organizationId)];

    if (options.patientId) {
      conditions.push(eq(invoices.patientId, options.patientId));
    }
    if (options.billingEntityId) {
      conditions.push(eq(invoices.billingEntityId, options.billingEntityId));
    }
    if (options.allowedBranchIds) {
      conditions.push(inArray(invoices.branchId, options.allowedBranchIds));
    }
    if (options.branchId) {
      if (options.allowedBranchIds && !options.allowedBranchIds.includes(options.branchId)) {
        return [];
      }
      conditions.push(eq(invoices.branchId, options.branchId));
    }
    if (options.status) {
      conditions.push(eq(invoices.status, options.status));
    }

    const limit = Math.max(1, Math.min(200, options.limit || 50));

    const rows = await db
      .select({
        invoice: invoices,
        patientName: patients.fullName,
        patientPhone: patients.phoneE164,
        patientRawPhone: patients.phone,
        patientUhid: patients.uhid,
      })
      .from(invoices)
      .leftJoin(
        patients,
        and(eq(invoices.patientId, patients.id), eq(patients.organizationId, organizationId))
      )
      .where(and(...conditions))
      .orderBy(desc(invoices.createdAt))
      .limit(limit);

    return rows.map((r) => ({
      ...r.invoice,
      patientName: r.patientName ?? null,
      patientPhone: r.patientPhone ?? r.patientRawPhone ?? null,
      patientUhid: r.patientUhid ?? null,
      billingEntityName: r.invoice.billingEntitySnapshotJson?.name ?? null,
      billingEntityCode: r.invoice.billingEntitySnapshotJson?.code ?? null,
    }));
  }

  /**
   * Deterministically grounds extracted billable items against official clinic service_tariffs.
   */
  static async groundBillableItems(
    organizationId: string,
    items: ExtractedBillableItem[]
  ): Promise<GroundedInvoiceItem[]> {
    const groundedItems: GroundedInvoiceItem[] = [];

    for (const item of items) {
      const matches = await fuzzyMatchTariffs(organizationId, item.spokenServiceName, 1);
      const topMatch = matches.length > 0 ? matches[0] : null;
      const matchScore = topMatch ? topMatch.score : 0;

      let unitPrice = 0;
      let taxRate = 0;
      let priceSource: "OFFICIAL_TARIFF" | "DOCTOR_OVERRIDE" = "OFFICIAL_TARIFF";
      let needsReview = false;

      if (item.customAmountIfStated !== null && item.customAmountIfStated !== undefined) {
        // Doctor explicitly spoke an amount override
        unitPrice = Number(item.customAmountIfStated);
        priceSource = "DOCTOR_OVERRIDE";
        needsReview = true;
        taxRate = topMatch ? parseFloat(topMatch.taxRate || "0.00") : 0;
      } else if (topMatch) {
        // Grounded official price
        unitPrice = parseFloat(topMatch.price);
        taxRate = parseFloat(topMatch.taxRate || "0.00");
        priceSource = "OFFICIAL_TARIFF";
        needsReview = topMatch.needsReview || item.confidence < 0.75;
      } else {
        // Unmatched item
        unitPrice = 0;
        priceSource = "OFFICIAL_TARIFF";
        needsReview = true;
      }

      const qty = Math.max(1, item.quantity || 1);
      const lineAmount = Math.round(qty * unitPrice * 100) / 100;
      const lineTax = Math.round(lineAmount * (taxRate / 100) * 100) / 100;
      const lineTotal = lineAmount + lineTax;

      groundedItems.push({
        id: topMatch?.id || crypto.randomUUID(),
        name: topMatch ? topMatch.name : item.spokenServiceName,
        quantity: qty,
        unitPrice,
        amount: lineAmount,
        taxRate,
        taxAmount: lineTax,
        total: lineTotal,
        tariffId: topMatch?.id || null,
        priceSource,
        confidence: item.confidence,
        matchScore,
        needsReview,
      });
    }

    return groundedItems;
  }

  /**
   * Computes deterministic subtotal, taxTotal, discountTotal, and grandTotal from grounded items.
   */
  static computeInvoiceTotals(items: GroundedInvoiceItem[], discountTotal = "0.00") {
    let subtotalNum = 0;
    let taxTotalNum = 0;
    for (const it of items) {
      subtotalNum += Number(it.amount) || 0;
      taxTotalNum += Number(it.taxAmount) || 0;
    }
    const discountNum = Math.max(0, parseFloat(discountTotal || "0.00") || 0);
    const grandTotalNum = Math.max(0, Math.round((subtotalNum + taxTotalNum - discountNum) * 100) / 100);
    return {
      subtotal: subtotalNum.toFixed(2),
      taxTotal: taxTotalNum.toFixed(2),
      discountTotal: discountNum.toFixed(2),
      grandTotal: grandTotalNum.toFixed(2),
    };
  }

  /**
   * Inserts a DRAFT invoice from pre-grounded items (shared by dictation and unbound draft binding).
   */
  static async createDraftInvoiceFromGroundedItems(input: {
    organizationId: string;
    patientId: string;
    appointmentId?: string | null;
    groundedItems: GroundedInvoiceItem[];
    billerUserId?: string | null;
    branchId?: string | null;
    billingEntityId?: string | null;
    skipEntityCheck?: boolean;
    invoiceType?: "opd" | "ipd" | "pharmacy" | "lab" | "combined";
    invoiceDate?: string | null;
    discountTotal?: string;
    notes?: string | null;
  }): Promise<InvoiceEntity> {
    const {
      organizationId,
      patientId,
      appointmentId,
      groundedItems,
      billerUserId,
      branchId: preferredBranchId,
      billingEntityId: requestedEntityId,
      skipEntityCheck,
      discountTotal,
      notes,
    } = input;

    const { branchId, billerId } = await ensureBillingPrerequisites(
      organizationId,
      billerUserId,
      preferredBranchId
    );

    const totals = this.computeInvoiceTotals(groundedItems, discountTotal ?? "0.00");

    // Resolve billing entity (use default entity for org if none specified)
    let resolvedEntityId: string | null = requestedEntityId || null;
    if (resolvedEntityId && !skipEntityCheck) {
      const ownedEntity = await BillingEntityService.getEntityById(
        organizationId,
        resolvedEntityId
      );
      if (!ownedEntity) {
        throw new BillingEntityError(
          "Selected billing entity not found in this clinic.",
          404,
          "NOT_FOUND"
        );
      }
      if (!ownedEntity.isActive) {
        throw new BillingEntityError(
          "Selected billing entity is inactive. Activate it in Settings before issuing invoices.",
          400,
          "ENTITY_INACTIVE"
        );
      }
    } else if (!resolvedEntityId) {
      const defaultEntity = await BillingEntityService.getDefaultEntity(organizationId);
      resolvedEntityId = defaultEntity?.id ?? null;
    }

    const created = await db.transaction(async (tx) => {
      const { invoiceNumber, entity } = await BillingEntityService.reserveNextInvoiceNumber(
        tx,
        organizationId,
        resolvedEntityId
      );
      const snapshot = entity ? buildBillingEntitySnapshot(entity) : null;

      const invoiceCreatedAt =
        input.invoiceDate && /^\d{4}-\d{2}-\d{2}$/.test(input.invoiceDate)
          ? new Date(`${input.invoiceDate}T12:00:00+05:30`)
          : undefined;

      const [row] = await tx
        .insert(invoices)
        .values({
          organizationId,
          invoiceNumber,
          branchId,
          billingEntityId: entity?.id ?? null,
          billingEntitySnapshotJson: snapshot,
          patientId,
          appointmentId: appointmentId || null,
          billerId,
          status: "DRAFT",
          invoiceType: input.invoiceType || "opd",
          items: groundedItems as any,
          subtotal: totals.subtotal,
          taxTotal: totals.taxTotal,
          discountTotal: totals.discountTotal,
          grandTotal: totals.grandTotal,
          amountPaid: "0.00",
          balanceDue: totals.grandTotal,
          paymentStatus: "pending",
          notes: notes || null,
          ...(invoiceCreatedAt && !Number.isNaN(invoiceCreatedAt.getTime())
            ? { createdAt: invoiceCreatedAt }
            : {}),
        })
        .returning();

      return row;
    });

    return created;
  }

  /**
   * Creates a draft invoice from extracted billable items with deterministic tariff grounding.
   * Official price ALWAYS comes from service_tariffs in DB (Pricing Law - Law 4.2).
   * Custom price is accepted only when doctor explicitly dictated it (priceSource = DOCTOR_OVERRIDE).
   * Calculates subtotal, taxTotal, and grandTotal deterministically.
   * Saves invoice with status: "DRAFT".
   */
  static async createDraftInvoiceFromItems(
    input: CreateDraftInvoiceInput
  ): Promise<InvoiceEntity> {
    const groundedItems = await this.groundBillableItems(input.organizationId, input.items);
    return this.createDraftInvoiceFromGroundedItems({
      organizationId: input.organizationId,
      patientId: input.patientId,
      appointmentId: input.appointmentId,
      groundedItems,
      billerUserId: input.billerUserId,
      branchId: input.branchId,
      billingEntityId: input.billingEntityId,
      invoiceType: input.invoiceType,
      notes: input.notes,
    });
  }

  /**
   * Updates a draft invoice. Rejects modifications on finalized/issued invoices.
   */
  static async updateDraftInvoice(
    organizationId: string,
    invoiceId: string,
    updates: {
      items?: GroundedInvoiceItem[];
      notes?: string | null;
      discountTotal?: string;
    }
  ): Promise<InvoiceEntity> {
    const existing = await this.getInvoiceById(organizationId, invoiceId);
    if (!existing) {
      throw new InvoiceNotFoundError();
    }

    if (existing.status !== "DRAFT") {
      throw new CannotModifyIssuedInvoiceError();
    }

    const updateValues: Partial<NewInvoiceEntity> = {
      updatedAt: new Date(),
    };

    if (updates.notes !== undefined) updateValues.notes = updates.notes;

    if (updates.items) {
      let subtotal = 0;
      let taxTotal = 0;
      for (const it of updates.items) {
        subtotal += it.amount;
        taxTotal += it.taxAmount;
      }
      const discount = updates.discountTotal ? parseFloat(updates.discountTotal) : parseFloat(existing.discountTotal || "0.00");
      const grandTotal = Math.max(0, subtotal + taxTotal - discount);

      updateValues.items = updates.items as any;
      updateValues.subtotal = subtotal.toFixed(2);
      updateValues.taxTotal = taxTotal.toFixed(2);
      updateValues.discountTotal = discount.toFixed(2);
      updateValues.grandTotal = grandTotal.toFixed(2);
      updateValues.balanceDue = grandTotal.toFixed(2);
    }

    const [updated] = await db
      .update(invoices)
      .set(updateValues)
      .where(
        and(
          eq(invoices.organizationId, organizationId),
          eq(invoices.id, invoiceId)
        )
      )
      .returning();

    return updated;
  }

  /**
   * Transitions DRAFT invoice to ISSUED status and enqueues invoice.issued outbox event.
   */
  static async issueInvoice(options: {
    organizationId: string;
    invoiceId: string;
    issuedByUserId?: string;
    preloadedInvoice?: InvoiceEntity;
  }): Promise<InvoiceEntity> {
    const { organizationId, invoiceId } = options;

    const existing = options.preloadedInvoice ?? (await this.getInvoiceById(organizationId, invoiceId));
    if (!existing) {
      throw new InvoiceNotFoundError();
    }

    if (existing.status === "ISSUED" || existing.status === "PAID") {
      return existing;
    }

    if (existing.status === "VOID") {
      throw new CannotModifyIssuedInvoiceError("Cannot issue a VOID invoice.");
    }

    return await db.transaction(async (tx) => {
      const [issued] = await tx
        .update(invoices)
        .set({
          status: "ISSUED",
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(invoices.organizationId, organizationId),
            eq(invoices.id, invoiceId),
            eq(invoices.status, "DRAFT")
          )
        )
        .returning();

      if (!issued) {
        const [current] = await tx
          .select({ status: invoices.status })
          .from(invoices)
          .where(and(eq(invoices.organizationId, organizationId), eq(invoices.id, invoiceId)))
          .limit(1);

        if (current?.status === "ISSUED" || current?.status === "PAID") {
          return current as any;
        }
        if (current?.status === "VOID") {
          throw new CannotModifyIssuedInvoiceError("Cannot issue a VOID invoice.");
        }
        throw new InvoiceNotFoundError();
      }

      const bill = { organizationId, patientId: issued.patientId, invoiceId: issued.id };
      await TestOrderService.markBilled(tx, bill, collectTestOrderIds(issued.items));
      await TherapyOrderService.markBilled(tx, bill, collectBilledPlans(issued.items));
      await MedicineBillingService.assertBillable(organizationId, issued.patientId, issued.items, {
        tx,
        invoiceId: issued.id,
      });

      const [[patientRow], [branchRow]] = await Promise.all([
        tx
          .select({ fullName: patients.fullName, phoneE164: patients.phoneE164 })
          .from(patients)
          .where(and(eq(patients.organizationId, organizationId), eq(patients.id, issued.patientId)))
          .limit(1),
        tx
          .select({
            name: branches.name,
            branchCode: branches.branchCode,
            phone: branches.phone,
            addressLine1: branches.addressLine1,
            addressLine2: branches.addressLine2,
            city: branches.city,
            pincode: branches.pincode,
          })
          .from(branches)
          .where(and(eq(branches.organizationId, organizationId), eq(branches.id, issued.branchId)))
          .limit(1),
      ]);

      const appBaseUrl = env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
      const receiptUrl = buildPublicInvoiceUrl(appBaseUrl, organizationId, issued.id);

      // Enqueue invoice.issued outbox event
      await enqueueWebhookEvent(tx, {
        organizationId,
        eventType: "invoice.issued",
        payload: {
          invoiceId: issued.id,
          invoiceNumber: issued.invoiceNumber,
          patientId: issued.patientId,
          patientName: patientRow?.fullName ?? null,
          recipientPhone: patientRow?.phoneE164 ?? null,
          branchId: issued.branchId,
          branchName: branchRow?.name ?? null,
          branchCode: branchRow?.branchCode ?? null,
          branchPhone: branchRow?.phone ?? null,
          addressLine1: branchRow?.addressLine1 ?? null,
          addressLine2: branchRow?.addressLine2 ?? null,
          city: branchRow?.city ?? null,
          pincode: branchRow?.pincode ?? null,
          appointmentId: issued.appointmentId,
          grandTotal: issued.grandTotal,
          balanceDue: issued.balanceDue,
          amountPaid: issued.amountPaid,
          receiptUrl,
          itemsCount: (issued.items as any[])?.length || 0,
        },
      });

      return issued;
    });
  }

  /**
   * Lists recorded payments for a clinic or specific invoice.
   */
  static async listPayments(
    organizationId: string,
    invoiceId?: string
  ): Promise<PaymentEntity[]> {
    const conds = [eq(payments.organizationId, organizationId)];
    if (invoiceId) {
      conds.push(eq(payments.invoiceId, invoiceId));
    }
    return await db
      .select()
      .from(payments)
      .where(and(...conds))
      .orderBy(desc(payments.paymentTimestamp));
  }

  /**
   * Records a payment against an issued invoice inside a single atomic transaction
   * and emits payment.received into webhook_outbox for Hermes WhatsApp delivery.
   */
  static async recordPayment(options: {
    organizationId: string;
    invoiceId: string;
    amount: number;
    paymentMode: "cash" | "upi" | "card" | "netbanking" | "insurance";
    transactionReference?: string | null;
    isAdvance?: boolean;
    paymentDate?: string | null;
    collectedByUserId?: string | null;
    preloadedInvoice?: InvoiceEntity;
  }): Promise<{ payment: PaymentEntity; invoice: InvoiceEntity }> {
    const { organizationId, invoiceId, amount, paymentMode } = options;

    if (!Number.isFinite(amount) || amount <= 0) {
      throw new InvalidPaymentError("Payment amount must be greater than zero.", 400, "INVALID_PAYMENT_AMOUNT");
    }

    const existing = options.preloadedInvoice ?? (await this.getInvoiceById(organizationId, invoiceId));
    if (!existing) {
      throw new InvoiceNotFoundError();
    }
    if (existing.status === "VOID") {
      throw new CannotModifyIssuedInvoiceError("Cannot record payment on a VOID invoice.");
    }
    if (existing.status === "DRAFT") {
      throw new InvalidPaymentError("Issue the draft invoice before collecting payment.", 409, "INVOICE_NOT_ISSUED");
    }

    const { billerId } = await ensureBillingPrerequisites(
      organizationId,
      options.collectedByUserId,
      existing.branchId
    );

    return await db.transaction(async (tx) => {
      // Lock invoice row for update to prevent concurrent overpayment races
      const locked = await tx.execute<InvoiceEntity>(sql`
        SELECT
          id,
          invoice_number as "invoiceNumber",
          organization_id as "organizationId",
          branch_id as "branchId",
          patient_id as "patientId",
          appointment_id as "appointmentId",
          biller_id as "billerId",
          status,
          invoice_type as "invoiceType",
          related_entity_id as "relatedEntityId",
          items,
          subtotal,
          tax_total as "taxTotal",
          discount_total as "discountTotal",
          grand_total as "grandTotal",
          amount_paid as "amountPaid",
          balance_due as "balanceDue",
          payment_status as "paymentStatus",
          payment_mode as "paymentMode",
          transaction_reference as "transactionReference",
          insurance_provider as "insuranceProvider",
          insurance_claim_number as "insuranceClaimNumber",
          notes,
          created_at as "createdAt",
          updated_at as "updatedAt"
        FROM invoices
        WHERE organization_id = ${organizationId}::uuid AND id = ${invoiceId}::uuid
        FOR UPDATE
      `);

      const currentInv = (locked as unknown as InvoiceEntity[])?.[0];
      if (!currentInv) {
        throw new InvoiceNotFoundError();
      }
      if (currentInv.status === "VOID") {
        throw new CannotModifyIssuedInvoiceError("Cannot record payment on a VOID invoice.");
      }

      const currentPaid = parseFloat(currentInv.amountPaid || "0.00");
      const currentBalance = parseFloat(currentInv.balanceDue || currentInv.grandTotal || "0.00");

      if (currentBalance <= 0.005) {
        throw new InvalidPaymentError("Invoice is already fully paid.", 409, "INVOICE_ALREADY_PAID");
      }
      if (amount > currentBalance + 0.01) {
        throw new InvalidPaymentError(
          `Payment amount (${amount.toFixed(2)}) exceeds remaining balance due (${currentBalance.toFixed(2)}).`,
          400,
          "PAYMENT_EXCEEDS_BALANCE"
        );
      }

      const roundedAmount = Math.round(amount * 100) / 100;
      const newAmountPaid = Math.round((currentPaid + roundedAmount) * 100) / 100;
      const newBalanceDue = Math.max(0, Math.round((currentBalance - roundedAmount) * 100) / 100);
      const isFullyPaid = newBalanceDue <= 0.005;

      const [countRes] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(payments)
        .where(eq(payments.organizationId, organizationId));
      const seqNum = (countRes?.count || 0) + 1;
      const randSuffix = Math.floor(Math.random() * 9000 + 1000);
      const receiptNumber = formatSequenceNumber("RCT", seqNum * 10000 + randSuffix);

      const parsedPaymentTimestamp =
        options.paymentDate && /^\d{4}-\d{2}-\d{2}$/.test(options.paymentDate)
          ? new Date(`${options.paymentDate}T12:00:00+05:30`)
          : new Date();

      const [createdPayment] = await tx
        .insert(payments)
        .values({
          receiptNumber,
          organizationId,
          branchId: currentInv.branchId,
          invoiceId: currentInv.id,
          patientId: currentInv.patientId,
          collectedBy: billerId,
          amount: roundedAmount.toFixed(2),
          paymentMode,
          transactionReference: options.transactionReference?.trim() || null,
          isAdvance: options.isAdvance ? "true" : "false",
          paymentTimestamp: parsedPaymentTimestamp,
        })
        .returning();

      const [updatedInvoice] = await tx
        .update(invoices)
        .set({
          amountPaid: newAmountPaid.toFixed(2),
          balanceDue: newBalanceDue.toFixed(2),
          paymentStatus: isFullyPaid ? "paid" : "partially_paid",
          status: isFullyPaid ? "PAID" : "ISSUED",
          paymentMode,
          transactionReference:
            options.transactionReference?.trim() || currentInv.transactionReference || null,
          updatedAt: new Date(),
        })
        .where(and(eq(invoices.organizationId, organizationId), eq(invoices.id, currentInv.id)))
        .returning();

      const [[patientRow], [branchRow]] = await Promise.all([
        tx
          .select({ fullName: patients.fullName, phoneE164: patients.phoneE164 })
          .from(patients)
          .where(and(eq(patients.organizationId, organizationId), eq(patients.id, currentInv.patientId)))
          .limit(1),
        tx
          .select({
            name: branches.name,
            branchCode: branches.branchCode,
            phone: branches.phone,
          })
          .from(branches)
          .where(and(eq(branches.organizationId, organizationId), eq(branches.id, currentInv.branchId)))
          .limit(1),
      ]);

      const appBaseUrl = env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
      const receiptUrl = buildPublicInvoiceUrl(appBaseUrl, organizationId, updatedInvoice.id);

      await enqueueWebhookEvent(tx, {
        organizationId,
        eventType: "payment.received",
        payload: {
          paymentId: createdPayment.id,
          receiptNumber: createdPayment.receiptNumber,
          invoiceId: updatedInvoice.id,
          invoiceNumber: updatedInvoice.invoiceNumber,
          patientId: updatedInvoice.patientId,
          patientName: patientRow?.fullName ?? null,
          recipientPhone: patientRow?.phoneE164 ?? null,
          branchId: updatedInvoice.branchId,
          branchName: branchRow?.name ?? null,
          branchCode: branchRow?.branchCode ?? null,
          branchPhone: branchRow?.phone ?? null,
          amount: createdPayment.amount,
          grandTotal: updatedInvoice.grandTotal,
          amountPaid: updatedInvoice.amountPaid,
          balanceDue: updatedInvoice.balanceDue,
          paymentMode: createdPayment.paymentMode,
          transactionReference: createdPayment.transactionReference,
          receiptUrl,
        },
      });

      return {
        payment: createdPayment,
        invoice: updatedInvoice,
      };
    });
  }

  /**
   * Voids an invoice and enqueues invoice.voided outbox event.
   */
  static async voidInvoice(options: {
    organizationId: string;
    invoiceId: string;
    reason?: string;
  }): Promise<InvoiceEntity> {
    const { organizationId, invoiceId, reason } = options;

    const existing = await this.getInvoiceById(organizationId, invoiceId);
    if (!existing) {
      throw new InvoiceNotFoundError();
    }

    if (existing.status === "VOID") {
      return existing;
    }

    return await db.transaction(async (tx) => {
      const [voided] = await tx
        .update(invoices)
        .set({
          status: "VOID",
          notes: reason ? `${existing.notes ? existing.notes + " | " : ""}VOID REASON: ${reason}` : existing.notes,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(invoices.organizationId, organizationId),
            eq(invoices.id, invoiceId),
            sql`status != 'VOID'`
          )
        )
        .returning();

      if (!voided) {
        return existing;
      }

      if (collectTestOrderIds(voided.items).length > 0) {
        await TestOrderService.releaseFromBill(tx, organizationId, voided.id);
      }
      if (collectBilledPlans(voided.items).size > 0) {
        await TherapyOrderService.releaseFromBill(tx, organizationId, voided.id);
      }

      const [patientRow] = await tx
        .select({ fullName: patients.fullName, phoneE164: patients.phoneE164 })
        .from(patients)
        .where(and(eq(patients.organizationId, organizationId), eq(patients.id, voided.patientId)))
        .limit(1);

      await enqueueWebhookEvent(tx, {
        organizationId,
        eventType: "invoice.voided",
        payload: {
          invoiceId: voided.id,
          invoiceNumber: voided.invoiceNumber,
          patientId: voided.patientId,
          patientName: patientRow?.fullName ?? null,
          recipientPhone: patientRow?.phoneE164 ?? null,
          branchId: voided.branchId,
          reason,
        },
      });

      return voided;
    });
  }
}
