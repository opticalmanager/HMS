import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError } from "@/lib/auth-guard";
import { AppointmentDomainService } from "@/services/domain/appointment-service";
import { getLocalDateString } from "@/services/domain/schedule-service";

export async function GET(request: NextRequest) {
  try {
    const { clinicId } = await requireApiAccess(
      { appointment: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    const { searchParams } = new URL(request.url);
    const doctorId = searchParams.get("doctorId");
    const branchId = searchParams.get("branchId") || undefined;
    const appointmentTypeId = searchParams.get("appointmentTypeId") || undefined;
    const durationOverrideParam = searchParams.get("durationOverrideMinutes");
    const includeAlternatives = searchParams.get("includeAlternatives") === "true";
    const includeMatrix = searchParams.get("includeMatrix") === "true";
    const datesParam = searchParams.get("dates");
    const dateParam = searchParams.get("date");
    let date = dateParam || "";
    if (!date && !datesParam) {
      const clinicTimeZone = await AppointmentDomainService.getClinicTimeZone(clinicId);
      date = getLocalDateString(clinicTimeZone, new Date());
    }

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
    if (!datesParam && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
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

    if (datesParam) {
      const requestedDates = Array.from(
        new Set(
          datesParam
            .split(",")
            .map((d) => d.trim())
            .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
        )
      ).slice(0, 60);

      if (requestedDates.length === 0) {
        return NextResponse.json(
          { success: false, error: "At least one valid YYYY-MM-DD date is required in dates" },
          { status: 400 }
        );
      }

      const byDate = await AppointmentDomainService.getSlotsAndMatrixBatch({
        organizationId: clinicId,
        doctorId,
        dates: requestedDates,
        branchId,
        appointmentTypeId,
        durationOverrideMinutes,
        maxSlots: 50,
        includeMatrix,
      });

      return NextResponse.json(
        {
          success: true,
          doctorId,
          branchId: branchId ?? null,
          appointmentTypeId: appointmentTypeId ?? null,
          byDate,
        },
        {
          headers: {
            "Cache-Control": "no-store, max-age=0",
          },
        }
      );
    }

    const batchResult = await AppointmentDomainService.getSlotsAndMatrixBatch({
      organizationId: clinicId,
      doctorId,
      dates: [date],
      branchId,
      appointmentTypeId,
      durationOverrideMinutes,
      maxSlots: 50,
      includeMatrix,
    });
    const contextResult = batchResult[date] ?? {
      slots: [],
      unavailableCode: "INVALID_DATE",
      unavailableReason: "Invalid calendar date.",
      effectiveDurationMinutes: durationOverrideMinutes ?? 15,
      bufferMinutes: 0,
      minAdvanceNoticeHours: 0,
      matrixSlots: includeMatrix ? [] : undefined,
    };
    const matrixSlots = includeMatrix ? contextResult.matrixSlots ?? [] : undefined;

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

    return NextResponse.json(
      {
        success: true,
        doctorId,
        branchId: branchId ?? null,
        appointmentTypeId: appointmentTypeId ?? null,
        date,
        slots: contextResult.slots,
        ...(matrixSlots ? { matrixSlots } : {}),
        unavailableCode: contextResult.unavailableCode ?? null,
        unavailableReason: contextResult.unavailableReason ?? null,
        effectiveDurationMinutes: contextResult.effectiveDurationMinutes,
        bufferMinutes: contextResult.bufferMinutes,
        minAdvanceNoticeHours: contextResult.minAdvanceNoticeHours,
        advanceBookingWindowDays: contextResult.advanceBookingWindowDays ?? null,
        recommendations: recommendations ?? null,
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
