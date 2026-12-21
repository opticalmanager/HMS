import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError, ForbiddenError } from "@/lib/auth-guard";
import { DoctorService, DoctorReferenceError } from "@/services/domain/doctor-service";
import { BranchService } from "@/services/domain/branch-service";
import { ScheduleService } from "@/services/domain/schedule-service";
import { AppointmentDomainService } from "@/services/domain/appointment-service";
import { AppointmentTypeService } from "@/services/domain/appointment-type-service";
import { updateDoctorSchema } from "@/lib/validations/master-data";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { clinicId, role } = await requireApiAccess(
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

    const isLite = request.nextUrl.searchParams.get("lite") === "1";

    if (isLite) {
      const [doctor, clinicBranches] = await Promise.all([
        DoctorService.getDoctorById(clinicId, id),
        BranchService.listBranches(clinicId, {}),
      ]);
      if (!doctor) {
        return NextResponse.json(
          { success: false, error: "Doctor not found in this clinic" },
          { status: 404 }
        );
      }
      return NextResponse.json(
        {
          success: true,
          clinicId,
          role,
          doctor,
          branches: clinicBranches,
        },
        {
          headers: {
            "Cache-Control": "private, no-store",
            Vary: "Cookie",
          },
        }
      );
    }

    const doctor = await DoctorService.getDoctorById(clinicId, id);
    if (!doctor) {
      return NextResponse.json(
        { success: false, error: "Doctor not found in this clinic" },
        { status: 404 }
      );
    }

    const now = new Date();
    const [
      branchAssignments,
      clinicBranches,
      schedules,
      blocks,
      appointments,
      appointmentTypes,
    ] = await Promise.all([
      DoctorService.listBranchAssignments(clinicId, { doctorId: id }),
      BranchService.listBranches(clinicId, {}),
      ScheduleService.listSchedules(clinicId, id),
      ScheduleService.listSlotBlocks(clinicId, { doctorId: id, fromDate: now }),
      AppointmentDomainService.listAppointments(clinicId, {
        doctorId: id,
        limit: 120,
        sort: "recent",
      }),
      AppointmentTypeService.listAppointmentTypes(clinicId, { isActiveOnly: true }),
    ]);

    return NextResponse.json(
      {
        success: true,
        clinicId,
        role,
        doctor: {
          ...doctor,
          branchAssignments,
        },
        branches: clinicBranches,
        schedules,
        blocks,
        appointments,
        appointmentTypes,
      },
      {
        headers: {
          "Cache-Control": "private, no-store",
          Vary: "Cookie",
        },
      }
    );
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { clinicId, role, user } = await requireApiAccess(
      { schedule: ["manage_own"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    const { id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json(
        { success: false, error: "Invalid doctor UUID" },
        { status: 400 }
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid JSON request body" },
        { status: 400 }
      );
    }

    const parsed = updateDoctorSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: "Validation failed",
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    if (role === "doctor") {
      const ownDoc = await DoctorService.getDoctorByUserId(clinicId, user.id);
      if (!ownDoc || ownDoc.id !== id) {
        throw new ForbiddenError("Doctors may only modify their own practitioner profile");
      }
    }

    try {
      const updated = await DoctorService.updateDoctor(clinicId, id, parsed.data);
      if (!updated) {
        return NextResponse.json(
          { success: false, error: "Doctor not found in this clinic" },
          { status: 404 }
        );
      }

      const branchAssignments = await DoctorService.listBranchAssignments(clinicId, {
        doctorId: id,
      });

      return NextResponse.json(
        {
          success: true,
          doctor: {
            ...updated,
            branchAssignments,
          },
        },
        {
          headers: {
            "Cache-Control": "private, no-store",
            Vary: "Cookie",
          },
        }
      );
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
