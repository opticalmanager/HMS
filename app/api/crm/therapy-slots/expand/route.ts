import { NextResponse, type NextRequest } from "next/server";
import { requireApiAccess, handleAuthError, getEffectiveBranchScope } from "@/lib/auth-guard";
import { TherapySlotService, TherapySlotError } from "@/services/domain/therapy-slot-service";
import { expandTherapyStationsSchema } from "@/lib/validations/therapy-slots";

export async function POST(request: NextRequest) {
  try {
    const { clinicId, user, role } = await requireApiAccess(
      { appointment: ["create"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );
    const scope = await getEffectiveBranchScope(clinicId, user.id, role);

    const body = await request.json().catch(() => ({}));
    const parsed = expandTherapyStationsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid request" },
        { status: 400 }
      );
    }

    const branchId = parsed.data.branchId || null;
    if (branchId && scope.isRestricted && !scope.allowedBranchIds.includes(branchId)) {
      return NextResponse.json(
        { success: false, error: "Forbidden: You do not have access to this branch." },
        { status: 403 }
      );
    }

    const config = await TherapySlotService.expandStations(
      clinicId,
      branchId,
      parsed.data.delta
    );
    return NextResponse.json({ success: true, config });
  } catch (error) {
    if (error instanceof TherapySlotError) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code },
        { status: error.status }
      );
    }
    return handleAuthError(error);
  }
}
