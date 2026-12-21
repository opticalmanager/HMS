import { NextResponse, type NextRequest } from "next/server";
import { requireApiAccess, handleAuthError } from "@/lib/auth-guard";
import { patientMergeSchema } from "@/lib/validations/intake-waitlist";
import { PatientDomainService, PatientDomainError } from "@/services/domain/patient-service";

export async function POST(request: NextRequest) {
  try {
    const { clinicId, role, user } = await requireApiAccess(
      { patient: ["merge"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname, control: "canDeletePatients" }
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

    const parsed = patientMergeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    try {
      const merged = await PatientDomainService.mergePatients(clinicId, {
        ...parsed.data,
        actor: {
          userId: user.id,
          role,
          userEmail: user.email,
        },
      });

      return NextResponse.json({
        success: true,
        ...merged,
      });
    } catch (err) {
      if (err instanceof PatientDomainError) {
        return NextResponse.json(
          { success: false, error: err.message, code: err.code },
          { status: err.status }
        );
      }
      throw err;
    }
  } catch (error) {
    return handleAuthError(error);
  }
}
