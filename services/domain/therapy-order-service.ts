import "server-only";
import { and, desc, eq, gte, inArray, ne, notInArray, sql } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { appointments } from "@/db/schema/appointments";
import { auditLogs } from "@/db/schema/audit";
import { invoices } from "@/db/schema/billing";
import { carePlans, type CarePlanEntity } from "@/db/schema/care-plans";
import { staffNotifications, type StaffNotificationEntity } from "@/db/schema/notifications";
import { testKey, type TestOrderOutcome } from "@/lib/opd/test-orders";
import {
  THERAPY_ORDER_NOTIFICATION,
  applyPlanToCare,
  describeTherapyChanges,
  isTherapyOrderDone,
  isTherapyOrderNotification,
  parseSessionCount,
  planTherapyChanges,
  plannedItems,
  type PlanTherapy,
  type TherapyOrderView,
} from "@/lib/opd/therapy-plan";
import { publishStaffNotification } from "@/lib/realtime/notification-bus";
import {
  alertFrontDesk,
  deskName,
  deskWarning,
  editOpenPrescription,
  findGeneralForm,
  findVisit,
  isOldVisit,
  type OrderActor,
  type Tx,
} from "@/services/domain/visit-orders";

/** Reception is not offered therapies that were prescribed longer ago than this. */
const OFFERED_DAYS = 120;

/** A therapy was billed or booked already, or the doctor took it back. */
export class TherapyOrderError extends Error {
  status = 409;
  constructor(
    message: string,
    public readonly code: "THERAPY_NOT_BILLABLE" | "THERAPY_NOT_BOOKABLE"
  ) {
    super(message);
    this.name = "TherapyOrderError";
  }
}

const isWithdrawn = (plan: Pick<CarePlanEntity, "therapiesJson">) =>
  plan.therapiesJson.length > 0 &&
  plan.therapiesJson.every((therapy: PlanTherapy) => Boolean(therapy.withdrawnAt));

function toView(plan: CarePlanEntity, booked: number, invoiceStatus: string | null): TherapyOrderView {
  const therapies = plan.therapiesJson as PlanTherapy[];
  const setting: "clinic" | "tele" = therapies.some((t) => t.setting === "tele")
    ? "tele"
    : "clinic";
  return {
    id: plan.id,
    name: plan.planName,
    setting,
    details: therapies
      .map((therapy) =>
        [therapy.frequency, therapy.duration, therapy.instructions].filter(Boolean).join(" · ")
      )
      .filter(Boolean)
      .join("; "),
    // Booking raises the total of the plan, so the doctor's own number comes first.
    sessions: Math.max(0, ...therapies.map((t) => parseSessionCount(t.duration))) || plan.totalSessions,
    booked,
    isBilled: plan.invoiceId !== null && invoiceStatus !== "VOID",
    isWithdrawn: isWithdrawn(plan),
    isOpen: plan.status === "DRAFT" || plan.status === "ACTIVE",
  };
}

/**
 * Therapies from the Plan & Management rows of the General OPD form. Each one done in the clinic
 * is a draft therapy plan (`care_plans`), which reception bills and books.
 */
export class TherapyOrderService {
  /** Call after Save or Finalize, never after an autosave. Never throws. */
  static async syncAfterSave(
    organizationId: string,
    appointmentId: string | null,
    actor: OrderActor
  ): Promise<TestOrderOutcome | null> {
    if (!appointmentId) return null;
    try {
      return await this.syncAppointment(organizationId, appointmentId, actor);
    } catch (error) {
      console.error("[THERAPY_ORDER_SYNC_FAILED]", {
        organizationId,
        appointmentId,
        error: error instanceof Error ? error.name : "unknown",
      });
      return {
        level: "warning",
        message:
          "The form is saved, but its therapies could not be sent to reception. Save again to retry.",
      };
    }
  }

