import "server-only";
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import {
  appointments,
  branches,
  doctors,
  invoices,
  member,
  opdRxDrafts,
  organizations,
  patients,
  prescriptions,
  staffAccessControls,
  staffNotifications,
  testOrders,
  user,
} from "@/db/schema";
import { readDraftBill } from "@/lib/billing/draft-bill";
import { buildBillLines } from "@/lib/eva/bill-prefill";
import {
  applyTestsToCare,
  orderedTests,
  pickTestOrderRecipients,
  planTestOrderChanges,
  type AlertCandidate,
} from "@/lib/opd/test-orders";
import { getDefaultAccessForRole } from "@/lib/staff-access";
import { replaceDraftBillSchema } from "@/lib/validations/billing";
import { createEmptyWorkupData } from "@/lib/validations/opd-workup";
import type { PrescriptionTherapyItem } from "@/db/schema/prescriptions";
import type { RxDraftContent } from "@/lib/validations/rx-draft";
import { BillingDomainService } from "@/services/domain/billing-service";
import { CounterBillService } from "@/services/domain/counter-bill-service";
import { OpdDomainService } from "@/services/domain/opd-service";
import { TestOrderNotBillableError, TestOrderService } from "@/services/domain/test-order-service";

describe("Test order rules", () => {
  test("takes ticked tests with a name, each once", () => {
    const investigations = [
      { checked: true, name: " OCT  Macula " },
      { checked: true, name: "oct macula" },
      { checked: false, name: "CBC" },
      { checked: true, name: "  " },
      null,
    ];
    assert.deepEqual(orderedTests({ investigations }), ["OCT Macula"]);
    assert.deepEqual(orderedTests(null), []);
    assert.deepEqual(orderedTests({ investigations: "x" }), []);
  });

  test("saving the same form again changes nothing", () => {
    const known = [
      { id: "1", testName: "CBC", testKey: "cbc", status: "ORDERED" as const, cancelledAt: null },
      { id: "2", testName: "B-Scan", testKey: "b-scan", status: "CANCELLED" as const, cancelledAt: new Date() },
      { id: "3", testName: "HbA1c", testKey: "hba1c", status: "BILLED" as const, cancelledAt: new Date() },
    ];
    assert.deepEqual(planTestOrderChanges(known, ["cbc"]), { create: [], restore: [], remove: [] });
    const changed = planTestOrderChanges(known, ["B-Scan", "OCT RNFL"]);
    assert.deepEqual(changed.create, ["OCT RNFL"]);
    assert.deepEqual(changed.restore.map((o) => o.id), ["2"]);
    assert.deepEqual(changed.remove.map((o) => o.id), ["1"]);
  });

  test("keeps details that were entered on the prescription", () => {
    const items: PrescriptionTherapyItem[] = [
      { itemType: "test", therapyName: "CBC", frequency: "", instructions: "" },
      { itemType: "test", therapyName: "OCT Macula", frequency: "OU" },
      { itemType: "therapy", therapyName: "CBC" },
    ];
    const result = applyTestsToCare(
      items,
      [{ itemType: "test", therapyName: "oct macula" }],
      ["cbc", "OCT Macula"]
    );
    assert.deepEqual(result.items, [items[1], items[2]]);
    assert.deepEqual(result.kept, ["OCT Macula"]);
  });

  test("alerts reception of the branch, and others only when there is none", () => {
    const person = (over: Partial<AlertCandidate>): AlertCandidate => ({
      userId: "x",
      role: "receptionist",
      loginEnabled: true,
      canSeeNotifications: true,
      allBranches: false,
      branchIds: ["a"],
      ...over,
    });
    const owner = person({ userId: "owner", role: "owner", allBranches: true });
    const staff = [
      person({ userId: "desk" }),
      person({ userId: "other-branch", branchIds: ["b"] }),
      person({ userId: "left", loginEnabled: false }),
      person({ userId: "no-inbox", canSeeNotifications: false }),
      owner,
    ];
    assert.deepEqual(pickTestOrderRecipients(staff, "a"), { userIds: ["desk"], role: "receptionist" });
    assert.deepEqual(pickTestOrderRecipients(staff, "c"), { userIds: ["owner"], role: "owner" });
    assert.deepEqual(pickTestOrderRecipients([], "a"), { userIds: [], role: null });
  });

  test("bills an ordered test at the clinic's price and keeps its link in a draft", () => {
    const id = crypto.randomUUID();
    const unpriced = crypto.randomUUID();
    const { lines, warnings } = buildBillLines({
      spoken: [
        { description: "OCT Macula", category: "diagnostic", testOrderId: id },
        { description: "B-Scan", category: "diagnostic", testOrderId: unpriced },
      ],
      catalog: [{ title: "OCT Macula", category: "lab_test", unitPrice: 1200, gstRate: 0 }],
      current: [
        { id: "c", description: "Consultation", category: "consultation", quantity: 1, unitPrice: 500, gstRate: 0, discount: 0, amount: 500 },
      ],
      untouched: true,
      addToExisting: true,
      idPrefix: "t",
    });
    assert.deepEqual(
      lines.map((l) => [l.description, l.unitPrice, l.testOrderId]),
      [["Consultation", 500, undefined], ["OCT Macula", 1200, id], ["B-Scan", 0, unpriced]]
    );
    assert.equal(warnings.length, 1);
    const draft = readDraftBill({ id: "d", invoiceNumber: "1", updatedAt: "", createdAt: "2027-01-01T00:00:00Z", items: lines });
    assert.equal(draft.items[1].testOrderId, id);
  });
});

