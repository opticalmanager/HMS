import "server-only";
import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { appointments } from "@/db/schema/appointments";
import { auditLogs } from "@/db/schema/audit";
import { member } from "@/db/schema/auth";
import { invoices } from "@/db/schema/billing";
import { opdConsultations } from "@/db/schema/clinical";
import { doctors } from "@/db/schema/doctors";
import {
  staffNotifications,
  type StaffNotificationEntity,
  type StaffNotificationMetadata,
} from "@/db/schema/notifications";
import { opdRxDrafts } from "@/db/schema/patient-documents";
import { patients } from "@/db/schema/patients";
import { prescriptions, type PrescriptionTherapyItem } from "@/db/schema/prescriptions";
import { staffAccessControls } from "@/db/schema/staff";
import { testOrders, type TestOrderEntity } from "@/db/schema/test-orders";
import {
  TEST_ORDER_NOTIFICATION,
  applyTestsToCare,
  describeTestChanges,
  isTestOrderNotification,
  orderedTests,
  pickTestOrderRecipients,
  planTestOrderChanges,
  testKey,
  type AlertRecipients,
  type TestOrderOutcome,
  type TestOrderView,
} from "@/lib/opd/test-orders";
import { publishStaffNotification } from "@/lib/realtime/notification-bus";
import { getDefaultAccessForRole, resolveEffectiveAllowedPages } from "@/lib/staff-access";
import { emptyRxDraft, type RxDraftContent } from "@/lib/validations/rx-draft";
import { isMissingTable } from "@/services/domain/patient-document-service";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

interface Actor {
  id: string;
  name?: string | null;
  email: string;
  role: string;
}

/** Correcting the record of an old visit must not send its tests to reception. */
const OLDEST_VISIT_DAYS = 7;

/** A bill asks for a test that somebody else billed, or that the doctor took back. */
export class TestOrderNotBillableError extends Error {
  code = "TEST_NOT_BILLABLE";
  status = 409;
  constructor(message: string) {
    super(message);
    this.name = "TestOrderNotBillableError";
  }
}

type PrescriptionResult = { state: "updated" | "approved" | "unchanged"; kept: string[] };

const notification = sql`${staffNotifications.metadataJson}->>'kind' = ${TEST_ORDER_NOTIFICATION}`;

export class TestOrderService {
  /**
   * Call after a doctor pressed Save or Finalize, never after an autosave. A failure here must
   * not turn a saved form into an error, so it is reported in words. Saving again repairs it.
   */
  static async syncAfterSave(
    organizationId: string,
    appointmentId: string | null,
    actor: Actor
  ): Promise<TestOrderOutcome | null> {
    if (!appointmentId) return null;
    try {
      return await this.syncAppointment(organizationId, appointmentId, actor);
    } catch (error) {
      if (!isMissingTable(error)) {
        console.error("[TEST_ORDER_SYNC_FAILED]", {
          organizationId,
          appointmentId,
          error: error instanceof Error ? error.name : "unknown",
        });
      }
      const form = await this.findForm(db, organizationId, appointmentId).catch(() => null);
      if (isMissingTable(error) && orderedTests(form?.workupDataJson).length === 0) return null;
      return {
        level: "warning",
        message: isMissingTable(error)
          ? "The form is saved, but sending tests to reception is not switched on yet. The database update 0017 is still to be applied."
          : "The form is saved, but its tests could not be sent to reception. Save again to retry.",
      };
    }
  }

  private static async findForm(client: Tx | typeof db, organizationId: string, appointmentId: string) {
    const [form] = await client
      .select({
        id: opdConsultations.id,
        workupDataJson: opdConsultations.workupDataJson,
        doctorRecordId: opdConsultations.doctorRecordId,
      })
      .from(opdConsultations)
      .where(
        and(
          eq(opdConsultations.organizationId, organizationId),
          eq(opdConsultations.appointmentId, appointmentId),
          eq(opdConsultations.workupReason, "GENERAL_OPD")
        )
      )
      .limit(1);
    return form ?? null;
  }

