import "server-only";
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { branches, doctors, invoices, member, organizations, patients, prescriptions, user } from "@/db/schema";
import { buildBillLines } from "@/lib/eva/bill-prefill";
import { readDraftBill } from "@/lib/billing/draft-bill";
import {
  collectMedicineLinks,
  indexMedicineBills,
  medicineBilling,
  medicineCourse,
  medicineQuantity,
} from "@/lib/patients/medicine-billing";
import { groupVisits, visitJourney } from "@/lib/patients/visits";
import { unbilledItems } from "@/lib/patients/care-summary";
import { replaceDraftBillSchema } from "@/lib/validations/billing";
import { BillingDomainService } from "@/services/domain/billing-service";
import { CounterBillService } from "@/services/domain/counter-bill-service";
import {
  MedicineBillingService,
  MedicineNotBillableError,
} from "@/services/domain/medicine-billing-service";
import { NotificationConfigService } from "@/services/domain/notification-config-service";
import { PatientCareService } from "@/services/domain/patient-care-service";

const RX = "11111111-1111-4111-8111-111111111111";
const line = (prescriptionItem: number) => ({ prescriptionId: RX, prescriptionItem });

describe("Medicine rules", () => {
  test("counts tablets, and never guesses drops or unclear doses", () => {
    const of = (brandName: string, dosage: string, frequency: string, durationDays: number | null = 5) =>
      medicineQuantity({ brandName, dosage, frequency, durationDays });
    assert.equal(of("Tab Paracetamol 500", "1-0-1", "Twice daily"), 10);
    assert.equal(of("Cetirizine", "1 tablet", "OD", 10), 10);
    assert.equal(of("Vitamin C", "2 tablets", "BD"), 20);
    assert.equal(of("Tab Paracetamol", "1 tablet", "1-1-1", 3), 9);
    assert.equal(of("Moxifloxacin eye drops", "1 drop", "TDS"), null);
    assert.equal(of("Paracetamol 500", "1-0-1", "Twice daily"), null);
    assert.equal(of("Tab Paracetamol", "1 tablet", "as told"), null);
    assert.equal(of("Tab Paracetamol", "1 tablet", "SOS"), null);
    assert.equal(of("Tab Paracetamol", "1-0-1", "", null), null);
  });

  test("counts the day of approval as day 1, in Indian time", () => {
    const rx = { status: "APPROVED", prescribedAt: "2027-01-02T20:00:00Z" }; // 3 January in India
    const at = (day: string) => medicineCourse(rx, 5, new Date(`${day}T06:00:00+05:30`));
    assert.deepEqual(at("2027-01-03"), { state: "ACTIVE", dayNumber: 1, daysLeft: 5, endsOn: "2027-01-07" });
    assert.deepEqual(at("2027-01-07"), { state: "ACTIVE", dayNumber: 5, daysLeft: 1, endsOn: "2027-01-07" });
    assert.deepEqual(at("2027-01-08"), { state: "COMPLETED", endedOn: "2027-01-07" });
    assert.deepEqual(medicineCourse(rx, 0), { state: "NO_END_DATE" });
    assert.deepEqual(medicineCourse({ ...rx, status: "DRAFT" }, 5), { state: "DRAFT" });
  });

  test("an issued bill wins over a draft, and a cancelled bill does not count", () => {
    const bill = (id: string, status: string, items: unknown, paymentStatus = "pending") => ({
      id, invoiceNumber: id, status, paymentStatus, items,
    });
    const index = indexMedicineBills([
      bill("draft", "DRAFT", [line(0), line(1)]),
      bill("issued", "ISSUED", [line(0)]),
      bill("void", "VOID", [line(2)]),
      bill("paid", "PAID", [line(3)], "paid"),
    ]);
    const status = (item: number, day = "2027-02-01") => medicineBilling(index, line(item), day).status;
    assert.deepEqual([0, 1, 2, 3].map((i) => status(i)), ["BILLED", "DRAFT_BILL", "NOT_BILLED", "PAID"]);
    assert.equal(status(2, "2026-12-01"), "NOT_LINKED");
    assert.equal(status(3, "2026-12-01"), "PAID");
    assert.deepEqual(collectMedicineLinks([null, { prescriptionId: RX }, { prescriptionItem: 1 }]), []);
  });

  test("a prescribed medicine keeps its own name and is priced only on an exact match", () => {
    const catalog = [{ title: "Lubrex Forte Drops", category: "medicine" as const, unitPrice: 300, gstRate: 12 }];
    const build = (description: string, current = [] as never[]) =>
      buildBillLines({
        spoken: [{ description, category: "pharmacy", ...line(0) }],
        catalog, current, untouched: false, addToExisting: true, idPrefix: "x",
      });
    const near = build("Lubrex Drops");
    assert.equal(near.lines[0].description, "Lubrex Drops");
    assert.equal(near.lines[0].unitPrice, 0);
    assert.equal(near.warnings.length, 1);
    const exact = build("Lubrex Forte Drops");
    assert.equal(exact.lines[0].unitPrice, 300);
    assert.deepEqual(collectMedicineLinks(exact.lines), [line(0)]);
    // Filling the same prescription again adds nothing.
    assert.equal(build("Lubrex Forte Drops", exact.lines as never[]).lines.length, 1);
  });

  test("the steps of a visit follow its records", () => {
    const care = {
      medicines: [], tests: [], therapies: [],
      money: { billed: 0, paid: 0, balanceDue: 0, unpaidBills: 0, draftBills: 0 },
    };
    const appointment = { id: "a", appointmentDate: "2027-01-02", timeSlot: "10:00", status: "completed" };
    const rx = { id: "r", appointmentId: "a", status: "APPROVED", createdAt: "2027-01-02T05:00:00Z" };
    const invoice = { id: "i", appointmentId: "a", status: "ISSUED", balanceDue: "40", createdAt: "2027-01-02T06:00:00Z" };
    const records = {
      appointments: [appointment], workups: [], prescriptions: [rx], invoices: [invoice], care,
    } as unknown as Parameters<typeof groupVisits>[0];
    const [visit, ...others] = groupVisits(records);
    assert.equal(others.length, 0);
    assert.deepEqual(
      visitJourney(visit, care, (n) => `Rs ${n}`).map((s) => `${s.id}:${s.state}:${s.detail}`),
      ["seen:done:Consultation done", "prescribed:done:Approved", "billed:done:1 bill", "paid:current:Rs 40 due"]
    );
    assert.equal(visitJourney(visit, { ...care, money: null }, String).length, 2);
  });
});