const [{ exists: isSetUp }] = await db.execute<{ exists: boolean }>(
  sql`SELECT to_regclass('public.test_orders') IS NOT NULL AS exists`
);

describe("Test orders in the database", { skip: isSetUp ? false : "update 0017 is not applied" }, () => {
  const org = crypto.randomUUID();
  const otherOrg = crypto.randomUUID();
  const doctorUser = crypto.randomUUID();
  const desk = crypto.randomUUID();
  const farDesk = crypto.randomUUID();
  const patientId = crypto.randomUUID();
  const otherPatientId = crypto.randomUUID();
  const actor = { id: doctorUser, name: "Dr. Rao", email: `${doctorUser}@test.local`, role: "doctor" };
  const today = new Date().toISOString().slice(0, 10);
  let branchId = "";
  let farBranchId = "";
  let doctorId = "";
  let token = 0;

  before(async () => {
    await db.insert(organizations).values([
      { id: org, name: "Test orders", slug: `to-${org}` },
      { id: otherOrg, name: "Other", slug: `to-${otherOrg}` },
    ]);
    const branch = (name: string, branchCode: string) => ({
      organizationId: org, name, branchCode, addressLine1: "1", city: "Pune", pincode: "411001", phone: "+919800000000",
    });
    const made = await db.insert(branches).values([branch("Near", "N"), branch("Far", "F")]).returning();
    branchId = made.find((b) => b.branchCode === "N")!.id;
    farBranchId = made.find((b) => b.branchCode === "F")!.id;
    await db.insert(user).values(
      [doctorUser, desk, farDesk].map((id) => ({ id, name: "Staff", email: `${id}@test.local` }))
    );
    const members = await db
      .insert(member)
      .values([
        { organizationId: org, userId: doctorUser, role: "doctor" },
        { organizationId: org, userId: desk, role: "receptionist" },
        { organizationId: org, userId: farDesk, role: "receptionist" },
      ])
      .returning();
    const { controls, allowedPages } = getDefaultAccessForRole("receptionist");
    await db.insert(staffAccessControls).values(
      [[desk, branchId], [farDesk, farBranchId]].map(([userId, branch]) => ({
        organizationId: org,
        memberId: members.find((m) => m.userId === userId)!.id,
        userId,
        allowedPages,
        dataScopeMode: "ASSIGNED_BRANCHES" as const,
        allowedBranchIds: [branch],
        controls,
      }))
    );
    await db.insert(patients).values(
      [patientId, otherPatientId].map((id) => ({
        id, organizationId: org, uhid: `U-${id}`, fullName: "Asha", phone: "+919811111111", gender: "female" as const, age: 40,
      }))
    );
    const [doctor] = await db
      .insert(doctors)
      .values({ organizationId: org, fullName: "Dr. Rao", specialty: "Eye" })
      .returning();
    doctorId = doctor.id;
  });

  after(async () => {
    for (const id of [org, otherOrg]) await db.delete(organizations).where(eq(organizations.id, id));
    for (const id of [doctorUser, desk, farDesk]) await db.delete(user).where(eq(user.id, id));
  });

  const visit = async (appointmentDate = today) => {
    token += 1;
    const [row] = await db
      .insert(appointments)
      .values({
        organizationId: org, branchId, patientId, doctorId, department: "Eye", tokenNumber: token,
        appointmentDate, timeSlot: `1${token % 10}:00`, status: "arrived",
      })
      .returning();
    return row.id;
  };
  const save = async (appointmentId: string, names: string[]) => {
    await OpdDomainService.upsertConsultationWorkup(org, {
      appointmentId,
      patientId,
      doctorId,
      workupReason: "GENERAL_OPD",
      workupData: {
        ...createEmptyWorkupData("GENERAL_OPD"),
        investigations: names.map((name) => ({ checked: true, name })),
      },
    });
    return TestOrderService.syncAppointment(org, appointmentId, actor);
  };
  const ordersOf = async (appointmentId: string) =>
    Object.fromEntries(
      (await db.select().from(testOrders).where(eq(testOrders.appointmentId, appointmentId))).map(
        (o) => [o.testName, o]
      )
    );
  const alertsOf = (appointmentId: string) =>
    db
      .select()
      .from(staffNotifications)
      .where(and(eq(staffNotifications.appointmentId, appointmentId), eq(staffNotifications.organizationId, org)))
      .orderBy(staffNotifications.createdAt);
  const rxTests = async (appointmentId: string) => {
    const [row] = await db.select().from(opdRxDrafts).where(eq(opdRxDrafts.appointmentId, appointmentId));
    return row ? (row.draftJson as unknown as RxDraftContent).therapies.map((t) => t.therapyName) : null;
  };
  const bill = (appointmentId: string, testOrderIds: string[], forPatient = patientId) =>
    replaceDraftBillSchema.parse({
      patientId: forPatient,
      appointmentId,
      gstMode: "exempt",
      items: testOrderIds.map((testOrderId) => ({ description: "Test", unitPrice: 100, testOrderId })),
    });

  test("one save makes the orders, the prescription draft and one alert for this branch", async () => {
    const id = await visit();
    const outcome = await save(id, ["OCT Macula", "CBC"]);
    assert.equal(outcome?.level, "success");
    assert.equal(outcome?.message, "2 tests sent to reception.");
    assert.deepEqual(Object.keys(await ordersOf(id)).sort(), ["CBC", "OCT Macula"]);
    assert.deepEqual(await rxTests(id), ["OCT Macula", "CBC"]);
    const alerts = await alertsOf(id);
    assert.deepEqual(alerts.map((a) => a.recipientUserId), [desk]);
    assert.equal(alerts[0].message, "Tests ordered: OCT Macula, CBC.");

    // Saving or finalizing again is silent.
    assert.equal(await save(id, ["OCT Macula", "CBC"]), null);
    assert.equal((await alertsOf(id)).length, 1);

    await save(id, ["OCT Macula", "B-Scan"]);
    assert.equal((await alertsOf(id))[1].message, "Tests added: B-Scan. No longer needed: CBC.");
    assert.deepEqual(await rxTests(id), ["OCT Macula", "B-Scan"]);
    assert.equal((await ordersOf(id)).CBC.status, "CANCELLED");
  });

  test("two saves at the same moment alert once", async () => {
    const id = await visit();
    await save(id, []);
    await OpdDomainService.upsertConsultationWorkup(org, {
      appointmentId: id, patientId, doctorId, workupReason: "GENERAL_OPD",
      workupData: { ...createEmptyWorkupData("GENERAL_OPD"), investigations: [{ checked: true, name: "CBC" }] },
    });
    await Promise.all([1, 2].map(() => TestOrderService.syncAppointment(org, id, actor)));
    assert.equal((await alertsOf(id)).length, 1);
  });

  test("changes a saved draft prescription but never an approved one", async () => {
    const id = await visit();
    const rx = { organizationId: org, patientId, doctorId, appointmentId: id };
    const [draft] = await db.insert(prescriptions).values(rx).returning();
    await save(id, ["CBC"]);
    const read = async () =>
      (await db.select().from(prescriptions).where(eq(prescriptions.id, draft.id)))[0].therapiesJson;
    assert.deepEqual(await read(), [{ itemType: "test", therapyName: "CBC" }]);

    await db.update(prescriptions).set({ status: "APPROVED" }).where(eq(prescriptions.id, draft.id));
    const outcome = await save(id, ["CBC", "HbA1c"]);
    assert.equal(outcome?.level, "warning");
    assert.match(outcome!.message, /already approved/);
    assert.deepEqual(await read(), [{ itemType: "test", therapyName: "CBC" }]);
    assert.equal(await rxTests(id), null);
  });

  test("correcting an old visit sends nothing", async () => {
    const id = await visit("2024-01-10");
    assert.equal(await save(id, ["CBC"]), null);
    assert.equal((await alertsOf(id)).length, 0);
  });

  test("other clinics, branches and patients cannot reach the orders", async () => {
    const id = await visit();
    await save(id, ["CBC"]);
    const order = (await ordersOf(id)).CBC;
    assert.equal(await TestOrderService.listBillable(otherOrg, id, null), null);
    assert.equal(await TestOrderService.listBillable(org, id, [farBranchId]), null);
    assert.deepEqual(await TestOrderService.listBillable(org, id, [branchId]), {
      tests: [{ id: order.id, name: "CBC" }],
      isVisitBilled: false,
    });
    assert.equal(await TestOrderService.syncAppointment(otherOrg, id, actor), null);
    const alerts = await alertsOf(id);
    assert.deepEqual((await TestOrderService.withTestStatus(otherOrg, alerts))[0].tests, []);
    await assert.rejects(
      CounterBillService.createDraft(org, desk, { ...bill(id, [order.id], otherPatientId), branchId }),
      TestOrderNotBillableError
    );
  });

  test("a test is billed once, closes the alert, and is free again when the bill is cancelled", async () => {
    const id = await visit();
    await save(id, ["CBC", "HbA1c"]);
    const orders = await ordersOf(id);
    const ids = [orders.CBC.id, orders.HbA1c.id];
    const [first, second] = [
      await CounterBillService.createDraft(org, desk, { ...bill(id, ids), branchId }),
      await CounterBillService.createDraft(org, desk, { ...bill(id, [orders.CBC.id]), branchId }),
    ];
    assert.equal((await ordersOf(id)).CBC.status, "ORDERED", "a draft bills nothing");

    await BillingDomainService.issueInvoice({ organizationId: org, invoiceId: first.id });
    assert.equal((await ordersOf(id)).CBC.invoiceId, first.id);
    const [alert] = await TestOrderService.withTestStatus(org, await alertsOf(id));
    assert.equal(alert.isActioned, true);
    assert.deepEqual(alert.tests?.map((t) => t.status), ["BILLED", "BILLED"]);

    await assert.rejects(
      BillingDomainService.issueInvoice({ organizationId: org, invoiceId: second.id }),
      /Already on another bill: CBC/
    );
    const [unissued] = await db.select().from(invoices).where(eq(invoices.id, second.id));
    assert.equal(unissued.status, "DRAFT");

    // The doctor takes back a billed test: it stays billed, and reception hears about it.
    await save(id, ["CBC"]);
    assert.equal((await ordersOf(id)).HbA1c.status, "BILLED");
    assert.equal((await alertsOf(id)).at(-1)?.isActioned, false);

    await BillingDomainService.voidInvoice({ organizationId: org, invoiceId: first.id });
    const freed = await ordersOf(id);
    assert.deepEqual([freed.CBC.status, freed.HbA1c.status], ["ORDERED", "CANCELLED"]);
    assert.equal(freed.CBC.invoiceId, null);
  });
});
