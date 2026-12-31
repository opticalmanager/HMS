import "server-only";
import { and, asc, desc, eq, exists, gte, ilike, inArray, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { hasTrigramSearch } from "@/lib/fuzzy-search";
import { appointments } from "@/db/schema/appointments";
import { branches } from "@/db/schema/branches";
import { doctors } from "@/db/schema/doctors";
import { patients } from "@/db/schema/patients";

/** What the person asking may see. Built on the server from their Staff Access. */
export interface EvaLookupScope {
  organizationId: string;
  /** Set for people limited to some branches. An empty list means they see nothing. */
  branchIds?: string[];
  /** True when a branch-limited person may not open patients of other branches either. */
  limitPatients: boolean;
}

export interface EvaPatientRow {
  id: string;
  fullName: string;
  uhid: string;
  phone: string;
  age: number | null;
  gender: string;
}

export type EvaAppointmentStatus = (typeof appointments.$inferSelect)["status"];

export interface EvaAppointmentFilter {
  patientIds?: string[];
  doctorId?: string;
  branchId?: string | null;
  date?: string;
  fromDate?: string;
  toDate?: string;
  statuses?: EvaAppointmentStatus[];
  limit: number;
  order?: "newest" | "soonest";
}

const ACTIVE_STATUSES: EvaAppointmentStatus[] = [
  "pending_approval",
  "scheduled",
  "arrived",
  "in_consultation",
];

/** `%` and `_` in a spoken name are ordinary characters, not wildcards. */
const like = (text: string) => `%${text.replace(/[\\%_]/g, "\\$&")}%`;

const nameWords = (text: string) =>
  text
    .replace(/\b(mr|mrs|ms|master|baby|dr|doctor|shri|smt|patient)\b\.?/gi, " ")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 5);

/** Read-only searches behind EVA's questions. Every query is limited to the clinic and scope. */
export class EvaLookupService {
  private static patientScope(scope: EvaLookupScope): SQL[] {
    const conditions: SQL[] = [
      eq(patients.organizationId, scope.organizationId),
      isNull(patients.mergedIntoPatientId),
    ];
    if (scope.branchIds && scope.limitPatients) {
      conditions.push(
        or(
          inArray(patients.branchId, scope.branchIds),
          exists(
            db
              .select({ one: sql`1` })
              .from(appointments)
              .where(
                and(
                  eq(appointments.organizationId, scope.organizationId),
                  eq(appointments.patientId, patients.id),
                  inArray(appointments.branchId, scope.branchIds)
                )
              )
          )
        )!
      );
    }
    return conditions;
  }

  /** Finds patients by MRD number, phone or spoken name. Close spellings are used last. */
  static async findPatients(
    scope: EvaLookupScope,
    query: string,
    limit = 6
  ): Promise<{ rows: EvaPatientRow[]; approximate: boolean }> {
    const text = query.trim();
    const find = (condition: SQL, order: SQL | typeof patients.fullName = patients.fullName) =>
      db
        .select({
          id: patients.id,
          fullName: patients.fullName,
          uhid: patients.uhid,
          phone: patients.phone,
          age: patients.age,
          gender: patients.gender,
        })
        .from(patients)
        .where(and(...this.patientScope(scope), condition))
        .orderBy(order)
        .limit(limit);

    // A tapped choice reads "Rahul Verma · VE-NOI-26-48219".
    const mrd = text.split("·").pop()!.trim();
    const byMrd = await find(sql`lower(${patients.uhid}) = ${mrd.toLowerCase()}`);
    if (byMrd.length > 0) return { rows: byMrd, approximate: false };

    const digits = text.replace(/\D/g, "");
    if (digits.length >= 4 && /^[\d\s+()-]+$/.test(text)) {
      return {
        rows: await find(ilike(patients.phone, like(digits.slice(-10)))),
        approximate: false,
      };
    }

    const words = nameWords(text);
    if (words.length === 0) return { rows: [], approximate: false };
    const byName = await find(and(...words.map((w) => ilike(patients.fullName, like(w))))!);
    if (byName.length > 0) return { rows: byName, approximate: false };

    if (!(await hasTrigramSearch())) {
      // The database cannot compare spellings, so offer patients who share the first name.
      return { rows: await find(ilike(patients.fullName, like(words[0]))), approximate: true };
    }
    const name = words.join(" ");
    return {
      rows: await find(
        sql`word_similarity(${name}, ${patients.fullName}) > 0.45`,
        sql`word_similarity(${name}, ${patients.fullName}) desc`
      ),
      approximate: true,
    };
  }

