import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError, getEffectiveBranchScope } from "@/lib/auth-guard";
import { TherapySlotService, TherapySlotError } from "@/services/domain/therapy-slot-service";
import { upsertTherapySlotConfigSchema } from "@/lib/validations/therapy-slots";

export async function GET(request: NextRequest) {
  try {
    const { clinicId, user, role } = await requireApiAccess(
      { appointment: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );
    const scope = await getEffectiveBranchScope(clinicId, user.id, role);
    const rawBranchId = request.nextUrl.searchParams.get("branchId") || "";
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

    const config = await TherapySlotService.getEffectiveConfig(clinicId, branchId);
    return NextResponse.json({ success: true, config });
  } catch (error) {
    if (error instanceof TherapySlotError) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code, details: error.details },
        { status: error.status }
      );
    }
    return handleAuthError(error);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const { clinicId, user, role } = await requireApiAccess(
      { clinic: ["update"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );
    const scope = await getEffectiveBranchScope(clinicId, user.id, role);

    const body = await request.json().catch(() => null);
    const parsed = upsertTherapySlotConfigSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid configuration" },
        { status: 400 }
      );
    }

    if (scope.isRestricted) {
      if (!parsed.data.branchId || !scope.allowedBranchIds.includes(parsed.data.branchId)) {
        return NextResponse.json(
          { success: false, error: "Forbidden: You can only update therapy slot settings for your assigned branch." },
          { status: 403 }
        );
      }
    }

    const config = await TherapySlotService.upsertConfig(clinicId, parsed.data);
    return NextResponse.json({ success: true, config });
  } catch (error) {
    if (error instanceof TherapySlotError) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code, details: error.details },
        { status: error.status }
      );
    }
    return handleAuthError(error);
  }
}
