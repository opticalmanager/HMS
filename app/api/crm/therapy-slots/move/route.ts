import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError, getEffectiveBranchScope } from "@/lib/auth-guard";
import { TherapySlotService, TherapySlotError } from "@/services/domain/therapy-slot-service";

const moveTherapyBookingSchema = z.object({
  appointmentId: z.string().uuid("Invalid appointment ID"),
  appointmentDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD")
    .optional(),
  timeSlot: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time slot must be valid HH:mm (00:00-23:59)")
    .optional(),
  stationNumber: z.number().int().min(1).max(24).nullable().optional(),
  followUpDate: z
    .string()
    .regex(/^(\d{4}-\d{2}-\d{2})?$/, "Follow-up date must be YYYY-MM-DD")
    .nullable()
    .optional(),
  remarks: z.string().max(1000).nullable().optional(),
});

export async function PATCH(request: NextRequest) {
  try {
    const { clinicId, user, role } = await requireApiAccess(
      { appointment: ["update"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );
    const scope = await getEffectiveBranchScope(clinicId, user.id, role);

    const body = await request.json().catch(() => null);
    const parsed = moveTherapyBookingSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid move payload" },
        { status: 400 }
      );
    }

    const updated = await TherapySlotService.updateTherapyBooking(clinicId, {
      ...parsed.data,
      allowedBranchIds: scope.isRestricted ? scope.allowedBranchIds : undefined,
    });

    return NextResponse.json({
      success: true,
      appointment: updated,
    });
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
