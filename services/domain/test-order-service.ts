import "server-only";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { appointments } from "@/db/schema/appointments";
import { auditLogs } from "@/db/schema/audit";
import { invoices } from "@/db/schema/billing";
import {
  staffNotifications,
  type StaffNotificationEntity,
} from "@/db/schema/notifications";
import { testOrders, type TestOrderEntity } from "@/db/schema/test-orders";
import {
  TEST_ORDER_NOTIFICATION,
  applyTestsToCare,
  describeTestChanges,
  isTestOrderNotification,
  orderedTests,
  planTestOrderChanges,
  testKey,
  type TestOrderOutcome,
  type TestOrderView,
} from "@/lib/opd/test-orders";
import { publishStaffNotification } from "@/lib/realtime/notification-bus";
import { isMissingTable } from "@/services/domain/patient-document-service";
import {
  alertFrontDesk,
  deskName,
  deskWarning,
  editOpenPrescription,
  findGeneralForm,
  findVisit,
  isOldVisit,
  type OrderActor,
  type PrescriptionState,
  type Tx,
} from "@/services/domain/visit-orders";

/** A bill asks for a test that somebody else billed, or that the doctor took back. */
export class TestOrderNotBillableError extends Error {
  code = "TEST_NOT_BILLABLE";
  status = 409;
  constructor(message: string) {
    super(message);
    this.name = "TestOrderNotBillableError";
  }
}

type PrescriptionResult = { state: PrescriptionState; kept: string[] };

const notification = sql`${staffNotifications.metadataJson}->>'kind' = ${TEST_ORDER_NOTIFICATION}`;

export class TestOrderService {
  /**
   * Call after a doctor pressed Save or Finalize, never after an autosave. A failure here must
   * not turn a saved form into an error, so it is reported in words. Saving again repairs it.
   */
  static async syncAfterSave(
    organizationId: string,
    appointmentId: string | null,
    actor: OrderActor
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
      const form = await findGeneralForm(db, organizationId, appointmentId).catch(() => null);
      if (isMissingTable(error) && orderedTests(form?.workupDataJson).length === 0) return null;
      return {
        level: "warning",
        message: isMissingTable(error)
          ? "The form is saved, but sending tests to reception is not switched on yet. The database update 0017 is still to be applied."
          : "The form is saved, but its tests could not be sent to reception. Save again to retry.",
      };
    }
  }

  /** Brings orders, prescription and alerts in line with the saved General OPD form. */
  static async syncAppointment(
    organizationId: string,
    appointmentId: string,
    actor: OrderActor
  ): Promise<TestOrderOutcome | null> {
    const done = await db.transaction(async (tx) => {
      // Two saves at once would both see a new test, and reception would be told twice.
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${`test-orders:${appointmentId}`}))`
      );
      const form = await findGeneralForm(tx, organizationId, appointmentId);
      if (!form) return null;

      const visit = await findVisit(tx, organizationId, appointmentId);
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
      if (known.length === 0 && isOldVisit(visit.appointmentDate)) return null;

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

      const { alerts, role: alertedRole } = await alertFrontDesk(tx, {
        organizationId,
        appointmentId,
        visit,
        doctorId,
        actor,
        message: describeTestChanges(addedNames, removedNames, known.length === 0),
        sourcePage: "Test Order",
        billParams: { tests: "1" },
        metadata: {
          kind: TEST_ORDER_NOTIFICATION,
          testOrderIds: [...added, ...changes.remove].map((order) => order.id),
        },
      });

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
      deskWarning(alertedRole),
      prescription.state === "approved"
        ? "The prescription of this visit is already approved, so it was not changed."
        : "",
      prescription.kept.length > 0
        ? `${prescription.kept.join(", ")} stays on the prescription, because details were entered there.`
        : "",
    ].filter(Boolean);
    const desk = deskName(alertedRole);
    const sent =
      alertedRole === null
        ? "The tests are saved."
        : added.length > 0
          ? `${added.length} test${added.length === 1 ? "" : "s"} sent to ${desk}.`
          : `The change in tests was sent to ${desk}.`;
    return { level: notes.length > 0 ? "warning" : "success", message: [sent, ...notes].join(" ") };
  }

  private static async syncPrescription(
    tx: Tx,
    scope: { organizationId: string; appointmentId: string; userId: string },
    added: TestOrderEntity[],
    removed: string[]
  ): Promise<PrescriptionResult> {
    const kept = new Set<string>();
    const { state } = await editOpenPrescription(tx, scope, (items) => {
      const result = applyTestsToCare(
        items,
        added.map((order) => ({ itemType: "test", therapyName: order.testName })),
        removed
      );
      result.kept.forEach((name) => kept.add(name));
      return result;
    });
    return { state, kept: [...kept] };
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