  static async findDoctors(organizationId: string, name?: string) {
    const words = nameWords(name ?? "");
    return db
      .select({
        id: doctors.id,
        fullName: doctors.fullName,
        specialty: doctors.specialty,
        isActive: doctors.isActive,
      })
      .from(doctors)
      .where(
        and(
          eq(doctors.organizationId, organizationId),
          ...words.map((w) => ilike(doctors.fullName, like(w)))
        )
      )
      .orderBy(doctors.fullName)
      .limit(100);
  }

  static async listAppointments(scope: EvaLookupScope, filter: EvaAppointmentFilter) {
    const conditions: SQL[] = [eq(appointments.organizationId, scope.organizationId)];
    if (scope.branchIds) conditions.push(inArray(appointments.branchId, scope.branchIds));
    if (filter.branchId) conditions.push(eq(appointments.branchId, filter.branchId));
    if (filter.patientIds) conditions.push(inArray(appointments.patientId, filter.patientIds));
    if (filter.doctorId) conditions.push(eq(appointments.doctorId, filter.doctorId));
    if (filter.date) conditions.push(eq(appointments.appointmentDate, filter.date));
    if (filter.fromDate) conditions.push(gte(appointments.appointmentDate, filter.fromDate));
    if (filter.toDate) conditions.push(lte(appointments.appointmentDate, filter.toDate));
    if (filter.statuses) conditions.push(inArray(appointments.status, filter.statuses));
    const direction = filter.order === "soonest" ? asc : desc;
    return db
      .select({
        id: appointments.id,
        tokenNumber: appointments.tokenNumber,
        appointmentDate: appointments.appointmentDate,
        timeSlot: appointments.timeSlot,
        status: appointments.status,
        visitType: appointments.visitType,
        chiefComplaints: appointments.chiefComplaints,
        patientId: appointments.patientId,
        patientName: patients.fullName,
        patientUhid: patients.uhid,
        doctorId: appointments.doctorId,
        doctorName: doctors.fullName,
        branchName: branches.name,
      })
      .from(appointments)
      .leftJoin(patients, eq(appointments.patientId, patients.id))
      .leftJoin(doctors, eq(appointments.doctorId, doctors.id))
      .leftJoin(branches, eq(appointments.branchId, branches.id))
      .where(and(...conditions))
      .orderBy(
        direction(appointments.appointmentDate),
        filter.order === "soonest" ? asc(appointments.timeSlot) : asc(appointments.tokenNumber)
      )
      .limit(filter.limit);
  }

  /** Patient and doctor names of the days around today. */
  static async listNamesAroundToday(
    scope: EvaLookupScope,
    branchId: string | null
  ): Promise<{ doctors: string[]; patients: string[] }> {
    const day = (offset: number) =>
      new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
    const rows = await this.listAppointments(scope, {
      branchId,
      fromDate: day(-1),
      toDate: day(7),
      limit: 120,
      order: "soonest",
    });
    const unique = (names: Array<string | null>) =>
      Array.from(new Set(names.filter((n): n is string => !!n)));
    return {
      doctors: unique(rows.map((r) => r.doctorName)),
      patients: unique(rows.map((r) => r.patientName)),
    };
  }

  /** Visits of one patient that can still be changed, soonest first. */
  static async listOpenAppointments(scope: EvaLookupScope, patientId: string, today: string) {
    return this.listAppointments(scope, {
      patientIds: [patientId],
      fromDate: today,
      statuses: ACTIVE_STATUSES,
      limit: 6,
      order: "soonest",
    });
  }

  static async getAppointment(scope: EvaLookupScope, appointmentId: string) {
    const conditions: SQL[] = [
      eq(appointments.organizationId, scope.organizationId),
      eq(appointments.id, appointmentId),
    ];
    if (scope.branchIds) conditions.push(inArray(appointments.branchId, scope.branchIds));
    const [row] = await db
      .select({
        id: appointments.id,
        appointmentDate: appointments.appointmentDate,
        timeSlot: appointments.timeSlot,
        status: appointments.status,
        patientName: patients.fullName,
        doctorId: appointments.doctorId,
        doctorName: doctors.fullName,
      })
      .from(appointments)
      .leftJoin(patients, eq(appointments.patientId, patients.id))
      .leftJoin(doctors, eq(appointments.doctorId, doctors.id))
      .where(and(...conditions))
      .limit(1);
    return row ?? null;
  }
}
