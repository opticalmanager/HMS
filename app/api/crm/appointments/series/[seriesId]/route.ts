import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  requireApiAccess,
  handleAuthError,
  getEffectiveBranchScope,
} from "@/lib/auth-guard";
import { AppointmentDomainService } from "@/services/domain/appointment-service";

interface RouteContext {
  params: Promise<{ seriesId: string }>;
}

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const { seriesId } = await context.params;
    const { clinicId, role, user } = await requireApiAccess(
      { appointment: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    if (!z.string().uuid().safeParse(seriesId).success) {
      return NextResponse.json(
        { success: false, error: "Invalid therapy plan UUID" },
        { status: 400 }
      );
    }

    const scope = await getEffectiveBranchScope(clinicId, user.id, role);
    const result = await AppointmentDomainService.getSeriesById(clinicId, seriesId);

    if (!result) {
      return NextResponse.json(
        {
          success: false,
          error: "Therapy plan not found or belongs to another clinic organization",
          code: "NOT_FOUND",
        },
        { status: 404 }
      );
    }

    if (
      scope.isRestricted &&
      (!result.summary.branchId || !scope.allowedBranchIds.includes(result.summary.branchId))
    ) {
      return NextResponse.json(
        { success: false, error: "Forbidden: Therapy plan belongs to another branch" },
        { status: 403 }
      );
    }

    return NextResponse.json({
      success: true,
      clinicId,
      role,
      seriesId: result.seriesId,
      summary: result.summary,
      appointments: result.appointments,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
