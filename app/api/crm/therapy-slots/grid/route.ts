import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError, getEffectiveBranchScope } from "@/lib/auth-guard";
import { TherapySlotService, TherapySlotError } from "@/services/domain/therapy-slot-service";

export async function GET(request: NextRequest) {
  try {
    const { clinicId, user, role } = await requireApiAccess(
      { appointment: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );
    const scope = await getEffectiveBranchScope(clinicId, user.id, role);
    const { searchParams } = request.nextUrl;

    const rawBranchId = searchParams.get("branchId") || "";
    const branchId =
      rawBranchId && rawBranchId !== "all" && z.string().uuid().safeParse(rawBranchId).success
        ? rawBranchId
        : scope.isRestricted
        ? scope.allowedBranchIds[0] || null
        : null;

    if (branchId && scope.isRestricted && !scope.allowedBranchIds.includes(branchId)) {
      return NextResponse.json(
        { success: false, error: "Forbidden: You do not have access to this branch." },
        { status: 403 }
      );
    }

    const rawDate = searchParams.get("date") || "";
    const dateStr = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
      ? rawDate
      : new Intl.DateTimeFormat("en-CA", {
          timeZone: "Asia/Kolkata",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).format(new Date());

    const matrix = await TherapySlotService.getDayMatrix(clinicId, branchId, dateStr);
    return NextResponse.json({ success: true, matrix });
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
