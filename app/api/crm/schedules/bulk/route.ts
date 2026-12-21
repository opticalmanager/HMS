import { NextResponse, type NextRequest } from "next/server";
import {
  requireApiAccess,
  handleAuthError,
  ForbiddenError,
} from "@/lib/auth-guard";
import {
  ScheduleService,
  ScheduleValidationError,
} from "@/services/domain/schedule-service";
import { DoctorService } from "@/services/domain/doctor-service";
import { bulkScheduleActionSchema } from "@/lib/validations/master-data";

export async function POST(request: NextRequest) {
  try {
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

    const parsed = bulkScheduleActionSchema.safeParse(body);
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

    // RBAC: Doctors may only manage their own schedules
    if (role === "doctor") {
      const ownDoctor = await DoctorService.getDoctorByUserId(clinicId, user.id);
      if (!ownDoctor || ownDoctor.id !== parsed.data.doctorId) {
        throw new ForbiddenError(
          "Doctors may only manage their own clinical schedules"
        );
      }
    }

    try {
      let result;
      if (parsed.data.action === "BULK_UPSERT") {
        result = await ScheduleService.bulkUpsertWeeklySchedules(
          clinicId,
          parsed.data
        );
      } else if (parsed.data.action === "BULK_SYNC_GRID") {
        result = await ScheduleService.bulkSyncWeeklyGrid(
          clinicId,
          parsed.data
        );
      } else {
        result = await ScheduleService.bulkUpdateSlotDuration(
          clinicId,
          parsed.data
        );
      }

      return NextResponse.json(
        {
          success: true,
          ...result,
        },
        {
          headers: {
            "Cache-Control": "no-store, max-age=0",
          },
        }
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