  /** Brings orders, prescription and alerts in line with the saved General OPD form. */
  static async syncAppointment(
    organizationId: string,
    appointmentId: string,
    actor: Actor
  ): Promise<TestOrderOutcome | null> {
    const done = await db.transaction(async (tx) => {
      // Two saves at once would both see a new test, and reception would be told twice.
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${`test-orders:${appointmentId}`}))`
      );
      const form = await this.findForm(tx, organizationId, appointmentId);
      if (!form) return null;

      const [visit] = await tx
        .select({
          branchId: appointments.branchId,
          doctorId: appointments.doctorId,
          appointmentDate: appointments.appointmentDate,
          timeSlot: appointments.timeSlot,
          tokenNumber: appointments.tokenNumber,
          department: appointments.department,
          patientId: patients.id,
          patientName: patients.fullName,
          patientUhid: patients.uhid,
          patientPhone: patients.phone,
        })
        .from(appointments)
        .innerJoin(
          patients,
          and(eq(patients.id, appointments.patientId), eq(patients.organizationId, organizationId))
        )
        .where(
          and(eq(appointments.organizationId, organizationId), eq(appointments.id, appointmentId))
        )
        .limit(1);
      if (!visit) return null;

      const known = await tx
        .select()
        .from(testOrders)
        .where(
          and(
            eq(testOrders.organizationId, organizationId),
            eq(testOrders.appointmentId, appointmentId)
          )
        );
      const isOld =
        Date.now() - Date.parse(visit.appointmentDate) > (OLDEST_VISIT_DAYS + 1) * 86_400_000;
      if (known.length === 0 && isOld) return null;

      const changes = planTestOrderChanges(known, orderedTests(form.workupDataJson));
      if (changes.create.length + changes.restore.length + changes.remove.length === 0) return null;

      const now = new Date();
      const doctorId = form.doctorRecordId ?? visit.doctorId;
      const created =
        changes.create.length > 0
          ? await tx
              .insert(testOrders)
              .values(
                changes.create.map((name) => ({
                  organizationId,
                  branchId: visit.branchId,
                  patientId: visit.patientId,
                  appointmentId,
                  consultationId: form.id,
                  doctorId,
                  testName: name,
                  testKey: testKey(name),
                  orderedByUserId: actor.id,
                  orderedAt: now,
                }))
              )
              .returning()
          : [];
      const setStatus = async (orders: TestOrderEntity[], isWanted: boolean) => {
        if (orders.length === 0) return;
        await tx
          .update(testOrders)
          .set({
            status: sql`CASE WHEN ${testOrders.status} = 'BILLED' THEN 'BILLED' ELSE ${isWanted ? "ORDERED" : "CANCELLED"} END`,
            cancelledAt: isWanted ? null : now,
            updatedAt: now,
          })
          .where(
            and(
              eq(testOrders.organizationId, organizationId),
              inArray(
                testOrders.id,
                orders.map((order) => order.id)
              )
            )
          );
      };
      await setStatus(changes.restore, true);
      await setStatus(changes.remove, false);

      const added = [...created, ...changes.restore];
      const addedNames = added.map((order) => order.testName);
      const removedNames = changes.remove.map((order) => order.testName);
      const prescription = await this.syncPrescription(
        tx,
        { organizationId, appointmentId, userId: actor.id },
        added,
        removedNames
      );

      let doctorName: string | null = null;
      if (doctorId) {
        const [doctor] = await tx
          .select({ fullName: doctors.fullName })
          .from(doctors)
          .where(and(eq(doctors.organizationId, organizationId), eq(doctors.id, doctorId)))
          .limit(1);
        doctorName = doctor?.fullName ?? null;
      }

      const { userIds: recipients, role: alertedRole } = await this.findRecipients(
        tx,
        organizationId,
        visit.branchId
      );
      const metadataJson: StaffNotificationMetadata = {
        kind: TEST_ORDER_NOTIFICATION,
        testOrderIds: [...added, ...changes.remove].map((order) => order.id),
        doctorName,
        department: visit.department,
        tokenNumber: visit.tokenNumber,
        appointmentDate: visit.appointmentDate,
        timeSlot: visit.timeSlot,
      };
      const alerts =
        recipients.length > 0
          ? await tx
              .insert(staffNotifications)
              .values(
                recipients.map((recipientUserId) => ({
                  organizationId,
                  recipientUserId,
                  senderUserId: actor.id,
                  senderName: actor.name || doctorName || "Clinic Staff",
                  senderRole: actor.role,
                  message: describeTestChanges(addedNames, removedNames, known.length === 0),
                  sourcePage: "Test Order",
                  sourcePath: `/billing?${new URLSearchParams({
                    patientId: visit.patientId,
                    appointmentId,
                    ...(doctorId ? { doctorId } : {}),
                    tests: "1",
                  })}`,
                  patientId: visit.patientId,
                  patientName: visit.patientName,
                  patientUhid: visit.patientUhid,
                  patientPhone: visit.patientPhone,
                  appointmentId,
                  branchId: visit.branchId,
                  metadataJson,
                  createdAt: now,
                }))
              )
              .returning()
          : [];

      await tx.insert(auditLogs).values({
        organizationId,
        branchId: visit.branchId,
        actorUserId: actor.id,
        userEmail: actor.email,
        userRole: actor.role,
        action: "TEST_ORDERS_CHANGED",
        module: "opd",
        entityType: "appointment",
        entityId: appointmentId,
        newData: { added: addedNames, removed: removedNames, alerted: alerts.length },
      });
      await this.refreshAlerts(tx, organizationId, [appointmentId]);
      return { alerts, alertedRole, addedNames, prescription };
    });

    if (!done) return null;
    for (const alert of done.alerts) publishStaffNotification(alert);
    return this.describeOutcome(done.alertedRole, done.addedNames, done.prescription);
  }

  private static describeOutcome(
    alertedRole: string | null,
    added: string[],
    prescription: PrescriptionResult
  ): TestOrderOutcome {
    const notes = [
      alertedRole === null
        ? "Nobody was alerted, because no receptionist is assigned to this branch in Staff Access."
        : alertedRole !== "receptionist"
          ? "No receptionist is assigned to this branch in Staff Access."
          : "",
      prescription.state === "approved"
        ? "The prescription of this visit is already approved, so it was not changed."
        : "",
      prescription.kept.length > 0
        ? `${prescription.kept.join(", ")} stays on the prescription, because details were entered there.`
        : "",
    ].filter(Boolean);
    const desk =
      alertedRole === "owner"
        ? "the clinic owner"
        : alertedRole === "branch_incharge"
          ? "the branch in-charge"
          : "reception";
    const sent =
      alertedRole === null
        ? "The tests are saved."
        : added.length > 0
          ? `${added.length} test${added.length === 1 ? "" : "s"} sent to ${desk}.`
          : `The change in tests was sent to ${desk}.`;
    return { level: notes.length > 0 ? "warning" : "success", message: [sent, ...notes].join(" ") };
  }

  /** Changes the prescription that is still being written. An approved one is never touched. */
  private static async syncPrescription(
    tx: Tx,
    scope: { organizationId: string; appointmentId: string; userId: string },
    added: TestOrderEntity[],
    removed: string[]
  ): Promise<PrescriptionResult> {
    const { organizationId, appointmentId, userId } = scope;
    // The same lock that saving a prescription draft takes.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`rx-draft:${appointmentId}`}))`);
    const ownDraft = and(
      eq(opdRxDrafts.organizationId, organizationId),
      eq(opdRxDrafts.appointmentId, appointmentId)
    );
    const [draft] = await tx.select().from(opdRxDrafts).where(ownDraft).limit(1);
    const saved = await tx
      .select({
        id: prescriptions.id,
        status: prescriptions.status,
        therapiesJson: prescriptions.therapiesJson,
      })
      .from(prescriptions)
      .where(
        and(
          eq(prescriptions.organizationId, organizationId),
          eq(prescriptions.appointmentId, appointmentId)
        )
      )
      .orderBy(desc(prescriptions.createdAt))
      .for("update");
    const open = saved.find((rx) => rx.status === "DRAFT");

