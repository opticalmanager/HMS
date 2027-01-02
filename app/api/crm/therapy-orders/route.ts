import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handleAuthError, requireApiAccess } from "@/lib/auth-guard";
import { TherapyOrderService } from "@/services/domain/therapy-order-service";

const querySchema = z.union([
  z.object({ appointmentId: z.string().uuid() }).strict(),
  z.object({ patientId: z.string().uuid() }).strict(),
]);

/** Therapies that a doctor prescribed on the OPD form, for billing and booking them. */
export async function GET(request: NextRequest) {
  try {
    const { clinicId, scope } = await requireApiAccess(
      { appointment: ["read"] },
      {
        headers: request.headers,
        redirectIfUnauthorized: false,
        pathname: request.nextUrl.pathname,
      }
    );
    const query = querySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
    if (!query.success) {
      return NextResponse.json(
        { success: false, error: "A valid appointmentId or patientId is required" },
        { status: 400 }
      );
    }
    const found = await TherapyOrderService.list(
      clinicId,
      query.data,
      scope.isRestricted ? scope.allowedBranchIds : null
    );
    return NextResponse.json({ success: true, ...found });
  } catch (error) {
    return handleAuthError(error);
  }
}
