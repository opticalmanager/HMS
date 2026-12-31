import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { assertBranchInScope, requireApiAccess, handleAuthError, ForbiddenError } from "@/lib/auth-guard";
import { ScheduleService, ScheduleValidationError } from "@/services/domain/schedule-service";
import { DoctorService } from "@/services/domain/doctor-service";
import { createDoctorSlotBlockSchema } from "@/lib/validations/master-data";

export async function GET(request: NextRequest) {
  try {
    const { clinicId } = await requireApiAccess(
      { schedule: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    const { searchParams } = new URL(request.url);
    const doctorId = searchParams.get("doctorId") || undefined;
    const branchId = searchParams.get("branchId") || undefined;
    const fromStr = searchParams.get("fromDate");
    const toStr = searchParams.get("toDate");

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

    const fromDate = fromStr ? new Date(fromStr) : undefined;
    const toDate = toStr ? new Date(toStr) : undefined;
    if ((fromDate && isNaN(fromDate.getTime())) || (toDate && isNaN(toDate.getTime()))) {
      return NextResponse.json(
        { success: false, error: "Invalid fromDate or toDate timestamp" },
        { status: 400 }
      );
    }

    const blocks = await ScheduleService.listSlotBlocks(clinicId, {
      doctorId,
      branchId,
      fromDate,
      toDate,
    });

    return NextResponse.json(
      {
        success: true,
        count: blocks.length,
        blocks,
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

export async function POST(request: NextRequest) {
  try {
    // Receptionist has no manage permission -> 403
    const { clinicId, role, user } = await requireApiAccess(
      { schedule: ["manage_own"] },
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

    const createBlockExtendedSchema = createDoctorSlotBlockSchema.and(
      z.object({
        dryRun: z.boolean().optional(),
        notifyAffectedPatients: z.boolean().optional(),
      })
    );

    const parsed = createBlockExtendedSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    // RBAC: Doctors may only block their own slots
    if (role === "doctor") {
      const ownDoctor = await DoctorService.getDoctorByUserId(clinicId, user.id);
      if (!ownDoctor || ownDoctor.id !== parsed.data.doctorId) {
        throw new ForbiddenError("Doctors may only block their own schedule slots");
      }
    }

    try {
      const result = await ScheduleService.blockDoctorSlot(clinicId, {
        doctorId: parsed.data.doctorId,
        branchId: parsed.data.branchId,
        startAt: parsed.data.startAt,
        endAt: parsed.data.endAt,
        reason: parsed.data.reason,
        createdVia: parsed.data.createdVia,
        createdByUserId: user.id,
        dryRun: parsed.data.dryRun ?? false,
        notifyAffectedPatients: parsed.data.notifyAffectedPatients ?? true,
      });
      return NextResponse.json(
        {
          success: true,
          ...result,
        },
        { status: result.dryRun ? 200 : 201 }
      );
    } catch (err) {
      if (err instanceof ScheduleValidationError) {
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

export async function DELETE(request: NextRequest) {
  try {
    // Receptionist has no manage permission -> 403
    const { clinicId, role, user, scope } = await requireApiAccess(
      { schedule: ["manage_own"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    const { searchParams } = new URL(request.url);
    const blockId = searchParams.get("id");

    if (!blockId || !z.string().uuid().safeParse(blockId).success) {
      return NextResponse.json(
        { success: false, error: "Valid block UUID ('id' query param) is required" },
        { status: 400 }
      );
    }

    const existingBlock = await ScheduleService.getSlotBlockById(clinicId, blockId);
    if (!existingBlock) {
      return NextResponse.json(
        { success: false, error: "Slot block not found" },
        { status: 404 }
      );
    }

    if (existingBlock.branchId) assertBranchInScope(scope, existingBlock.branchId);

    if (role === "doctor") {
      const ownDoctor = await DoctorService.getDoctorByUserId(clinicId, user.id);
      if (!ownDoctor || ownDoctor.id !== existingBlock.doctorId) {
        throw new ForbiddenError("Doctors may only delete their own slot blocks");
      }
    }

    await ScheduleService.deleteSlotBlock(clinicId, blockId);

    return NextResponse.json({
      success: true,
      message: "Slot block removed successfully",
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
