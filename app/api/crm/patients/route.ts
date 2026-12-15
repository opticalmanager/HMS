import { NextResponse, type NextRequest } from "next/server";
import { eq, desc, ilike, or, and, isNull, sql } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { patients } from "@/db/schema/patients";
import { appointments } from "@/db/schema/appointments";
import { prescriptions } from "@/db/schema/prescriptions";
import { invoices } from "@/db/schema/billing";
import { branches } from "@/db/schema/branches";
import { requireClinicSession, handleAuthError } from "@/lib/auth-guard";
import { patientIntakeSchema } from "@/lib/validations/intake-waitlist";
import { PatientDomainService, PatientDomainError } from "@/services/domain/patient-service";

export async function GET(request: NextRequest) {
  try {
    const { clinicId, role } = await requireClinicSession(
      { patient: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false }
    );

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
    if (branchId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(branchId)) {
      conditions.push(eq(patients.branchId, branchId));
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
      const [rows, apptStats, rxStats, invStats, branchRows] = await Promise.all([
        db
          .select()
          .from(patients)
          .where(and(...conditions))
          .orderBy(desc(patients.createdAt))
          .limit(limit),
        db
          .select({
            patientId: appointments.patientId,
            visitCount: sql<number>`count(*)::int`,
            lastVisitDate: sql<string | null>`max(${appointments.appointmentDate})`,
          })
          .from(appointments)
          .where(eq(appointments.organizationId, clinicId))
          .groupBy(appointments.patientId),
        db
          .select({
            patientId: prescriptions.patientId,
            rxCount: sql<number>`count(*)::int`,
          })
          .from(prescriptions)
          .where(eq(prescriptions.organizationId, clinicId))
          .groupBy(prescriptions.patientId),
        db
          .select({
            patientId: invoices.patientId,
            invoiceCount: sql<number>`count(*)::int`,
            outstandingBalance: sql<string>`COALESCE(sum(${invoices.balanceDue}), 0)::text`,
          })
          .from(invoices)
          .where(eq(invoices.organizationId, clinicId))
          .groupBy(invoices.patientId),
        db
          .select({
            id: branches.id,
            name: branches.name,
            branchCode: branches.branchCode,
          })
          .from(branches)
          .where(eq(branches.organizationId, clinicId)),
      ]);

      const apptMap = new Map(apptStats.map((r) => [r.patientId, r]));
      const rxMap = new Map(rxStats.map((r) => [r.patientId, r.rxCount]));
      const invMap = new Map(invStats.map((r) => [r.patientId, r]));
      const branchMap = new Map(branchRows.map((b) => [b.id, b]));

      const monthPrefix = new Date().toISOString().slice(0, 7);

      let enriched = rows.map((p) => {
        const a = apptMap.get(p.id);
        const rxCount = rxMap.get(p.id) || 0;
        const inv = invMap.get(p.id);
        const br = p.branchId ? branchMap.get(p.branchId) : null;
        const outstandingBalance = Number(inv?.outstandingBalance || 0);
        return {
          ...p,
          visitCount: a?.visitCount || 0,
          lastVisitDate: a?.lastVisitDate || null,
          rxCount,
          invoiceCount: inv?.invoiceCount || 0,
          outstandingBalance,
          branchName: br?.name || null,
          branchCode: br?.branchCode || null,
        };
      });

      if (hasDue) {
        enriched = enriched.filter((p) => p.outstandingBalance > 0);
      }

      const summary = {
        totalPatients: enriched.length,
        withAllergies: enriched.filter((p) => (p.allergies?.length || 0) > 0).length,
        withOutstandingDue: enriched.filter((p) => p.outstandingBalance > 0).length,
        activeThisMonth: enriched.filter(
          (p) => p.lastVisitDate && p.lastVisitDate.startsWith(monthPrefix)
        ).length,
      };

      return NextResponse.json({
        success: true,
        clinicId,
        role,
        count: enriched.length,
        summary,
        patients: enriched,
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
    const { clinicId, role, user } = await requireClinicSession(
      { patient: ["create"] },
      { headers: request.headers, redirectIfUnauthorized: false }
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
