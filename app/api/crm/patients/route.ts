import { NextResponse, type NextRequest } from "next/server";
import { eq, desc, ilike, or, and, isNull } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { patients } from "@/db/schema/patients";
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

    const conditions = [
      eq(patients.organizationId, clinicId),
      isNull(patients.mergedIntoPatientId),
    ];
    if (query) {
      conditions.push(
        or(
          ilike(patients.fullName, `%${query}%`),
          ilike(patients.phone, `%${query}%`),
          ilike(patients.uhid, `%${query}%`)
        )!
      );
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