describe("Billing prescribed medicines", () => {
  const [org, otherOrg, branchId, farBranchId, doctorId, patientId, otherPatientId, desk] = Array.from(
    { length: 8 },
    () => crypto.randomUUID()
  );
  const tag = org.slice(0, 8);

  before(async () => {
    await db.insert(organizations).values([
      { id: org, name: "Medicine test", slug: `med-${tag}` },
      { id: otherOrg, name: "Other clinic", slug: `med-other-${tag}` },
    ]);
    await db.insert(user).values({ id: desk, name: "Desk", email: `desk-${tag}@example.test` });
    await db.insert(member).values({ organizationId: org, userId: desk, role: "receptionist" });
    const branch = (id: string, name: string, branchCode: string) => ({
      id, organizationId: org, name, branchCode, addressLine1: "1", city: "Pune", pincode: "411001", phone: "+919800000000",
    });
    await db.insert(branches).values([branch(branchId, "Near", "N"), branch(farBranchId, "Far", "F")]);
    await db.insert(doctors).values({ id: doctorId, organizationId: org, fullName: "Dr. Rao", specialty: "Eye" });
    await db.insert(patients).values(
      [patientId, otherPatientId].map((id, i) => ({
        id, organizationId: org, branchId, uhid: `T-${tag}-${i}`, fullName: `Patient ${i}`, gender: "other" as const,
        phone: `+91981111111${i}`,
      }))
    );
    // Issuing a bill reads these settings beside its transaction. Cached, one connection is enough.
    await NotificationConfigService.resolveEventRuntimeConfig(org, "invoice.issued");
  });
  after(async () => {
    await db.delete(organizations).where(inArray(organizations.id, [org, otherOrg]));
    await db.delete(user).where(eq(user.id, desk));
  });

  const prescribe = async (status: "DRAFT" | "APPROVED" = "APPROVED") => {
    const approvedAt = new Date("2027-02-01T06:00:00Z");
    const [rx] = await db
      .insert(prescriptions)
      .values({
        organizationId: org, branchId, patientId, doctorId, status, approvedAt: status === "APPROVED" ? approvedAt : null,
        itemsJson: [
          { brandName: "Tab Alpha", dosage: "1-0-1", frequency: "BD", durationDays: 5 },
          { brandName: "Beta eye drops", dosage: "1 drop", frequency: "TDS", durationDays: 7 },
        ],
      })
      .returning();
    return rx.id;
  };
  const bill = (rxId: string, items: number[], forPatient = patientId) => ({
    ...replaceDraftBillSchema.parse({
      patientId: forPatient,
      gstMode: "exclude",
      allowGstOverride: true,
      items: items.map((prescriptionItem) => ({
        description: "Medicine", category: "medicine", unitPrice: 100, gstRate: 12, discount: 10,
        prescriptionId: rxId, prescriptionItem,
      })),
    }),
    branchId,
  });
  const statusOf = async (rxId: string) =>
    (await PatientCareService.getSummary(org, patientId, { canViewBilling: true })).medicines
      .filter((m) => m.prescriptionId === rxId)
      .map((m) => m.bill?.status);

  test("a medicine goes from not billed to draft, billed and free again", async () => {
    const rx = await prescribe();
    assert.deepEqual(await statusOf(rx), ["NOT_BILLED", "NOT_BILLED"]);
    const found = await MedicineBillingService.listBillable(org, rx, [branchId]);
    assert.deepEqual(found?.medicines.map((m) => [m.name, m.quantity]), [["Tab Alpha", 10], ["Beta eye drops", null]]);

    const [first, second] = [
      await CounterBillService.createDraft(org, desk, bill(rx, [0, 1])),
      await CounterBillService.createDraft(org, desk, bill(rx, [0])),
    ];
    assert.deepEqual(await statusOf(rx), ["DRAFT_BILL", "DRAFT_BILL"]);
    // A new bill is not filled with what already waits on a draft.
    assert.deepEqual((await MedicineBillingService.listBillable(org, rx, null))?.medicines, []);

    // The bill form reads a draft back with its link, GST and discount.
    const [item] = readDraftBill({ ...first, updatedAt: first.updatedAt.toISOString(), createdAt: first.createdAt.toISOString() }).items;
    assert.deepEqual([item.prescriptionId, item.prescriptionItem, item.gstRate, item.discount], [rx, 0, 12, 10]);

    await BillingDomainService.issueInvoice({ organizationId: org, invoiceId: first.id });
    assert.deepEqual(await statusOf(rx), ["BILLED", "BILLED"]);
    await assert.rejects(
      BillingDomainService.issueInvoice({ organizationId: org, invoiceId: second.id }),
      MedicineNotBillableError
    );
    await assert.rejects(CounterBillService.createDraft(org, desk, bill(rx, [1])), MedicineNotBillableError);
    assert.deepEqual((await MedicineBillingService.listBillable(org, rx, null))?.medicines, []);

    const care = await PatientCareService.getSummary(org, patientId, { canViewBilling: true });
    assert.equal(care.money?.unpaidBills, 1);
    assert.equal(care.money?.balanceDue, Number(first.grandTotal));
    assert.equal(unbilledItems(care).medicines.length, 0);

    // A cancelled bill gives its medicines back.
    await db.update(invoices).set({ status: "VOID" }).where(eq(invoices.id, first.id));
    assert.deepEqual(await statusOf(rx), ["DRAFT_BILL", "NOT_BILLED"]);
  });

  test("two bills issued at the same moment charge a medicine once", async () => {
    const rx = await prescribe();
    const drafts = [
      await CounterBillService.createDraft(org, desk, bill(rx, [0])),
      await CounterBillService.createDraft(org, desk, bill(rx, [0])),
    ];
    const results = await Promise.allSettled(
      drafts.map((d) => BillingDomainService.issueInvoice({ organizationId: org, invoiceId: d.id }))
    );
    assert.deepEqual(results.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
  });

  test("rejects drafts, repeats, unknown positions and other patients, clinics and branches", async () => {
    const rx = await prescribe();
    const draftRx = await prescribe("DRAFT");
    for (const wrong of [bill(draftRx, [0]), bill(rx, [0, 0]), bill(rx, [9]), bill(rx, [0], otherPatientId)]) {
      await assert.rejects(CounterBillService.createDraft(org, desk, wrong), MedicineNotBillableError);
    }
    assert.equal(await MedicineBillingService.listBillable(otherOrg, rx, null), null);
    assert.equal(await MedicineBillingService.listBillable(org, rx, [farBranchId]), null);
    assert.equal(await MedicineBillingService.listBillable(org, draftRx, null), null);
    assert.deepEqual((await PatientCareService.getSummary(otherOrg, patientId, { canViewBilling: true })).medicines, []);
  });

  test("hides every amount and bill from someone who may not see billing", async () => {
    await prescribe();
    const care = await PatientCareService.getSummary(org, patientId, { canViewBilling: false });
    assert.equal(care.money, null);
    assert.ok(care.medicines.length > 0 && care.medicines.every((m) => m.bill === null));
  });
});
