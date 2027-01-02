import "server-only";
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import {
  appointments,
  branches,
  carePlans,
  doctors,
  member,
  opdRxDrafts,
  organizations,
  patients,
  prescriptions,
  staffAccessControls,
  staffNotifications,
  user,
} from "@/db/schema";
import { buildBillLines } from "@/lib/eva/bill-prefill";
import { getNotificationActions } from "@/lib/notifications/presentation";
import {
  applyPlanToCare,
  canBookTherapy,
  isTherapyOrderDone,
  parseSessionCount,
  planTherapyChanges,
  plannedItems,
  type CareTherapy,
  type KnownPlan,
  type PlanRow,
} from "@/lib/opd/therapy-plan";
import { getDefaultAccessForRole } from "@/lib/staff-access";
import { replaceDraftBillSchema } from "@/lib/validations/billing";
import { createEmptyWorkupData, generalOpdSchema } from "@/lib/validations/opd-workup";
import { rxDraftSchema, type RxDraftContent } from "@/lib/validations/rx-draft";
import { BillingDomainService } from "@/services/domain/billing-service";
import { CarePlanDomainService } from "@/services/domain/care-plan-service";
import { CounterBillService } from "@/services/domain/counter-bill-service";
import { OpdDomainService } from "@/services/domain/opd-service";
import { TherapyOrderError, TherapyOrderService } from "@/services/domain/therapy-order-service";
import { TherapySlotService } from "@/services/domain/therapy-slot-service";

const plan = (...rows: PlanRow[]) => ({ planItems: rows });

describe("Plan & Management rules", () => {
  test("reads named rows once and knows what is done at home", () => {
    const items = plannedItems(
      plan(
        { name: " Vision  Therapy ", eye: "OU", duration: "10 sessions", notes: "near work" },
        { name: "vision therapy" },
        { name: "Lid Hygiene" },
        { name: "Lid Hygiene at the clinic", setting: "clinic" },
        { name: "Brock String", setting: "clinic" },
        { name: "  ", notes: "x" }
      )
    );
    assert.deepEqual(
      items.map((i) => [i.therapyName, i.setting, i.sessions]),
      [
        ["Vision Therapy", "clinic", 10],
        ["Lid Hygiene", "home", 0],
        ["Lid Hygiene at the clinic", "clinic", 0],
        ["Brock String", "clinic", 0],
      ]
    );
    assert.equal(items[0].instructions, "OU · near work");
    assert.deepEqual(plannedItems(null), []);
  });

  test("a form that was saved before the plan existed still opens", () => {
    const old: Record<string, unknown> = { ...createEmptyWorkupData("GENERAL_OPD"), advice: "Rest" };
    delete old.planItems;
    const parsed = generalOpdSchema.parse(old);
    assert.deepEqual(parsed.planItems, []);
    assert.equal(parsed.advice, "Rest");
  });

  test("counts sessions, not weeks", () => {
    assert.deepEqual(
      ["10 sessions", "1 session", "12 sittings", "4 weeks", "", "999 sessions"].map(parseSessionCount),
      [10, 1, 12, 0, 0, 60]
    );
  });

  test("the form changes its own prescription lines, never the doctor's", () => {
    const wanted = plannedItems(plan({ name: "Vision Therapy", duration: "20 sessions" }, { name: "Hot Compress" }));
    const items: CareTherapy[] = [
      { itemType: "test", therapyName: "Vision Therapy" },
      { itemType: "therapy", therapyName: "Vision Therapy", duration: "10 sessions", fromOpd: true },
      { itemType: "therapy", therapyName: "Hot Compress", duration: "1 week" },
      { itemType: "therapy", therapyName: "Brock String", fromOpd: true },
      { itemType: "therapy", therapyName: "Vectogram" },
    ];
    const result = applyPlanToCare(items, wanted);
    assert.deepEqual(
      result.items.map((i) => [i.itemType, i.therapyName, i.duration]),
      [
        ["test", "Vision Therapy", undefined],
        ["therapy", "Vision Therapy", "20 sessions"],
        ["therapy", "Hot Compress", "1 week"],
        ["therapy", "Vectogram", undefined],
      ]
    );
    assert.equal(applyPlanToCare(result.items, wanted).changed, false);
  });

  test("a plan that EVA made is not taken back by the form", () => {
    const known: KnownPlan[] = [{ id: "1", isStarted: false, therapies: [{ therapyName: "Vectogram" }] }];
    const changes = planTherapyChanges(known, [], new Date());
    assert.deepEqual([changes.update, changes.removed], [[], []]);
  });

  test("offers booking and the bill until both are done", () => {
    const order = {
      id: "p", name: "Vision Therapy", details: "", sessions: 10, booked: 0,
      isBilled: false, isWithdrawn: false, isOpen: true,
    };
    const actions = (therapyOrders: (typeof order)[]) =>
      getNotificationActions(
        {
          message: "", sourcePage: "Therapy Order", sourcePath: "/billing?therapies=1", senderName: "Dr",
          patientId: "x", metadataJson: { kind: "THERAPY_ORDER" }, therapyOrders,
        },
        { role: "owner", allowedPages: [], controls: {} }
      );
    assert.deepEqual(actions([order]).slice(0, 2).map((a) => a.id), ["book_therapy", "create_bill"]);
    assert.equal(actions([order])[1].href, "/billing?therapies=1");
    const finished = { ...order, booked: 10, isBilled: true };
    const left = actions([finished]).map((a) => a.id);
    assert.ok(!left.includes("book_therapy") && !left.includes("create_bill"));
    assert.ok(isTherapyOrderDone(finished) && !canBookTherapy(finished));
  });

  test("bills the sessions of a therapy at the clinic's price", () => {
    const id = crypto.randomUUID();
    const { lines } = buildBillLines({
      spoken: [{ description: "Vision Therapy", quantity: 10, carePlanId: id }],
      catalog: [{ title: "Vision Therapy", category: "procedure", unitPrice: 600, gstRate: 0 }],
      current: [],
      untouched: true,
      idPrefix: "t",
    });
    assert.deepEqual([lines[0].quantity, lines[0].amount, lines[0].carePlanId], [10, 6000, id]);
  });
});

