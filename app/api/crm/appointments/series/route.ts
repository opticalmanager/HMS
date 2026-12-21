import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  requireApiAccess,
  handleAuthError,
  getEffectiveBranchScope,
} from "@/lib/auth-guard";
import { AppointmentDomainService } from "@/services/domain/appointment-service";

export async function GET(request: NextRequest) {
  try {
    const { clinicId, role, user } = await requireApiAccess(
      { appointment: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    const { searchParams } = new URL(request.url);
    const patientId = searchParams.get("patientId") || undefined;
    const doctorId = searchParams.get("doctorId") || undefined;
    const branchId = searchParams.get("branchId") || undefined;
    const statusParam = searchParams.get("status");
    const status =
      statusParam === "ACTIVE" || statusParam === "COMPLETED" || statusParam === "CANCELLED"
        ? statusParam
        : undefined;
    const limit = searchParams.get("limit") ? parseInt(searchParams.get("limit")!, 10) : 100;

    if (patientId && !z.string().uuid().safeParse(patientId).success) {
      return NextResponse.json(
        { success: false, error: "Invalid patientId UUID" },
        { status: 400 }
      );
    }
    if (doctorId && doctorId !== "all" && !z.string().uuid().safeParse(doctorId).success) {
      return NextResponse.json(
        { success: false, error: "Invalid doctorId UUID" },
        { status: 400 }
      );
    }
    if (branchId && branchId !== "all" && !z.string().uuid().safeParse(branchId).success) {
      return NextResponse.json(
        { success: false, error: "Invalid branchId UUID" },
        { status: 400 }
      );
    }

    const scope = await getEffectiveBranchScope(clinicId, user.id, role);
    const series = await AppointmentDomainService.listSeries(clinicId, {
      patientId,
      doctorId,
      branchId,
      allowedBranchIds: scope.isRestricted ? scope.allowedBranchIds : undefined,
      status,
      limit,
    });

    return NextResponse.json({
      success: true,
      clinicId,
      role,
      count: series.length,
      series,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