  /** Brings therapy plans, prescription and alerts in line with the saved General OPD form. */
  static async syncAppointment(
    organizationId: string,
    appointmentId: string,
    actor: OrderActor
  ): Promise<TestOrderOutcome | null> {
    const done = await db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${`therapy-orders:${appointmentId}`}))`
      );
      const form = await findGeneralForm(tx, organizationId, appointmentId);
      const visit = form && (await findVisit(tx, organizationId, appointmentId));
      if (!form || !visit) return null;

      const plans = await tx
        .select()
        .from(carePlans)
        .where(
          and(
            eq(carePlans.organizationId, organizationId),
            eq(carePlans.opdConsultationId, form.id)
          )
        )
        .for("update");
      if (plans.length === 0 && isOldVisit(visit.appointmentDate)) return null;

      const wanted = plannedItems(form.workupDataJson);
      const booked = await this.countBooked(tx, organizationId, plans.map((plan) => plan.id));
      const known = plans.map((plan) => ({
        id: plan.id,
        therapies: plan.therapiesJson as PlanTherapy[],
        isStarted:
          plan.invoiceId !== null ||
          (booked.get(plan.id) ?? 0) > 0 ||
          (plan.status !== "DRAFT" && plan.status !== "CANCELLED"),
      }));
      const now = new Date();
      const changes = planTherapyChanges(
        known,
        wanted,
        now
      );

      const doctorId = form.doctorRecordId ?? visit.doctorId;
      const created =
        changes.create.length > 0
          ? await tx
              .insert(carePlans)
              .values(
                changes.create.map((item) => ({
                  organizationId,
                  branchId: visit.branchId,
                  patientId: visit.patientId,
                  doctorId,
                  department: visit.department,
                  planName: item.therapyName,
                  status: "DRAFT" as const,
                  totalSessions: item.sessions,
                  source: "OPD_CONSULTATION" as const,
                  opdConsultationId: form.id,
                  therapiesJson: [
                    {
                      setting: item.setting,
                      therapyName: item.therapyName,
                      frequency: item.frequency,
                      duration: item.duration,
                      instructions: item.instructions,
                      fromOpd: true,
                    },
                  ],
                  createdByUserId: actor.id,
                  createdAt: now,
                  updatedAt: now,
                }))
              )
              .returning({ id: carePlans.id })
          : [];
      for (const { plan, therapies } of changes.update) {
        const isGone = therapies.every((therapy) => therapy.withdrawnAt);
        await tx
          .update(carePlans)
          .set({
            therapiesJson: therapies,
            updatedAt: now,
            // What is billed or booked stays as it is until a person has dealt with it.
            ...(plan.isStarted
              ? {}
              : {
                  status: isGone ? ("CANCELLED" as const) : ("DRAFT" as const),
                  totalSessions: Math.max(
                    0,
                    ...therapies.map((therapy) => parseSessionCount(therapy.duration))
                  ),
                }),
          })
          .where(and(eq(carePlans.organizationId, organizationId), eq(carePlans.id, plan.id)));
      }

      const prescription = await editOpenPrescription(
        tx,
        { organizationId, appointmentId, userId: actor.id },
        (items) => applyPlanToCare(items, wanted)
      );
      const onApproved = new Set(
        prescription.approvedItems.map((item) => testKey(item.therapyName))
      );
      const missing =
        prescription.state === "approved"
          ? wanted.map((item) => item.therapyName).filter((name) => !onApproved.has(testKey(name)))
          : [];

      const hasNews =
        changes.added.length + changes.removed.length + changes.changed.length > 0;
      let desk: Awaited<ReturnType<typeof alertFrontDesk>> | null = null;
      if (hasNews) {
        desk = await alertFrontDesk(tx, {
          organizationId,
          appointmentId,
          visit,
          doctorId,
          actor,
          message: describeTherapyChanges(changes, plans.length === 0),
          sourcePage: "Therapy Order",
          // Reception puts the tests of the visit on the same bill.
          billParams: { therapies: "1", tests: "1" },
          metadata: {
            kind: THERAPY_ORDER_NOTIFICATION,
            carePlanIds: [...created.map((plan) => plan.id), ...changes.update.map((u) => u.plan.id)],
          },
        });
      }
      if (hasNews || changes.update.length > 0) {
        await tx.insert(auditLogs).values({
          organizationId,
          branchId: visit.branchId,
          actorUserId: actor.id,
          userEmail: actor.email,
          userRole: actor.role,
          action: "THERAPY_ORDERS_CHANGED",
          module: "opd",
          entityType: "appointment",
          entityId: appointmentId,
          newData: {
            added: changes.added,
            removed: changes.removed.map((item) => item.name),
            changed: changes.changed,
            alerted: desk?.alerts.length ?? 0,
          },
        });
        await this.refreshAlerts(tx, organizationId, [appointmentId]);
      }
      return { desk, changes, prescription, missing };
    });

    if (!done) return null;
    const { desk, changes, prescription, missing } = done;
    for (const alert of desk?.alerts ?? []) publishStaffNotification(alert);

    const notes = [
      desk ? deskWarning(desk.role) : "",
      missing.length > 0
        ? `The prescription is already approved, so it does not have: ${missing.join(", ")}.`
        : "",
    ].filter(Boolean);
    const count = changes.added.length;
    const sent = desk
      ? desk.role === null
        ? "The therapy plan is saved."
        : count > 0
          ? `${count} ${count === 1 ? "therapy" : "therapies"} sent to ${deskName(desk.role)}.`
          : `The change in therapies was sent to ${deskName(desk.role)}.`
      : prescription.state === "updated"
        ? "The plan is on the prescription."
        : "";
    if (!sent && notes.length === 0) return null;
    return {
      level: notes.length > 0 ? "warning" : "success",
      message: [sent, ...notes].filter(Boolean).join(" "),
    };
  }

  private static async countBooked(
    client: Tx | typeof db,
    organizationId: string,
    planIds: string[]
  ): Promise<Map<string, number>> {
    if (planIds.length === 0) return new Map();
    const rows = await client
      .select({ planId: appointments.seriesId, count: sql<number>`count(*)::int` })
      .from(appointments)
      .where(
        and(
          eq(appointments.organizationId, organizationId),
          inArray(appointments.seriesId, planIds),
          notInArray(appointments.status, ["cancelled", "no_show"])
        )
      )
      .groupBy(appointments.seriesId);
    return new Map(rows.map((row) => [row.planId as string, row.count]));
  }

  private static async view(
    client: Tx | typeof db,
    organizationId: string,
    where: ReturnType<typeof and>
  ) {
    const rows = await client
      .select({ plan: carePlans, invoiceStatus: invoices.status })
      .from(carePlans)
      .leftJoin(
        invoices,
        and(eq(invoices.id, carePlans.invoiceId), eq(invoices.organizationId, organizationId))
      )
      .where(and(eq(carePlans.organizationId, organizationId), where))
      .orderBy(desc(carePlans.createdAt), carePlans.planName);
    const booked = await this.countBooked(client, organizationId, rows.map(({ plan }) => plan.id));
    return rows.map(({ plan, invoiceStatus }) => ({
      ...toView(plan, booked.get(plan.id) ?? 0, invoiceStatus),
      prescribedOn: plan.createdAt.toISOString(),
    }));
  }

  /** Prescribed therapies of a visit or a patient that the doctor still wants. */
  static async list(
    organizationId: string,
    of: { appointmentId: string } | { patientId: string },
    branchLimit: string[] | null
  ): Promise<{ orders: Array<TherapyOrderView & { prescribedOn: string }>; isVisitBilled: boolean }> {
    const nothing = { orders: [], isVisitBilled: false };
    if (branchLimit?.length === 0) return nothing;
    const inBranches = branchLimit ? inArray(carePlans.branchId, branchLimit) : undefined;

    if ("patientId" in of) {
      const orders = await this.view(
        db,
        organizationId,
        and(
          eq(carePlans.patientId, of.patientId),
          eq(carePlans.source, "OPD_CONSULTATION"),
          gte(carePlans.createdAt, new Date(Date.now() - OFFERED_DAYS * 86_400_000)),
          inBranches
        )
      );
      return { orders: orders.filter((order) => !order.isWithdrawn), isVisitBilled: false };
    }

    const form = await findGeneralForm(db, organizationId, of.appointmentId);
    if (!form) return nothing;
    const [orders, bills] = await Promise.all([
      this.view(db, organizationId, and(eq(carePlans.opdConsultationId, form.id), inBranches)),
      db
        .select({ id: invoices.id })
        .from(invoices)
        .where(
          and(
            eq(invoices.organizationId, organizationId),
            eq(invoices.appointmentId, of.appointmentId),
            inArray(invoices.status, ["ISSUED", "PAID"])
          )
        )
        .limit(1),
    ]);
    return {
      orders: orders.filter((order) => !order.isWithdrawn),
      isVisitBilled: bills.length > 0,
    };
  }

  /** Adds to each therapy notification what has become of its therapies since. */
  static async withTherapyStatus<T extends StaffNotificationEntity>(
    organizationId: string,
    rows: T[]
  ): Promise<Array<T & { therapyOrders?: TherapyOrderView[] }>> {
    const idsOf = (row: T) =>
      isTherapyOrderNotification(row.metadataJson) ? (row.metadataJson?.carePlanIds ?? []) : [];
    const ids = [...new Set(rows.flatMap(idsOf))];
    if (ids.length === 0) return rows;
    const byId = new Map(
      (await this.view(db, organizationId, inArray(carePlans.id, ids))).map((order) => [
        order.id,
        order,
      ])
    );
    return rows.map((row) =>
      isTherapyOrderNotification(row.metadataJson)
        ? { ...row, therapyOrders: idsOf(row).flatMap((id) => byId.get(id) ?? []) }
        : row
    );
  }

  /** Rejects a bill with a therapy that is billed already, was taken back, or is someone else's. */
  static async assertBillable(
    organizationId: string,
    patientId: string,
    planIds: string[],
    client: Tx | typeof db = db
  ): Promise<void> {
    if (planIds.length === 0) return;
    const orders = await this.view(
      client,
      organizationId,
      and(eq(carePlans.patientId, patientId), inArray(carePlans.id, planIds))
    );
    const fail = (message: string) => {
      throw new TherapyOrderError(message, "THERAPY_NOT_BILLABLE");
    };
    const names = (list: TherapyOrderView[]) => list.map((order) => order.name).join(", ");
    const billed = orders.filter((order) => order.isBilled);
    if (billed.length > 0) fail(`Already on another bill: ${names(billed)}. Remove it from this bill.`);
    const gone = orders.filter((order) => order.isWithdrawn);
    if (gone.length > 0) {
      fail(`The doctor no longer asks for: ${names(gone)}. Remove it from this bill.`);
    }
    if (orders.length !== planIds.length) fail("A therapy on this bill does not belong to this patient.");
  }

  /** Runs in the transaction that issues the bill, so that a therapy is never billed twice. */
  static async markBilled(
    tx: Tx,
    bill: { organizationId: string; patientId: string; invoiceId: string },
    plans: Map<string, number>
  ): Promise<void> {
    if (plans.size === 0) return;
    const ids = [...plans.keys()];
    // Locks the plans, so that a second bill for them waits here and is then refused.
    const rows = await tx
      .select({ id: carePlans.id, invoiceId: carePlans.invoiceId })
      .from(carePlans)
      .where(and(eq(carePlans.organizationId, bill.organizationId), inArray(carePlans.id, ids)))
      .for("update");
    const own = new Set(rows.filter((r) => r.invoiceId === bill.invoiceId).map((r) => r.id));
    await this.assertBillable(
      bill.organizationId,
      bill.patientId,
      ids.filter((id) => !own.has(id)),
      tx
    );
    for (const [id, total] of plans) {
      await tx
        .update(carePlans)
        .set({
          invoiceId: bill.invoiceId,
          billingStatus: "INVOICED",
          packagePrice: total.toFixed(2),
          updatedAt: new Date(),
        })
        .where(and(eq(carePlans.organizationId, bill.organizationId), eq(carePlans.id, id)));
    }
    await this.refreshPlans(tx, bill.organizationId, ids);
  }

  /** A cancelled bill frees its therapies, so that they can be billed again. */
  static async releaseFromBill(tx: Tx, organizationId: string, invoiceId: string): Promise<void> {
    const freed = await tx
      .update(carePlans)
      .set({ invoiceId: null, billingStatus: "NOT_BILLED", updatedAt: new Date() })
      .where(and(eq(carePlans.organizationId, organizationId), eq(carePlans.invoiceId, invoiceId)))
      .returning({ id: carePlans.id });
    await this.refreshPlans(
      tx,
      organizationId,
      freed.map((plan) => plan.id),
      true
    );
  }

  /**
   * Locks the plan that new sessions are booked for. The plan must belong to the patient and to
   * a branch this person may open.
   */
  static async lockForBooking(
    tx: Tx,
    organizationId: string,
    planId: string,
    patientId: string,
    branchLimit: string[] | null
  ): Promise<{ plan: CarePlanEntity; booked: number; lastSession: number }> {
    const [plan] = await tx
      .select()
      .from(carePlans)
      .where(
        and(
          eq(carePlans.organizationId, organizationId),
          eq(carePlans.id, planId),
          eq(carePlans.patientId, patientId)
        )
      )
      .for("update")
      .limit(1);
    if (!plan || (branchLimit && (!plan.branchId || !branchLimit.includes(plan.branchId)))) {
      throw new TherapyOrderError(
        "This therapy plan does not belong to this patient.",
        "THERAPY_NOT_BOOKABLE"
      );
    }
    if (isWithdrawn(plan)) {
      throw new TherapyOrderError(
        `The doctor no longer asks for ${plan.planName}.`,
        "THERAPY_NOT_BOOKABLE"
      );
    }
    const [last] = await tx
      .select({ number: sql<number>`COALESCE(MAX(${appointments.sessionNumber}), 0)::int` })
      .from(appointments)
      .where(
        and(eq(appointments.organizationId, organizationId), eq(appointments.seriesId, planId))
      );
    const booked = await this.countBooked(tx, organizationId, [planId]);
    return { plan, booked: booked.get(planId) ?? 0, lastSession: last?.number ?? 0 };
  }

  /** Closes the alerts of the visits that these plans came from, if nothing is left to do. */
  static async refreshPlans(
    tx: Tx,
    organizationId: string,
    planIds: string[],
    reopen = false
  ): Promise<void> {
    if (planIds.length === 0) return;
    const alerts = await tx
      .selectDistinct({ appointmentId: staffNotifications.appointmentId })
      .from(staffNotifications)
      .where(
        and(
          eq(staffNotifications.organizationId, organizationId),
          eq(sql`${staffNotifications.metadataJson}->>'kind'`, THERAPY_ORDER_NOTIFICATION),
          sql`jsonb_exists_any(${staffNotifications.metadataJson}->'carePlanIds', ARRAY[${sql.join(
            planIds.map((id) => sql`${id}`),
            sql`, `
          )}]::text[])`
        )
      );
    await this.refreshAlerts(
      tx,
      organizationId,
      alerts.flatMap((alert) => alert.appointmentId ?? []),
      reopen
    );
  }

  /** Alerts are done for everyone once every therapy is billed and booked, or taken back. */
  private static async refreshAlerts(
    tx: Tx,
    organizationId: string,
    appointmentIds: string[],
    /** Opens them again. Left out, an alert that someone marked as done stays done. */
    reopen = false
  ): Promise<void> {
    for (const appointmentId of new Set(appointmentIds)) {
      const form = await findGeneralForm(tx, organizationId, appointmentId);
      if (!form) continue;
      const orders = await this.view(tx, organizationId, eq(carePlans.opdConsultationId, form.id));
      const isDone = orders.every(isTherapyOrderDone);
      if (!isDone && !reopen) continue;
      await tx
        .update(staffNotifications)
        .set({ isActioned: isDone, actionedAt: isDone ? new Date() : null })
        .where(
          and(
            eq(staffNotifications.organizationId, organizationId),
            eq(staffNotifications.appointmentId, appointmentId),
            ne(staffNotifications.isActioned, isDone),
            eq(sql`${staffNotifications.metadataJson}->>'kind'`, THERAPY_ORDER_NOTIFICATION)
          )
        );
    }
  }
}
