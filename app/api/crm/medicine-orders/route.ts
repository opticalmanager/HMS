import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handleAuthError, requireApiAccess } from "@/lib/auth-guard";
import { MedicineBillingService } from "@/services/domain/medicine-billing-service";

/** The medicines of one approved prescription that are still to be billed. */
export async function GET(request: NextRequest) {
  try {
    const { clinicId, scope } = await requireApiAccess(
      { billing: ["read"] },
      {
        headers: request.headers,
        redirectIfUnauthorized: false,
        pathname: request.nextUrl.pathname,
      }
    );
    const id = z.string().uuid().safeParse(request.nextUrl.searchParams.get("prescriptionId"));
    if (!id.success) {
      return NextResponse.json(
        { success: false, error: "A valid prescriptionId is required" },
        { status: 400 }
      );
    }
    const found = await MedicineBillingService.listBillable(
      clinicId,
      id.data,
      scope.isRestricted ? scope.allowedBranchIds : null
    );
    if (!found) {
      return NextResponse.json(
        { success: false, error: "No approved prescription was found in your branches." },
        { status: 404 }
      );
    }
    return NextResponse.json({ success: true, ...found });
  } catch (error) {
    return handleAuthError(error);
  }
}