describe("Therapy orders in the database", () => {
  const org = crypto.randomUUID();
  const otherOrg = crypto.randomUUID();
  const [doctorUser, desk, farDesk, patientId, otherPatientId] = Array.from({ length: 5 }, () =>
    crypto.randomUUID()
  );
  const actor = { id: doctorUser, name: "Dr. Rao", email: `${doctorUser}@test.local`, role: "doctor" };
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  let branchId = "";
  let farBranchId = "";
  let doctorId = "";
  let token = 0;

  before(async () => {
    await db.insert(organizations).values([
      { id: org, name: "Therapy orders", slug: `th-${org}` },
      { id: otherOrg, name: "Other", slug: `th-${otherOrg}` },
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
      [[desk, branchId], [farDesk, farBranchId]].map(([userId, allowed]) => ({
        organizationId: org,
        memberId: members.find((m) => m.userId === userId)!.id,
        userId,
        allowedPages,
        dataScopeMode: "ASSIGNED_BRANCHES" as const,
        allowedBranchIds: [allowed],
        controls,
      }))
    );
    await db.insert(patients).values(
      [patientId, otherPatientId].map((id) => ({
        id, organizationId: org, uhid: `U-${id}`, fullName: "Asha", phone: "+919811111111", gender: "female" as const, age: 12,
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

  const visit = async () => {
    token += 1;
    const [row] = await db
      .insert(appointments)
      .values({
        organizationId: org, branchId, patientId, doctorId, department: "Eye", tokenNumber: token,
        appointmentDate: day(0), timeSlot: `1${token % 10}:00`, status: "arrived",
      })
      .returning();
    return row.id;
  };
  const save = async (appointmentId: string, ...rows: PlanRow[]) => {
    await OpdDomainService.upsertConsultationWorkup(org, {
      appointmentId, patientId, doctorId, workupReason: "GENERAL_OPD",
      workupData: { ...createEmptyWorkupData("GENERAL_OPD"), ...plan(...rows) },
    });
    return TherapyOrderService.syncAppointment(org, appointmentId, actor);
  };
  const orders = async (appointmentId: string) =>
    (await TherapyOrderService.list(org, { appointmentId }, null)).orders;
  const alertsOf = (appointmentId: string) =>
    db
      .select()
      .from(staffNotifications)
      .where(and(eq(staffNotifications.organizationId, org), eq(staffNotifications.appointmentId, appointmentId)))
      .orderBy(staffNotifications.createdAt);
  const rx = async (appointmentId: string) => {
    const [row] = await db.select().from(opdRxDrafts).where(eq(opdRxDrafts.appointmentId, appointmentId));
    return row ? (row.draftJson as unknown as RxDraftContent) : null;
  };
  const planRow = async (id: string) =>
    (await db.select().from(carePlans).where(eq(carePlans.id, id)))[0];
  const book = (carePlanId: string, offsets: number[], forPatient = patientId, limit: string[] | null = null) =>
    TherapySlotService.bookTherapySessions(org, desk, {
      branchId, patientId: forPatient, carePlanId, planBranchLimit: limit,
      sessions: offsets.map((offset) => ({ appointmentDate: day(offset), timeSlot: "09:40" })),
    } as Parameters<typeof TherapySlotService.bookTherapySessions>[2]);
  const bill = (appointmentId: string, carePlanId: string, forPatient = patientId) =>
    CounterBillService.createDraft(org, desk, {
      ...replaceDraftBillSchema.parse({
        patientId: forPatient, appointmentId, gstMode: "exempt",
        items: [{ description: "Vision Therapy", quantity: 10, unitPrice: 600, carePlanId }],
      }),
      branchId,
    });
  const therapy = { name: "Vision Therapy", frequency: "2 times a week", duration: "10 sessions" };

  test("one save makes the draft plan, the prescription lines and one alert for this branch", async () => {
    const id = await visit();
    const outcome = await save(id, therapy, { name: "Lid Hygiene", duration: "2 weeks" });
    assert.deepEqual(outcome, { level: "success", message: "1 therapy sent to reception." });
    const [order, ...rest] = await orders(id);
    assert.equal(rest.length, 0, "home care is not for reception");
    assert.deepEqual([order.name, order.sessions, order.booked, order.isBilled], ["Vision Therapy", 10, 0, false]);
    const draft = await rx(id);
    assert.deepEqual(draft?.therapies.map((t) => t.therapyName), ["Vision Therapy", "Lid Hygiene"]);
    assert.ok(rxDraftSchema.safeParse(draft).success, "the prescription page accepts the draft");
    const alerts = await alertsOf(id);
    assert.deepEqual(alerts.map((a) => a.recipientUserId), [desk]);
    assert.equal(alerts[0].message, "Therapy prescribed: Vision Therapy (2 times a week, 10 sessions).");

    assert.equal(await save(id, therapy, { name: "Lid Hygiene", duration: "2 weeks" }), null);
    // Reception has not started, so new details are simply there when they open it.
    await save(id, { ...therapy, duration: "12 sessions" });
    assert.equal((await alertsOf(id)).length, 1);
    assert.equal((await orders(id))[0].sessions, 12);
    assert.deepEqual((await rx(id))?.therapies.map((t) => t.duration), ["12 sessions"]);

    await save(id);
    assert.equal((await planRow(order.id)).status, "CANCELLED");
    assert.deepEqual(await orders(id), []);
    assert.ok((await alertsOf(id)).every((a) => a.isActioned), "nothing is left to do");
    await save(id, therapy);
    assert.deepEqual([(await orders(id)).length, (await planRow(order.id)).status], [1, "DRAFT"]);
  });

  test("two saves at the same moment make one plan", async () => {
    const id = await visit();
    await OpdDomainService.upsertConsultationWorkup(org, {
      appointmentId: id, patientId, doctorId, workupReason: "GENERAL_OPD",
      workupData: { ...createEmptyWorkupData("GENERAL_OPD"), ...plan(therapy) },
    });
    await Promise.all([1, 2].map(() => TherapyOrderService.syncAppointment(org, id, actor)));
    assert.equal((await orders(id)).length, 1);
    assert.equal((await alertsOf(id)).length, 1);
  });

  test("an approved prescription stays as it is, and the doctor is told", async () => {
    const id = await visit();
    const approved = [{ itemType: "therapy" as const, therapyName: "Vectogram" }];
    await db.insert(prescriptions).values({
      organizationId: org, patientId, doctorId, appointmentId: id, status: "APPROVED", therapiesJson: approved,
    });
    const outcome = await save(id, therapy);
    assert.equal(outcome?.level, "warning");
    assert.match(outcome!.message, /already approved.*Vision Therapy/);
    const [row] = await db.select().from(prescriptions).where(eq(prescriptions.appointmentId, id));
    assert.deepEqual(row.therapiesJson, approved);
    assert.equal(await rx(id), null);
  });

  test("sessions are booked for the prescribed plan, in one go or later", async () => {
    const id = await visit();
    await save(id, therapy);
    const [{ id: planId }] = await orders(id);
    const first = await book(planId, [1]);
    assert.equal(first.carePlanId, planId);
    assert.deepEqual(
      [first.appointments[0].sessionNumber, first.appointments[0].totalSessions, first.appointments[0].doctorId],
      [1, 10, doctorId]
    );
    const second = await book(planId, [2, 3]);
    assert.deepEqual(second.appointments.map((a) => a.sessionNumber), [2, 3]);
    const row = await planRow(planId);
    assert.deepEqual([row.status, row.totalSessions, row.startDate, row.endDate], ["ACTIVE", 10, day(1), day(3)]);
    assert.equal((await orders(id))[0].booked, 3);
    const direct = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(carePlans)
      .where(and(eq(carePlans.organizationId, org), eq(carePlans.source, "DIRECT")));
    assert.equal(direct[0].n, 0, "no second plan");

    // Reception works on it, so a change or a withdrawal is news, once.
    await save(id, { ...therapy, duration: "15 sessions" });
    await save(id, { ...therapy, duration: "15 sessions" });
    assert.match((await alertsOf(id)).at(-1)!.message, /^Changed by the doctor: Vision Therapy/);
    assert.equal((await alertsOf(id)).length, 2);
    await save(id);
    assert.match((await alertsOf(id)).at(-1)!.message, /already billed or booked: Vision Therapy/);
    assert.equal((await planRow(planId)).status, "ACTIVE", "booked sessions are not cancelled silently");
    await assert.rejects(book(planId, [5]), TherapyOrderError);
  });

  test("a therapy is billed once, and the alert closes when it is billed and booked", async () => {
    const id = await visit();
    await save(id, therapy);
    const [{ id: planId }] = await orders(id);
    const first = await bill(id, planId);
    const second = await bill(id, planId);
    assert.equal((await orders(id))[0].isBilled, false, "a draft bills nothing");
    await BillingDomainService.issueInvoice({ organizationId: org, invoiceId: first.id });
    const row = await planRow(planId);
    assert.deepEqual([row.invoiceId, row.billingStatus, row.packagePrice], [first.id, "INVOICED", "6000.00"]);
    assert.equal((await alertsOf(id))[0].isActioned, false);
    await assert.rejects(
      BillingDomainService.issueInvoice({ organizationId: org, invoiceId: second.id }),
      /Already on another bill: Vision Therapy/
    );
    const again = await CarePlanDomainService.createPackageInvoice(org, planId, { packagePrice: 1 });
    assert.equal(again?.alreadyInvoiced, true);

    await book(planId, [11]);
    const [alert] = await TherapyOrderService.withTherapyStatus(org, await alertsOf(id));
    assert.equal(alert.isActioned, true);
    assert.deepEqual([alert.therapyOrders?.[0].booked, alert.therapyOrders?.[0].isBilled], [1, true]);

    await BillingDomainService.voidInvoice({ organizationId: org, invoiceId: first.id });
    assert.deepEqual([(await planRow(planId)).invoiceId, (await alertsOf(id))[0].isActioned], [null, false]);
  });

  test("a package bill from the therapy plans page counts as the bill", async () => {
    const id = await visit();
    await save(id, therapy);
    const [{ id: planId }] = await orders(id);
    const made = await CarePlanDomainService.createPackageInvoice(org, planId, { packagePrice: 5000 });
    assert.deepEqual([made?.carePlan.invoiceId, (await orders(id))[0].isBilled], [made?.invoice.id, true]);
    await assert.rejects(bill(id, planId), TherapyOrderError);
  });

  test("other clinics, branches and patients cannot reach a therapy", async () => {
    const id = await visit();
    await save(id, therapy);
    const [{ id: planId }] = await orders(id);
    const reach = async (organizationId: string, limit: string[] | null) =>
      [
        (await TherapyOrderService.list(organizationId, { appointmentId: id }, limit)).orders,
        (await TherapyOrderService.list(organizationId, { patientId }, limit)).orders.filter((o) => o.id === planId),
      ].map((list) => list.length);
    assert.deepEqual(await reach(org, [branchId]), [1, 1]);
    assert.deepEqual(await reach(org, [farBranchId]), [0, 0]);
    assert.deepEqual(await reach(org, []), [0, 0]);
    assert.deepEqual(await reach(otherOrg, null), [0, 0]);
    assert.equal(await TherapyOrderService.syncAppointment(otherOrg, id, actor), null);
    const [alert] = await TherapyOrderService.withTherapyStatus(otherOrg, await alertsOf(id));
    assert.deepEqual(alert.therapyOrders, []);
    await assert.rejects(bill(id, planId, otherPatientId), TherapyOrderError);
    await assert.rejects(book(planId, [20], otherPatientId), TherapyOrderError);
    await assert.rejects(book(planId, [20], patientId, [farBranchId]), TherapyOrderError);
  });
});
