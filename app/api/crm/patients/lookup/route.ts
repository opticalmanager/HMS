import { NextResponse, type NextRequest } from "next/server";
import { requireClinicSession, handleAuthError } from "@/lib/auth-guard";
import { patientLookupSchema } from "@/lib/validations/intake-waitlist";
import { PatientDomainService } from "@/services/domain/patient-service";

export async function POST(request: NextRequest) {
  try {
    const { clinicId } = await requireClinicSession(
      { patient: ["read"] },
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

    const parsed = patientLookupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const result = await PatientDomainService.lookupOrIdentifyPatient(clinicId, parsed.data);
    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
