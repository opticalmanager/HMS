import { NextResponse, type NextRequest } from "next/server";
import { eq, desc, ilike, or, and, isNull, sql, inArray, gte, exists, notExists } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { patients } from "@/db/schema/patients";
import { appointments } from "@/db/schema/appointments";
import { opdConsultations } from "@/db/schema/clinical";
import { prescriptions } from "@/db/schema/prescriptions";
import { invoices } from "@/db/schema/billing";
import { branches } from "@/db/schema/branches";
import { requireApiAccess, handleAuthError, getStaffAccessContext } from "@/lib/auth-guard";
import { patientIntakeSchema } from "@/lib/validations/intake-waitlist";
import { PatientDomainService, PatientDomainError } from "@/services/domain/patient-service";

function buildBranchMatchCondition(
  clinicId: string,
  branchIds: string[],
  includeUnassigned: boolean
) {
  const matchClauses = [
    inArray(patients.branchId, branchIds),
    exists(
      db
        .select({ id: appointments.id })
        .from(appointments)
        .where(
          and(
            eq(appointments.organizationId, clinicId),
            eq(appointments.patientId, patients.id),
            inArray(appointments.branchId, branchIds)
          )
        )
    ),
    exists(
      db
        .select({ id: opdConsultations.id })
        .from(opdConsultations)
        .where(
          and(
            eq(opdConsultations.organizationId, clinicId),
            eq(opdConsultations.patientId, patients.id),
            inArray(opdConsultations.branchId, branchIds)
          )
        )
    ),
    exists(
      db
        .select({ id: invoices.id })
        .from(invoices)
        .where(
          and(
            eq(invoices.organizationId, clinicId),
            eq(invoices.patientId, patients.id),
            inArray(invoices.branchId, branchIds)
          )
        )
    ),
  ];

  // Only assign branchless patients to the primary branch if they have ZERO activity in any other branch.
  if (includeUnassigned) {
    matchClauses.push(
      and(
        isNull(patients.branchId),
        notExists(
          db
            .select({ id: appointments.id })
            .from(appointments)
            .where(
              and(
                eq(appointments.organizationId, clinicId),
                eq(appointments.patientId, patients.id),
                sql`${appointments.branchId} IS NOT NULL`
              )
            )
        ),
        notExists(
          db
            .select({ id: opdConsultations.id })
            .from(opdConsultations)
            .where(
              and(
                eq(opdConsultations.organizationId, clinicId),
                eq(opdConsultations.patientId, patients.id),
                sql`${opdConsultations.branchId} IS NOT NULL`
              )
            )
        ),
        notExists(
          db
            .select({ id: invoices.id })
            .from(invoices)
            .where(
              and(
                eq(invoices.organizationId, clinicId),
                eq(invoices.patientId, patients.id),
                sql`${invoices.branchId} IS NOT NULL`
              )
            )
        )
      )!
    );
  }

  return or(...matchClauses)!;
}

