import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireClinicSession, handleAuthError } from "@/lib/auth-guard";
import { DoctorService } from "@/services/domain/doctor-service";
import { BranchService } from "@/services/domain/branch-service";
import { ScheduleService } from "@/services/domain/schedule-service";
import { AppointmentDomainService } from "@/services/domain/appointment-service";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { clinicId, role } = await requireClinicSession(
      { clinic: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false }
    );

    const { id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json(
        { success: false, error: "Invalid doctor UUID" },
        { status: 400 }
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
    const [branchAssignments, clinicBranches, schedules, blocks, appointments] =
      await Promise.all([
        DoctorService.listBranchAssignments(clinicId, { doctorId: id }),
        BranchService.listBranches(clinicId, {}),
        ScheduleService.listSchedules(clinicId, id),
        ScheduleService.listSlotBlocks(clinicId, { doctorId: id, fromDate: now }),
        AppointmentDomainService.listAppointments(clinicId, {
          doctorId: id,
          limit: 120,
          sort: "recent",
        }),
      ]);

    return NextResponse.json({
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
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
