import "server-only";
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { billingEntities, branches, organizations, patients, profiles, webhookOutbox } from "@/db/schema";
import { buildBillNotes, readDraftBill } from "@/lib/billing/draft-bill";
import { replaceDraftBillSchema } from "@/lib/validations/billing";
import {
  BillReferenceError,
  CounterBillService,
  DraftBillChangedError,
} from "@/services/domain/counter-bill-service";
import {
  CannotModifyIssuedInvoiceError,
  InvoiceNotFoundError,
} from "@/services/domain/billing-service";

describe("Reading a saved draft back into the New Bill form", () => {
  const base = {
    id: "d1",
    invoiceNumber: "RV-2026-0001",
    updatedAt: "2026-05-01T10:00:00.000Z",
    createdAt: "2026-05-01T06:30:00.000Z",
  };

  test("restores the tax mode, place of supply, payment choice and lines", () => {
    const bill = readDraftBill({
      ...base,
      notes: buildBillNotes({
        placeOfSupply: "27 - Maharashtra",
        gstMode: "include",
        itemDiscountTotal: 50,
        notes: "Payment Option: PARTIAL · Mode: CARD",
      }),
      items: [
        { id: "a", description: "Dry Eye Therapy", category: "procedure", quantity: 2, unitPrice: 1500, gstRate: 18, discount: 50 },
      ],
    });
    assert.equal(bill.gstMode, "include");
    assert.equal(bill.placeOfSupply, "27 - Maharashtra");
    assert.equal(bill.paymentOption, "partial");
    assert.equal(bill.paymentMode, "card");
    assert.equal(bill.invoiceDate, "2026-05-01");
    assert.deepEqual(
      [bill.items[0].category, bill.items[0].quantity, bill.items[0].unitPrice, bill.items[0].gstRate, bill.items[0].discount],
      ["procedure", 2, 1500, 18, 50]
    );
  });

  test("reads drafts written by EVA or edited in the patient record", () => {
    const bill = readDraftBill({
      ...base,
      notes: null,
      items: [
        { name: "Refraction", quantity: 1, unitPrice: 300, taxRate: 0, amount: 300 },
        { description: "Lens", quantity: 2, unitPrice: 100, discountPercent: 10, taxRatePercent: 12 },
      ],
    });
    assert.equal(bill.gstMode, undefined);
    assert.equal(bill.items[0].description, "Refraction");
    assert.equal(bill.items[1].discount, 20);
    assert.equal(bill.items[1].gstRate, 12);
  });
});

describe("Saving, changing and issuing a draft bill", () => {
  const org = crypto.randomUUID();
  const otherOrg = crypto.randomUUID();
  const userId = crypto.randomUUID();
  const patientId = crypto.randomUUID();
  const otherPatientId = crypto.randomUUID();
  let branchId = "";
  let plainEntityId = "";
  let gstEntityId = "";

  const bill = (over: Record<string, unknown> = {}) =>
    replaceDraftBillSchema.parse({
      patientId,
      billingEntityId: gstEntityId,
      gstMode: "exclude",
      placeOfSupply: "09 - Uttar Pradesh",
      items: [{ description: "Dry Eye Therapy", category: "procedure", quantity: 1, unitPrice: 1000, gstRate: 18 }],
      ...over,
    });

  before(async () => {
    await db.insert(organizations).values([
      { id: org, name: "Draft Bill Clinic" },
      { id: otherOrg, name: "Other Clinic" },
    ]);
    const [branch] = await db
      .insert(branches)
      .values({ organizationId: org, name: "Main", branchCode: "M", addressLine1: "1 Road", city: "Lucknow", pincode: "226001", phone: "0000000000" })
      .returning();
    branchId = branch.id;
    await db.insert(profiles).values({ id: userId, organizationId: org, email: `${userId}@test.local`, fullName: "Biller", role: "receptionist" });
    await db.insert(patients).values([
      { id: patientId, organizationId: org, uhid: "D-1", fullName: "Draft Patient", gender: "female", phone: "9000000011" },
      { id: otherPatientId, organizationId: otherOrg, uhid: "D-2", fullName: "Other Patient", gender: "male", phone: "9000000012" },
    ]);
    const entities = await db
      .insert(billingEntities)
      .values([
        { organizationId: org, name: "Plain", code: "PL", invoicePrefix: "PL", isGstEnabled: false, defaultGstMode: "exempt", isDefault: true },
        { organizationId: org, name: "Taxed", code: "TX", invoicePrefix: "TX", isGstEnabled: true, defaultGstMode: "exclude" },
      ])
      .returning();
    plainEntityId = entities.find((e) => e.code === "PL")!.id;
    gstEntityId = entities.find((e) => e.code === "TX")!.id;
  });

  after(async () => {
    await db.delete(organizations).where(eq(organizations.id, org));
    await db.delete(organizations).where(eq(organizations.id, otherOrg));
  });

  const messages = () => db.select().from(webhookOutbox).where(eq(webhookOutbox.organizationId, org));

  test("a draft is updated in place, keeps its number and sends the patient nothing", async () => {
    const draft = await CounterBillService.createDraft(org, userId, { ...bill(), branchId });
    assert.equal(draft.status, "DRAFT");
    assert.equal(draft.grandTotal, "1180.00");

    const updated = await CounterBillService.replaceDraft(org, draft.id, {
      ...bill({ items: [{ description: "Refraction", quantity: 2, unitPrice: 300, discount: 100 }] }),
      expectedUpdatedAt: draft.updatedAt.toISOString(),
    });
    assert.equal(updated.id, draft.id);
    assert.equal(updated.invoiceNumber, draft.invoiceNumber);
    assert.equal(updated.branchId, branchId);
    assert.equal(updated.grandTotal, "500.00");
    assert.equal(updated.balanceDue, "500.00");
    assert.equal((await messages()).length, 0);

    // The copy on screen is now out of date
    await assert.rejects(
      CounterBillService.replaceDraft(org, draft.id, { ...bill(), expectedUpdatedAt: draft.updatedAt.toISOString() }),
      DraftBillChangedError
    );

    const paid = await CounterBillService.settle(org, { id: userId, email: "biller@test.local", role: "receptionist" }, updated, {
      issue: true,
      payment: { amount: 200, paymentMode: "upi" },
    });
    assert.equal(paid.status, "ISSUED");
    assert.equal(paid.balanceDue, "300.00");
    assert.equal(paid.invoiceNumber, draft.invoiceNumber);

    await assert.rejects(CounterBillService.replaceDraft(org, draft.id, bill()), CannotModifyIssuedInvoiceError);
  });

  test("another billing entity gives the draft that entity's number and tax rule", async () => {
    const draft = await CounterBillService.createDraft(org, userId, { ...bill(), branchId });
    const moved = await CounterBillService.replaceDraft(org, draft.id, bill({ billingEntityId: plainEntityId }));
    assert.match(moved.invoiceNumber, /^PL-/);
    assert.equal(moved.billingEntitySnapshotJson?.code, "PL");
    assert.equal(moved.taxTotal, "0.00");
    assert.equal(moved.grandTotal, "1000.00");
  });

  test("another clinic's draft and patient are out of reach", async () => {
    const draft = await CounterBillService.createDraft(org, userId, { ...bill(), branchId });
    await assert.rejects(
      CounterBillService.replaceDraft(org, draft.id, bill({ patientId: otherPatientId })),
      BillReferenceError
    );
    await assert.rejects(
      CounterBillService.replaceDraft(otherOrg, draft.id, bill({ patientId: otherPatientId, billingEntityId: null })),
      InvoiceNotFoundError
    );
  });
});
