import { NextResponse, type NextRequest } from "next/server";
import { requireApiAccess, handleAuthError } from "@/lib/auth-guard";
import { ClinicService } from "@/services/domain/clinic-service";
import { updateClinicProfileSchema } from "@/lib/validations/master-data";

export async function GET(request: NextRequest) {
  try {
    const { clinicId, role } = await requireApiAccess(
      { clinic: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    const [profile, orgAndBranches] = await Promise.all([
      ClinicService.getClinicProfile(clinicId),
      ClinicService.getClinicOrganizationAndBranches(clinicId),
    ]);

    return NextResponse.json({
      success: true,
      clinicId,
      role,
      profile,
      organization: orgAndBranches.organization,
      branches: orgAndBranches.branches,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const { clinicId, role } = await requireApiAccess(
      { clinic: ["update"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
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

    const parsed = updateClinicProfileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const updated = await ClinicService.updateClinicProfile(clinicId, parsed.data);
    const orgAndBranches = await ClinicService.getClinicOrganizationAndBranches(clinicId);

    return NextResponse.json({
      success: true,
      clinicId,
      role,
      profile: updated,
      organization: orgAndBranches.organization,
      branches: orgAndBranches.branches,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
