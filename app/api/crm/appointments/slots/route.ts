import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireClinicSession, handleAuthError } from "@/lib/auth-guard";
import { AppointmentDomainService } from "@/services/domain/appointment-service";

export async function GET(request: NextRequest) {
  try {
    const { clinicId } = await requireClinicSession(
      { appointment: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false }
    );

    const { searchParams } = new URL(request.url);
    const doctorId = searchParams.get("doctorId");
    const branchId = searchParams.get("branchId") || undefined;
    const appointmentTypeId = searchParams.get("appointmentTypeId") || undefined;
    const durationOverrideParam = searchParams.get("durationOverrideMinutes");
    const includeAlternatives = searchParams.get("includeAlternatives") === "true";
    const date = searchParams.get("date") || new Date().toISOString().split("T")[0];

    if (!doctorId || !z.string().uuid().safeParse(doctorId).success) {
      return NextResponse.json(
        { success: false, error: "Valid doctorId UUID query parameter is required" },
        { status: 400 }
      );
    }
    if (branchId && !z.string().uuid().safeParse(branchId).success) {
      return NextResponse.json(
        { success: false, error: "Invalid branchId UUID query parameter" },
        { status: 400 }
      );
    }
    if (appointmentTypeId && !z.string().uuid().safeParse(appointmentTypeId).success) {
      return NextResponse.json(
        { success: false, error: "Invalid appointmentTypeId UUID query parameter" },
        { status: 400 }
      );
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return NextResponse.json(
        { success: false, error: "Invalid date format (expected YYYY-MM-DD)" },
        { status: 400 }
      );
    }

    let durationOverrideMinutes: number | undefined = undefined;
    if (durationOverrideParam) {
      const parsedDur = parseInt(durationOverrideParam, 10);
      if (isNaN(parsedDur) || parsedDur < 5 || parsedDur > 240) {
        return NextResponse.json(
          { success: false, error: "durationOverrideMinutes must be between 5 and 240" },
          { status: 400 }
        );
      }
      durationOverrideMinutes = parsedDur;
    }

    const todayStr = new Date().toISOString().split("T")[0];
    const isToday = date === todayStr;

    // Fetch verified available slots against holidays, operating hours, monthly calendars,
    // appointment type buffers, advance notice, slot blocks & active appointments
    const contextResult = await AppointmentDomainService.getAvailableSlotsWithContext({
      organizationId: clinicId,
      doctorId,
      date,
      branchId,
      appointmentTypeId,
      durationOverrideMinutes,
      maxSlots: 50,
      filterPastSlots: isToday,
    });

    let recommendations = undefined;
    if (includeAlternatives || contextResult.slots.length === 0) {
      recommendations = await AppointmentDomainService.getSchedulingRecommendations({
        organizationId: clinicId,
        doctorId,
        date,
        branchId,
        appointmentTypeId,
        durationOverrideMinutes,
      });
    }

    return NextResponse.json({
      success: true,
      doctorId,
      branchId: branchId ?? null,
      appointmentTypeId: appointmentTypeId ?? null,
      date,
      slots: contextResult.slots,
      unavailableCode: contextResult.unavailableCode ?? null,
      unavailableReason: contextResult.unavailableReason ?? null,
      effectiveDurationMinutes: contextResult.effectiveDurationMinutes,
      bufferMinutes: contextResult.bufferMinutes,
      minAdvanceNoticeHours: contextResult.minAdvanceNoticeHours,
      advanceBookingWindowDays: contextResult.advanceBookingWindowDays ?? null,
      recommendations: recommendations ?? null,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