export async function GET(request: NextRequest) {
  try {
    const { clinicId, role, user } = await requireApiAccess(
      { patient: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );
    const staffAccess = await getStaffAccessContext(clinicId, user.id, role);

    const { searchParams } = new URL(request.url);
    const query = (searchParams.get("query") || searchParams.get("search") || "").trim();
    const rawLimit = Number(searchParams.get("limit"));
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.floor(rawLimit), 200) : 50;
    const compact = searchParams.get("compact") === "true";
    const directory = searchParams.get("directory") === "true";

    const branchId = searchParams.get("branchId") || undefined;
    const gender = searchParams.get("gender") || undefined;
    const ageGroup = searchParams.get("ageGroup") || undefined;
    const source = searchParams.get("source") || undefined;
    const hasAllergies = searchParams.get("hasAllergies") === "true";
    const hasDue = searchParams.get("hasDue") === "true";
    const period = searchParams.get("period") || "30d";
    const kpiFilter = searchParams.get("kpiFilter") || "all";

    const conditions = [
      eq(patients.organizationId, clinicId),
      isNull(patients.mergedIntoPatientId),
    ];
    if (query) {
      conditions.push(
        or(
          ilike(patients.fullName, `%${query}%`),
          ilike(patients.phone, `%${query}%`),
          ilike(patients.uhid, `%${query}%`),
          ilike(patients.city, `%${query}%`)
        )!
      );
    }
    if (
      !staffAccess.canAccessAllClinicPatients &&
      staffAccess.dataScopeMode === "ASSIGNED_BRANCHES"
    ) {
      if (staffAccess.allowedBranchIds.length === 0) {
        // Fail closed: branch-restricted staff with zero assigned branches see no patients
        conditions.push(sql`1 = 0`);
      } else {
        conditions.push(buildBranchMatchCondition(clinicId, staffAccess.allowedBranchIds, false));
      }
    }
    if (branchId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(branchId)) {
      if (
        !staffAccess.canAccessAllClinicPatients &&
        staffAccess.dataScopeMode === "ASSIGNED_BRANCHES" &&
        !staffAccess.allowedBranchIds.includes(branchId)
      ) {
        conditions.push(sql`1 = 0`);
      } else {
        const [targetBranch] = await db
          .select({ id: branches.id, isPrimary: branches.isPrimary })
          .from(branches)
          .where(and(eq(branches.organizationId, clinicId), eq(branches.id, branchId)))
          .limit(1);
        conditions.push(
          buildBranchMatchCondition(clinicId, [branchId], Boolean(targetBranch?.isPrimary))
        );
      }
    }
    if (gender === "male" || gender === "female" || gender === "other") {
      conditions.push(eq(patients.gender, gender));
    }
    if (ageGroup === "PAEDIATRIC" || ageGroup === "ADULT" || ageGroup === "SENIOR") {
      conditions.push(eq(patients.ageGroup, ageGroup));
    }
    if (source) {
      conditions.push(eq(patients.source, source));
    }
    if (hasAllergies) {
      conditions.push(sql`COALESCE(array_length(${patients.allergies}, 1), 0) > 0`);
    }

    if (directory) {
      const now = new Date();
      let periodStartStr: string | null = null;
      if (period === "7d") {
        const d = new Date(now);
        d.setDate(d.getDate() - 7);
        periodStartStr = d.toISOString().slice(0, 10);
      } else if (period === "30d") {
        const d = new Date(now);
        d.setDate(d.getDate() - 30);
        periodStartStr = d.toISOString().slice(0, 10);
      } else if (period === "90d") {
        const d = new Date(now);
        d.setDate(d.getDate() - 90);
        periodStartStr = d.toISOString().slice(0, 10);
      } else if (period === "ytd") {
        periodStartStr = `${now.getFullYear()}-01-01`;
      }

      const [rows, branchRows] = await Promise.all([
        db
          .select()
          .from(patients)
          .where(and(...conditions))
          .orderBy(desc(patients.createdAt))
          .limit(limit),
        db
          .select({
            id: branches.id,
            name: branches.name,
            branchCode: branches.branchCode,
          })
          .from(branches)
          .where(eq(branches.organizationId, clinicId)),
      ]);

      if (rows.length === 0) {
        return NextResponse.json({
          success: true,
          clinicId,
          role,
          count: 0,
          summary: {
            totalPatients: 0,
            activePatients: 0,
            confirmedAppointments: 0,
            paymentDuesTotal: 0,
            paymentDuesCount: 0,
          },
          patients: [],
        });
      }

      const patientIds = rows.map((r) => r.id);

      const isBranchFiltered = Boolean(
        branchId &&
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(branchId)
      );

      const apptAllConds = [
        eq(appointments.organizationId, clinicId),
        inArray(appointments.patientId, patientIds),
      ];
      if (isBranchFiltered && branchId) {
        apptAllConds.push(eq(appointments.branchId, branchId));
      }

      const apptPeriodConds = [
        eq(appointments.organizationId, clinicId),
        inArray(appointments.patientId, patientIds),
      ];
      if (isBranchFiltered && branchId) {
        apptPeriodConds.push(eq(appointments.branchId, branchId));
      }
      if (periodStartStr) {
        apptPeriodConds.push(gte(appointments.appointmentDate, periodStartStr));
      }

      const invConds = [
        eq(invoices.organizationId, clinicId),
        inArray(invoices.patientId, patientIds),
      ];
      if (isBranchFiltered && branchId) {
        invConds.push(eq(invoices.branchId, branchId));
      }

      const [apptAllStats, apptPeriodStats, rxStats, invStats] = await Promise.all([
        db
          .select({
            patientId: appointments.patientId,
            visitCount: sql<number>`count(*)::int`,
            lastVisitDate: sql<string | null>`max(${appointments.appointmentDate})`,
          })
          .from(appointments)
          .where(and(...apptAllConds))
          .groupBy(appointments.patientId),
        db
          .select({
            patientId: appointments.patientId,
            periodVisits: sql<number>`count(*)::int`,
            confirmedCount: sql<number>`count(*) FILTER (WHERE ${appointments.status} IN ('scheduled', 'arrived', 'in_consultation'))::int`,
          })
          .from(appointments)
          .where(and(...apptPeriodConds))
          .groupBy(appointments.patientId),
        db
          .select({
            patientId: prescriptions.patientId,
            rxCount: sql<number>`count(*)::int`,
          })
          .from(prescriptions)
          .where(
            and(
              eq(prescriptions.organizationId, clinicId),
              inArray(prescriptions.patientId, patientIds)
            )
          )
          .groupBy(prescriptions.patientId),
        db
          .select({
            patientId: invoices.patientId,
            invoiceCount: sql<number>`count(*)::int`,
            // A draft bill is not owed yet
            outstandingBalance: sql<string>`COALESCE(sum(${invoices.balanceDue}) FILTER (WHERE ${invoices.status} <> 'DRAFT'), 0)::text`,
          })
          .from(invoices)
          .where(and(...invConds))
          .groupBy(invoices.patientId),
      ]);

      const apptMap = new Map(apptAllStats.map((r) => [r.patientId, r]));
      const periodMap = new Map(apptPeriodStats.map((r) => [r.patientId, r]));
      const rxMap = new Map(rxStats.map((r) => [r.patientId, r.rxCount]));
      const invMap = new Map(invStats.map((r) => [r.patientId, r]));
      const branchMap = new Map(branchRows.map((b) => [b.id, b]));

      const allEnriched = rows.map((p) => {
        const a = apptMap.get(p.id);
        const per = periodMap.get(p.id);
        const rxCount = rxMap.get(p.id) || 0;
        const inv = invMap.get(p.id);
        const effectiveBranchId = p.branchId || (branchId && branchMap.has(branchId) ? branchId : null);
        const br = effectiveBranchId ? branchMap.get(effectiveBranchId) : null;
        const outstandingBalance = Number(inv?.outstandingBalance || 0);
        return {
          ...p,
          visitCount: a?.visitCount || 0,
          lastVisitDate: a?.lastVisitDate || null,
          periodVisits: per?.periodVisits || 0,
          confirmedAppointmentsCount: per?.confirmedCount || 0,
          rxCount,
          invoiceCount: inv?.invoiceCount || 0,
          outstandingBalance,
          branchName: br?.name || null,
          branchCode: br?.branchCode || null,
        };
      });

      const summary = {
        totalPatients: allEnriched.length,
        activePatients: allEnriched.filter((p) => p.periodVisits > 0).length,
        confirmedAppointments: allEnriched.reduce(
          (sum, p) => sum + p.confirmedAppointmentsCount,
          0
        ),
        paymentDuesTotal: allEnriched.reduce((sum, p) => sum + p.outstandingBalance, 0),
        paymentDuesCount: allEnriched.filter((p) => p.outstandingBalance > 0).length,
      };

      let filtered = allEnriched;
      if (hasDue || kpiFilter === "due") {
        filtered = filtered.filter((p) => p.outstandingBalance > 0);
      } else if (kpiFilter === "active") {
        filtered = filtered.filter((p) => p.periodVisits > 0);
      } else if (kpiFilter === "confirmed") {
        filtered = filtered.filter((p) => p.confirmedAppointmentsCount > 0);
      }

      return NextResponse.json({
        success: true,
        clinicId,
        role,
        period,
        count: filtered.length,
        summary,
        patients: filtered,
      });
    }

    // Strict tenant isolation: EVERY query MUST explicitly filter by clinicId
    const data = compact
      ? await db
          .select({
            id: patients.id,
            uhid: patients.uhid,
            fullName: patients.fullName,
            phone: patients.phone,
            gender: patients.gender,
            age: patients.age,
            bloodGroup: patients.bloodGroup,
            allergies: patients.allergies,
            chronicConditions: patients.chronicConditions,
            createdAt: patients.createdAt,
          })
          .from(patients)
          .where(and(...conditions))
          .orderBy(desc(patients.createdAt))
          .limit(limit)
      : await db
          .select()
          .from(patients)
          .where(and(...conditions))
          .orderBy(desc(patients.createdAt))
          .limit(limit);

    return NextResponse.json({
      success: true,
      clinicId,
      role,
      count: data.length,
      patients: data,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { clinicId, role, user } = await requireApiAccess(
      { patient: ["create"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname, control: "canCreatePatients" }
    );

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid JSON request body" },
        { status: 400 }
      );
    }
    const parsed = patientIntakeSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    try {
      const result = await PatientDomainService.intakePatient(clinicId, parsed.data, {
        userId: user.id,
        role,
        userEmail: user.email,
      });

      return NextResponse.json(
        {
          success: true,
          patient: result.patient,
          isExisting: result.isExisting,
          isReturning: result.isReturning,
          ageGroup: result.ageGroup,
          previousVisitSummary: result.previousVisitSummary,
          duplicateAlert: result.duplicateAlert,
        },
        { status: result.isExisting ? 200 : 201 }
      );
    } catch (err) {
      if (err instanceof PatientDomainError) {
        return NextResponse.json(
          {
            success: false,
            error: err.message,
            code: err.code,
            existingPatient: err.existingPatient,
            previousVisitSummary: err.previousVisitSummary,
            mergeAlert: err.mergeAlert,
          },
          { status: err.status }
        );
      }
      throw err;
    }
  } catch (error) {
    return handleAuthError(error);
  }
}
