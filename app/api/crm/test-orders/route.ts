import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handleAuthError, requireApiAccess } from "@/lib/auth-guard";
import { isMissingTable } from "@/services/domain/patient-document-service";
import { TestOrderService } from "@/services/domain/test-order-service";

/** The tests of one visit that are still to be billed. */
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
    const id = z.string().uuid().safeParse(request.nextUrl.searchParams.get("appointmentId"));
    if (!id.success) {
      return NextResponse.json(
        { success: false, error: "A valid appointmentId is required" },
        { status: 400 }
      );
    }
    const found = await TestOrderService.listBillable(
      clinicId,
      id.data,
      scope.isRestricted ? scope.allowedBranchIds : null
    );
    if (!found) {
      return NextResponse.json(
        { success: false, error: "Appointment not found in your branches." },
        { status: 404 }
      );
    }
    return NextResponse.json({ success: true, ...found });
  } catch (error) {
    if (isMissingTable(error)) {
      return NextResponse.json(
        {
          success: false,
          error: "Test orders are not switched on yet. The database update 0017 is still to be applied.",
          code: "NOT_SET_UP",
        },
        { status: 503 }
      );
    }
    return handleAuthError(error);
  }
}
