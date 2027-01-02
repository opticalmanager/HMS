import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { appointments } from "@/db/schema/appointments";
import { staffNotifications } from "@/db/schema/notifications";
import { prescriptions } from "@/db/schema/prescriptions";
import { getEffectiveBranchScope, getStaffAccessContext } from "@/lib/auth-guard";
import type { ClinicRole } from "@/lib/auth-permissions";
import type { NotificationTherapy, NotificationVisit } from "@/lib/notifications/presentation";
import { TestOrderService } from "@/services/domain/test-order-service";
import { TherapyOrderService } from "@/services/domain/therapy-order-service";

/** Someone who can open none of these has no reason to see what was prescribed. */
const CARE_PAGES = ["appointments", "opd", "patients"];

export interface InboxViewer {
  clinicId: string;
  userId: string;
  role: ClinicRole;
}

export class StaffNotificationService {
  static async listInbox(
    viewer: InboxViewer,
    { filter, limit }: { filter: string; limit: number }
  ) {
    const own = and(
      eq(staffNotifications.organizationId, viewer.clinicId),
      eq(staffNotifications.recipientUserId, viewer.userId)
    );
    const listCondition =
      filter === "unread"
        ? and(own, eq(staffNotifications.isRead, false))
        : filter === "pending"
          ? and(own, eq(staffNotifications.isActioned, false))
          : own;

    const [rows, unread] = await Promise.all([
      db
        .select()
        .from(staffNotifications)
        .where(listCondition)
        .orderBy(desc(staffNotifications.createdAt))
        .limit(limit),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(staffNotifications)
        .where(and(own, eq(staffNotifications.isRead, false))),
    ]);

    const appointmentIds = [...new Set(rows.flatMap((row) => row.appointmentId ?? []))];
    const [withTests, visits] = await Promise.all([
      TestOrderService.withTestStatus(viewer.clinicId, rows).then((enriched) =>
        TherapyOrderService.withTherapyStatus(viewer.clinicId, enriched)
      ),
      this.findVisits(viewer, appointmentIds),
    ]);

    return {
      unreadCount: unread[0]?.count ?? 0,
      notifications: withTests.map((row) => {
        const visit = row.appointmentId ? visits.get(row.appointmentId) : undefined;
        return visit ? { ...row, visit } : row;
      }),
    };
  }

  /**
   * The doctor and the prescribed therapies of each visit, within the viewer's branches.
   * Reads the newest prescription, which may still be an unsigned draft.
   */
  private static async findVisits(
    viewer: InboxViewer,
    appointmentIds: string[]
  ): Promise<Map<string, NotificationVisit>> {
    const result = new Map<string, NotificationVisit>();
    if (appointmentIds.length === 0) return result;

    const [scope, access] = await Promise.all([
      getEffectiveBranchScope(viewer.clinicId, viewer.userId, viewer.role),
      getStaffAccessContext(viewer.clinicId, viewer.userId, viewer.role),
    ]);
    if (!CARE_PAGES.some((page) => access.allowedPages.includes(page))) return result;
    const inScope = (branchId: string | null) =>
      !scope.isRestricted || (branchId !== null && scope.allowedBranchIds.includes(branchId));

    const [visitRows, rxRows] = await Promise.all([
      db
        .select({
          id: appointments.id,
          branchId: appointments.branchId,
          doctorId: appointments.doctorId,
        })
        .from(appointments)
        .where(
          and(
            eq(appointments.organizationId, viewer.clinicId),
            inArray(appointments.id, appointmentIds)
          )
        ),
      db
        .select({
          appointmentId: prescriptions.appointmentId,
          status: prescriptions.status,
          therapies: prescriptions.therapiesJson,
        })
        .from(prescriptions)
        .where(
          and(
            eq(prescriptions.organizationId, viewer.clinicId),
            inArray(prescriptions.appointmentId, appointmentIds)
          )
        )
        .orderBy(desc(prescriptions.createdAt)),
    ]);

    for (const visit of visitRows) {
      if (!inScope(visit.branchId)) continue;
      const rx = rxRows.find((row) => row.appointmentId === visit.id);
      const therapies: NotificationTherapy[] = (rx?.therapies ?? [])
        .filter((item) => item.itemType !== "test" && item.therapyName?.trim())
        .map((item) => ({
          name: item.therapyName,
          frequency: item.frequency || null,
          duration: item.duration || null,
        }));
      result.set(visit.id, {
        doctorId: visit.doctorId,
        therapies,
        isPrescriptionSigned: rx?.status === "APPROVED",
      });
    }
    return result;
  }
}