    const kept = new Set<string>();
    let isChanged = false;
    const now = new Date();

    const draftItems: RxDraftContent["therapies"] = added.map((order) => ({
      id: `test-order-${order.id}`,
      itemType: "test",
      therapyName: order.testName,
      frequency: "",
      duration: "",
      instructions: "",
    }));
    if (draft) {
      const content = draft.draftJson as unknown as RxDraftContent;
      const result = applyTestsToCare(content.therapies ?? [], draftItems, removed);
      result.kept.forEach((name) => kept.add(name));
      if (result.changed) {
        isChanged = true;
        await tx
          .update(opdRxDrafts)
          .set({
            draftJson: { ...content, therapies: result.items },
            updatedByUserId: userId,
            updatedAt: now,
          })
          .where(ownDraft);
      }
    }
    if (open) {
      const items: PrescriptionTherapyItem[] = added.map((order) => ({
        itemType: "test",
        therapyName: order.testName,
      }));
      const result = applyTestsToCare(open.therapiesJson, items, removed);
      result.kept.forEach((name) => kept.add(name));
      if (result.changed) {
        isChanged = true;
        await tx
          .update(prescriptions)
          .set({ therapiesJson: result.items, updatedAt: now })
          .where(
            and(
              eq(prescriptions.organizationId, organizationId),
              eq(prescriptions.id, open.id),
              eq(prescriptions.status, "DRAFT")
            )
          );
      }
    }
    if (!draft && !open) {
      if (saved.length > 0) return { state: "approved", kept: [] };
      if (draftItems.length > 0) {
        isChanged = true;
        await tx.insert(opdRxDrafts).values({
          appointmentId,
          organizationId,
          draftJson: emptyRxDraft({ therapies: draftItems }) as unknown as Record<string, unknown>,
          updatedByUserId: userId,
          updatedAt: now,
        });
      }
    }
    return { state: isChanged ? "updated" : "unchanged", kept: [...kept] };
  }

  private static async findRecipients(
    tx: Tx,
    organizationId: string,
    branchId: string | null
  ): Promise<AlertRecipients> {
    const staff = await tx
      .select({ userId: member.userId, role: member.role, access: staffAccessControls })
      .from(member)
      .leftJoin(
        staffAccessControls,
        and(
          eq(staffAccessControls.organizationId, organizationId),
          eq(staffAccessControls.userId, member.userId)
        )
      )
      .where(
        and(
          eq(member.organizationId, organizationId),
          inArray(member.role, ["receptionist", "branch_incharge", "owner"])
        )
      );
    return pickTestOrderRecipients(
      staff.map(({ userId, role, access }) => {
        // The owner's access is never limited, as in `getStaffAccessContext`.
        const row = role === "owner" ? null : access;
        const rules = row ?? getDefaultAccessForRole(role);
        return {
          userId,
          role,
          loginEnabled: rules.loginEnabled,
          canSeeNotifications: resolveEffectiveAllowedPages(row, role).includes("notifications"),
          allBranches: rules.dataScopeMode !== "ASSIGNED_BRANCHES",
          branchIds: rules.allowedBranchIds ?? [],
        };
      }),
      branchId
    );
  }

  /** The tests of a visit that reception still has to bill. */
  static async listBillable(
    organizationId: string,
    appointmentId: string,
    branchLimit: string[] | null
  ): Promise<{ tests: Array<{ id: string; name: string }>; isVisitBilled: boolean } | null> {
    const [visit] = await db
      .select({ branchId: appointments.branchId })
      .from(appointments)
      .where(
        and(eq(appointments.organizationId, organizationId), eq(appointments.id, appointmentId))
      )
      .limit(1);
    if (!visit || (branchLimit && (!visit.branchId || !branchLimit.includes(visit.branchId)))) {
      return null;
    }
    const [tests, bills] = await Promise.all([
      db
        .select({ id: testOrders.id, name: testOrders.testName })
        .from(testOrders)
        .where(
          and(
            eq(testOrders.organizationId, organizationId),
            eq(testOrders.appointmentId, appointmentId),
            eq(testOrders.status, "ORDERED")
          )
        )
        .orderBy(testOrders.orderedAt, testOrders.testName),
      db
        .select({ id: invoices.id })
        .from(invoices)
        .where(
          and(
            eq(invoices.organizationId, organizationId),
            eq(invoices.appointmentId, appointmentId),
            inArray(invoices.status, ["ISSUED", "PAID"])
          )
        )
        .limit(1),
    ]);
    return { tests, isVisitBilled: bills.length > 0 };
  }

  /** Adds to each test notification what has become of its tests since. */
  static async withTestStatus(
    organizationId: string,
    rows: StaffNotificationEntity[]
  ): Promise<Array<StaffNotificationEntity & { tests?: TestOrderView[] }>> {
    const ids = rows.flatMap((row) =>
      isTestOrderNotification(row.metadataJson) ? (row.metadataJson?.testOrderIds ?? []) : []
    );
    if (ids.length === 0) return rows;
    const orders = await db
      .select({
        id: testOrders.id,
        name: testOrders.testName,
        status: testOrders.status,
        cancelledAt: testOrders.cancelledAt,
      })
      .from(testOrders)
      .where(
        and(eq(testOrders.organizationId, organizationId), inArray(testOrders.id, [...new Set(ids)]))
      );
    const byId = new Map(
      orders.map(({ cancelledAt, ...order }) => [
        order.id,
        { ...order, isWithdrawn: order.status === "BILLED" && cancelledAt !== null },
      ])
    );
    return rows.map((row) =>
      isTestOrderNotification(row.metadataJson)
        ? {
            ...row,
            tests: (row.metadataJson?.testOrderIds ?? []).flatMap((id) => byId.get(id) ?? []),
          }
        : row
    );
  }

  /** Rejects a bill with a test that is billed already, was taken back, or is someone else's. */
  static async assertBillable(
    organizationId: string,
    patientId: string,
    ids: string[],
    client: Tx | typeof db = db
  ): Promise<void> {
    if (ids.length === 0) return;
    const orders = await client
      .select({ name: testOrders.testName, status: testOrders.status })
      .from(testOrders)
      .where(
        and(
          eq(testOrders.organizationId, organizationId),
          eq(testOrders.patientId, patientId),
          inArray(testOrders.id, ids)
        )
      );
    const names = (status: TestOrderEntity["status"]) =>
      orders.filter((order) => order.status === status).map((order) => order.name);
    const billed = names("BILLED");
    if (billed.length > 0) {
      throw new TestOrderNotBillableError(
        `Already on another bill: ${billed.join(", ")}. Remove it from this bill.`
      );
    }
    const cancelled = names("CANCELLED");
    if (cancelled.length > 0) {
      throw new TestOrderNotBillableError(
        `The doctor no longer asks for: ${cancelled.join(", ")}. Remove it from this bill.`
      );
    }
    if (orders.length !== ids.length) {
      throw new TestOrderNotBillableError("A test on this bill does not belong to this patient.");
    }
  }

  /** Runs in the transaction that issues the bill, so that a test is never billed twice. */
  static async markBilled(
    tx: Tx,
    bill: { organizationId: string; patientId: string; invoiceId: string },
    ids: string[]
  ): Promise<void> {
    if (ids.length === 0) return;
    const now = new Date();
    const billed = await tx
      .update(testOrders)
      .set({ status: "BILLED", invoiceId: bill.invoiceId, billedAt: now, updatedAt: now })
      .where(
        and(
          eq(testOrders.organizationId, bill.organizationId),
          eq(testOrders.patientId, bill.patientId),
          eq(testOrders.status, "ORDERED"),
          inArray(testOrders.id, ids)
        )
      )
      .returning({ appointmentId: testOrders.appointmentId });
    if (billed.length !== ids.length) {
      // The update above may have billed some of them, so look at the others only.
      const mine = await tx
        .select({ id: testOrders.id })
        .from(testOrders)
        .where(
          and(
            eq(testOrders.organizationId, bill.organizationId),
            eq(testOrders.invoiceId, bill.invoiceId)
          )
        );
      const own = new Set(mine.map((order) => order.id));
      await this.assertBillable(
        bill.organizationId,
        bill.patientId,
        ids.filter((id) => !own.has(id)),
        tx
      );
    }
    await this.refreshAlerts(
      tx,
      bill.organizationId,
      billed.map((order) => order.appointmentId)
    );
  }

  /** A cancelled bill frees its tests, so that they can be billed again. */
  static async releaseFromBill(tx: Tx, organizationId: string, invoiceId: string): Promise<void> {
    const released = await tx
      .update(testOrders)
      .set({
        status: sql`CASE WHEN ${testOrders.cancelledAt} IS NULL THEN 'ORDERED' ELSE 'CANCELLED' END`,
        invoiceId: null,
        billedAt: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(testOrders.organizationId, organizationId),
          eq(testOrders.invoiceId, invoiceId),
          eq(testOrders.status, "BILLED")
        )
      )
      .returning({ appointmentId: testOrders.appointmentId });
    await this.refreshAlerts(
      tx,
      organizationId,
      released.map((order) => order.appointmentId),
      { reopen: true }
    );
  }

  /** Alerts are done for everyone once no test of the visit is left to bill. */
  private static async refreshAlerts(
    tx: Tx,
    organizationId: string,
    appointmentIds: string[],
    /** Opens them again. Left out, an alert that someone marked as done stays done. */
    { reopen = false }: { reopen?: boolean } = {}
  ): Promise<void> {
    for (const appointmentId of new Set(appointmentIds)) {
      const [waiting] = await tx
        .select({ id: testOrders.id })
        .from(testOrders)
        .where(
          and(
            eq(testOrders.organizationId, organizationId),
            eq(testOrders.appointmentId, appointmentId),
            eq(testOrders.status, "ORDERED")
          )
        )
        .limit(1);
      // A test that was billed and then taken back still needs a person to look at the bill.
      const [toRefund] = await tx
        .select({ id: testOrders.id })
        .from(testOrders)
        .where(
          and(
            eq(testOrders.organizationId, organizationId),
            eq(testOrders.appointmentId, appointmentId),
            eq(testOrders.status, "BILLED"),
            sql`${testOrders.cancelledAt} IS NOT NULL`
          )
        )
        .limit(1);
      const isDone = !waiting && !toRefund;
      if (!isDone && !reopen) continue;
      await tx
        .update(staffNotifications)
        .set({ isActioned: isDone, actionedAt: isDone ? new Date() : null })
        .where(
          and(
            eq(staffNotifications.organizationId, organizationId),
            eq(staffNotifications.appointmentId, appointmentId),
            ne(staffNotifications.isActioned, isDone),
            notification
          )
        );
    }
  }
}
