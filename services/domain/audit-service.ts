import "server-only";
import { and, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { auditDetails, type AuditEntry } from "@/lib/audit-log";
import { appointments } from "@/db/schema/appointments";
import { auditLogs } from "@/db/schema/audit";
import { user } from "@/db/schema/auth";
import { invoices } from "@/db/schema/billing";
import { branches } from "@/db/schema/branches";
import { patients } from "@/db/schema/patients";
import { prescriptions } from "@/db/schema/prescriptions";
import { ClinicService } from "@/services/domain/clinic-service";

const PAGE_SIZE = 50;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AuditActor {
  id: string;
  email: string;
  role: string;
}

export interface AuditRecord {
  organizationId: string;
  branchId?: string | null;
  actor: AuditActor;
  action: string;
  module: string;
  entityType: string;
  entityId: string;
  oldData?: Record<string, unknown>;
  newData?: Record<string, unknown>;
}

export interface AuditFilters {
  from: string;
  to: string;
  module?: string | null;
  search?: string | null;
  page: number;
  /** Branches to show, or null for the whole clinic. */
  branchIds: string[] | null;
  /** Adds changes that belong to no branch, such as staff access. */
  withoutBranch: boolean;
}

export class AuditService {
  /**
   * Notes a change that has already been saved. A failure here must not turn a finished
   * payment or prescription into an error, so it is logged and not thrown.
   */
  static async record(entry: AuditRecord): Promise<void> {
    try {
      await db.insert(auditLogs).values({
        organizationId: entry.organizationId,
        branchId: entry.branchId ?? null,
        actorUserId: entry.actor.id,
        userEmail: entry.actor.email,
        userRole: entry.actor.role,
        action: entry.action,
        module: entry.module,
        entityType: entry.entityType,
        entityId: entry.entityId,
        oldData: entry.oldData ?? null,
        newData: entry.newData ?? null,
      });
    } catch {
      console.error("[audit] could not note a change", { action: entry.action });
    }
  }

  static async list(
    organizationId: string,
    filters: AuditFilters
  ): Promise<{ entries: AuditEntry[]; hasMore: boolean }> {
    if (filters.branchIds?.length === 0) return { entries: [], hasMore: false };
    const { timezone } = await ClinicService.getClinicProfile(organizationId);

    const conditions = [
      eq(auditLogs.organizationId, organizationId),
      sql`${auditLogs.timestamp} >= (${filters.from}::date)::timestamp AT TIME ZONE ${timezone}`,
      sql`${auditLogs.timestamp} < (${filters.to}::date + 1)::timestamp AT TIME ZONE ${timezone}`,
    ];
    if (filters.branchIds) {
      const inBranches = inArray(auditLogs.branchId, filters.branchIds);
      conditions.push(
        filters.withoutBranch ? or(inBranches, isNull(auditLogs.branchId))! : inBranches
      );
    }
    if (filters.module) conditions.push(eq(auditLogs.module, filters.module));
    if (filters.search) {
      const pattern = `%${filters.search.replace(/[\\%_]/g, "\\$&")}%`;
      const action = `%${filters.search.trim().replace(/[\\%]/g, "\\$&").replace(/\s+/g, "%")}%`;
      conditions.push(
        or(ilike(user.name, pattern), ilike(auditLogs.userEmail, pattern), ilike(auditLogs.action, action))!
      );
    }

    const rows = await db
      .select({ log: auditLogs, actorName: user.name, branchName: branches.name })
      .from(auditLogs)
      .leftJoin(user, eq(user.id, auditLogs.actorUserId))
      .leftJoin(
        branches,
        and(eq(branches.id, auditLogs.branchId), eq(branches.organizationId, organizationId))
      )
      .where(and(...conditions))
      .orderBy(desc(auditLogs.timestamp))
      .limit(PAGE_SIZE + 1)
      .offset((filters.page - 1) * PAGE_SIZE);

    const page = rows.slice(0, PAGE_SIZE);
    const subjects = await this.subjectsOf(
      organizationId,
      page.map(({ log }) => log)
    );
    return {
      hasMore: rows.length > PAGE_SIZE,
      entries: page.map(({ log, actorName, branchName }) => ({
        id: log.id,
        at: log.timestamp.toISOString(),
        actor: actorName || log.userEmail,
        role: log.userRole,
        action: log.action,
        module: log.module,
        subject: subjects.get(log.entityId) ?? "",
        branch: branchName,
        details: auditDetails(log.oldData, log.newData),
      })),
    };
  }

  /** Patient names, bill numbers and staff names for the records on one page. */
  private static async subjectsOf(
    organizationId: string,
    logs: Array<{ entityType: string; entityId: string }>
  ): Promise<Map<string, string>> {
    const idsOf = (type: string) => [
      ...new Set(logs.filter((l) => l.entityType === type && UUID.test(l.entityId)).map((l) => l.entityId)),
    ];
    const ofPatient = eq(patients.organizationId, organizationId);
    const patientIds = idsOf("patient");
    const appointmentIds = idsOf("appointment");
    const prescriptionIds = idsOf("prescription");
    const invoiceIds = idsOf("invoice");
    const staffIds = idsOf("staff");

    const [byPatient, byAppointment, byPrescription, byInvoice, byStaff] = await Promise.all([
      patientIds.length
        ? db
            .select({ id: patients.id, name: patients.fullName })
            .from(patients)
            .where(and(ofPatient, inArray(patients.id, patientIds)))
        : [],
      appointmentIds.length
        ? db
            .select({ id: appointments.id, name: patients.fullName })
            .from(appointments)
            .innerJoin(patients, and(eq(patients.id, appointments.patientId), ofPatient))
            .where(
              and(
                eq(appointments.organizationId, organizationId),
                inArray(appointments.id, appointmentIds)
              )
            )
        : [],
      prescriptionIds.length
        ? db
            .select({ id: prescriptions.id, name: patients.fullName })
            .from(prescriptions)
            .innerJoin(patients, and(eq(patients.id, prescriptions.patientId), ofPatient))
            .where(
              and(
                eq(prescriptions.organizationId, organizationId),
                inArray(prescriptions.id, prescriptionIds)
              )
            )
        : [],
      invoiceIds.length
        ? db
            .select({
              id: invoices.id,
              name: sql<string>`concat_ws(', ', ${invoices.invoiceNumber}, ${patients.fullName})`,
            })
            .from(invoices)
            .leftJoin(patients, and(eq(patients.id, invoices.patientId), ofPatient))
            .where(and(eq(invoices.organizationId, organizationId), inArray(invoices.id, invoiceIds)))
        : [],
      staffIds.length
        ? db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, staffIds))
        : [],
    ]);
    return new Map(
      [...byPatient, ...byAppointment, ...byPrescription, ...byInvoice, ...byStaff].map((row) => [
        row.id,
        row.name,
      ])
    );
  }
}
