import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError } from "@/lib/auth-guard";
import { DoctorService, DoctorReferenceError } from "@/services/domain/doctor-service";
import { upsertDoctorBranchAssignmentSchema } from "@/lib/validations/master-data";

export async function GET(request: NextRequest) {
  try {
    const { clinicId } = await requireApiAccess(
      { clinic: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    const { searchParams } = new URL(request.url);
    const doctorId = searchParams.get("doctorId") || undefined;
    const branchId = searchParams.get("branchId") || undefined;

    if (doctorId && !z.string().uuid().safeParse(doctorId).success) {
      return NextResponse.json(
        { success: false, error: "Invalid doctorId UUID query parameter" },
        { status: 400 }
      );
    }
    if (branchId && !z.string().uuid().safeParse(branchId).success) {
      return NextResponse.json(
        { success: false, error: "Invalid branchId UUID query parameter" },
        { status: 400 }
      );
    }

    const assignments = await DoctorService.listBranchAssignments(clinicId, {
      doctorId,
      branchId,
    });

    return NextResponse.json({
      success: true,
      count: assignments.length,
      assignments,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}

async function handleUpsert(request: NextRequest) {
  try {
    const { clinicId } = await requireApiAccess(
      { schedule: ["manage_all"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid JSON request body" },
        { status: 400 }
      );
    }

    const parsed = upsertDoctorBranchAssignmentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    try {
      const assignment = await DoctorService.upsertBranchAssignment(clinicId, parsed.data);
      return NextResponse.json({ success: true, assignment });
    } catch (err) {
      if (err instanceof DoctorReferenceError) {
        return NextResponse.json(
          { success: false, error: err.message, code: err.code },
          { status: 400 }
        );
      }
      throw err;
    }
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  return handleUpsert(request);
}

export async function PUT(request: NextRequest) {
  return handleUpsert(request);
}

export async function DELETE(request: NextRequest) {
  try {
    const { clinicId } = await requireApiAccess(
      { schedule: ["manage_all"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    const { searchParams } = new URL(request.url);
    const doctorId = searchParams.get("doctorId");
    const branchId = searchParams.get("branchId");

    if (
      !doctorId ||
      !branchId ||
      !z.string().uuid().safeParse(doctorId).success ||
      !z.string().uuid().safeParse(branchId).success
    ) {
      return NextResponse.json(
        { success: false, error: "Valid doctorId and branchId query parameters are required" },
        { status: 400 }
      );
    }

    const removed = await DoctorService.deleteBranchAssignment(clinicId, doctorId, branchId);
    if (!removed) {
      return NextResponse.json(
        { success: false, error: "Branch assignment not found" },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true, message: "Branch assignment removed" });
  } catch (error) {
    return handleAuthError(error);
  }
}
