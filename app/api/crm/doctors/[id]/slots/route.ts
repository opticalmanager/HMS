import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError } from "@/lib/auth-guard";
import { AppointmentDomainService } from "@/services/domain/appointment-service";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { clinicId } = await requireApiAccess(
      { clinic: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    const { id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json(
        { success: false, error: "Invalid doctor UUID" },
        { status: 400 }
      );
    }

    const { searchParams } = new URL(request.url);
    const date = searchParams.get("date") || new Date().toISOString().split("T")[0];
    const branchId = searchParams.get("branchId") || undefined;

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return NextResponse.json(
        { success: false, error: "Invalid date format (expected YYYY-MM-DD)" },
        { status: 400 }
      );
    }
    if (branchId && !z.string().uuid().safeParse(branchId).success) {
      return NextResponse.json(
        { success: false, error: "Invalid branchId UUID" },
        { status: 400 }
      );
    }

    const matrix = await AppointmentDomainService.getDoctorDateSlotMatrix({
      organizationId: clinicId,
      doctorId: id,
      date,
      branchId,
    });

    if (!matrix.doctorExists) {
      return NextResponse.json(
        { success: false, error: "Doctor not found in this clinic" },
        { status: 404 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        doctorId: id,
        ...matrix,
      },
      {
        headers: {
          "Cache-Control": "no-store, max-age=0",
        },
      }
    );
  } catch (error) {
    return handleAuthError(error);
  }
}
