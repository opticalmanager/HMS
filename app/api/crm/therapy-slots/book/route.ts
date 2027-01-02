import { NextResponse, type NextRequest } from "next/server";
import { requireApiAccess, handleAuthError, getEffectiveBranchScope } from "@/lib/auth-guard";
import { TherapySlotService, TherapySlotError } from "@/services/domain/therapy-slot-service";
import { TherapyOrderError } from "@/services/domain/therapy-order-service";
import { bookTherapySessionSchema } from "@/lib/validations/therapy-slots";

export async function POST(request: NextRequest) {
  try {
    const { clinicId, user, role } = await requireApiAccess(
      { appointment: ["create"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );
    const scope = await getEffectiveBranchScope(clinicId, user.id, role);

    const body = await request.json().catch(() => null);
    const parsed = bookTherapySessionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid booking payload" },
        { status: 400 }
      );
    }

    if (scope.isRestricted && !scope.allowedBranchIds.includes(parsed.data.branchId)) {
      return NextResponse.json(
        { success: false, error: "Forbidden: You do not have access to book in this branch." },
        { status: 403 }
      );
    }

    const result = await TherapySlotService.bookTherapySessions(clinicId, user.id, {
      ...parsed.data,
      followUpDate: parsed.data.followUpDate || null,
      planBranchLimit: scope.isRestricted ? scope.allowedBranchIds : null,
    });

    return NextResponse.json(
      {
        success: true,
        appointments: result.appointments,
        carePlanId: result.carePlanId,
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof TherapySlotError) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code, details: error.details },
        { status: error.status }
      );
    }
    if (error instanceof TherapyOrderError) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code },
        { status: error.status }
      );
    }
    return handleAuthError(error);
  }
}
