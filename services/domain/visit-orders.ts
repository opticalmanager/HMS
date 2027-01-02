import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { db } from "@/lib/drizzle";
import { appointments } from "@/db/schema/appointments";
import { member } from "@/db/schema/auth";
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
import { pickTestOrderRecipients, type AlertRecipients } from "@/lib/opd/test-orders";
import { getDefaultAccessForRole, resolveEffectiveAllowedPages } from "@/lib/staff-access";
import { emptyRxDraft, type RxDraftContent } from "@/lib/validations/rx-draft";

/** What test orders and therapy orders of a visit have in common. */

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface OrderActor {
  id: string;
  name?: string | null;
  email: string;
  role: string;
}

/** Correcting the record of an old visit must not send its orders to reception. */
const OLDEST_VISIT_DAYS = 7;

export const isOldVisit = (appointmentDate: string) =>
  Date.now() - Date.parse(appointmentDate) > (OLDEST_VISIT_DAYS + 1) * 86_400_000;

export async function findGeneralForm(
  client: Tx | typeof db,
  organizationId: string,
  appointmentId: string
) {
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

export async function findVisit(tx: Tx, organizationId: string, appointmentId: string) {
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
    .where(and(eq(appointments.organizationId, organizationId), eq(appointments.id, appointmentId)))
    .limit(1);
  return visit ?? null;
}

export type OrderVisit = NonNullable<Awaited<ReturnType<typeof findVisit>>>;

async function findRecipients(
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

/** Writes one alert for each person at the front desk. Publish them after the commit. */
export async function alertFrontDesk(
  tx: Tx,
  order: {
    organizationId: string;
    appointmentId: string;
    visit: OrderVisit;
    doctorId: string | null;
    actor: OrderActor;
    message: string;
    sourcePage: string;
    /** Added to the link to the bill. */
    billParams: Record<string, string>;
    metadata: StaffNotificationMetadata;
  }
): Promise<{ alerts: StaffNotificationEntity[]; role: string | null }> {
  const { organizationId, appointmentId, visit, doctorId, actor } = order;
  let doctorName: string | null = null;
  if (doctorId) {
    const [doctor] = await tx
      .select({ fullName: doctors.fullName })
      .from(doctors)
      .where(and(eq(doctors.organizationId, organizationId), eq(doctors.id, doctorId)))
      .limit(1);
    doctorName = doctor?.fullName ?? null;
  }
  const { userIds, role } = await findRecipients(tx, organizationId, visit.branchId);
  if (userIds.length === 0) return { alerts: [], role };
  const alerts = await tx
    .insert(staffNotifications)
    .values(
      userIds.map((recipientUserId) => ({
        organizationId,
        recipientUserId,
        senderUserId: actor.id,
        senderName: actor.name || doctorName || "Clinic Staff",
        senderRole: actor.role,
        message: order.message,
        sourcePage: order.sourcePage,
        sourcePath: `/billing?${new URLSearchParams({
          patientId: visit.patientId,
          appointmentId,
          ...(doctorId ? { doctorId } : {}),
          ...order.billParams,
        })}`,
        patientId: visit.patientId,
        patientName: visit.patientName,
        patientUhid: visit.patientUhid,
        patientPhone: visit.patientPhone,
        appointmentId,
        branchId: visit.branchId,
        metadataJson: {
          ...order.metadata,
          doctorName,
          department: visit.department,
          tokenNumber: visit.tokenNumber,
          appointmentDate: visit.appointmentDate,
          timeSlot: visit.timeSlot,
        },
        createdAt: new Date(),
      }))
    )
    .returning();
  return { alerts, role };
}

/** Who was told, for the message to the doctor. */
export const deskName = (role: string | null) =>
  role === "owner" ? "the clinic owner" : role === "branch_incharge" ? "the branch in-charge" : "reception";

/** Said to the doctor when the alert did not reach a receptionist. */
export const deskWarning = (role: string | null) =>
  role === null
    ? "Nobody was alerted, because no receptionist is assigned to this branch in Staff Access."
    : role !== "receptionist"
      ? "No receptionist is assigned to this branch in Staff Access."
      : "";

export type PrescriptionState = "updated" | "approved" | "unchanged";

/**
 * Changes the tests and therapies of the prescription that is still being written. An approved
 * one is never touched: its items are returned, so that the doctor can be told what is missing.
 */
export async function editOpenPrescription(
  tx: Tx,
  scope: { organizationId: string; appointmentId: string; userId: string },
  edit: (items: PrescriptionTherapyItem[]) => { items: PrescriptionTherapyItem[]; changed: boolean }
): Promise<{ state: PrescriptionState; approvedItems: PrescriptionTherapyItem[] }> {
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
  const now = new Date();
  const toDraftItems = (items: PrescriptionTherapyItem[]): RxDraftContent["therapies"] =>
    items.map((item) => ({
      id: crypto.randomUUID(),
      ...item,
      frequency: item.frequency ?? "",
      duration: item.duration ?? "",
      instructions: item.instructions ?? "",
    }));
  let isChanged = false;

  if (draft) {
    const content = draft.draftJson as unknown as RxDraftContent;
    const result = edit(content.therapies ?? []);
    if (result.changed) {
      isChanged = true;
      await tx
        .update(opdRxDrafts)
        .set({
          draftJson: { ...content, therapies: toDraftItems(result.items) },
          updatedByUserId: userId,
          updatedAt: now,
        })
        .where(ownDraft);
    }
  }
  if (open) {
    const result = edit(open.therapiesJson);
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
    if (saved.length > 0) {
      return { state: "approved", approvedItems: saved.flatMap((rx) => rx.therapiesJson ?? []) };
    }
    const result = edit([]);
    if (result.items.length > 0) {
      isChanged = true;
      await tx.insert(opdRxDrafts).values({
        appointmentId,
        organizationId,
        draftJson: emptyRxDraft({
          therapies: toDraftItems(result.items),
        }) as unknown as Record<string, unknown>,
        updatedByUserId: userId,
        updatedAt: now,
      });
    }
  }
  return { state: isChanged ? "updated" : "unchanged", approvedItems: [] };
}
