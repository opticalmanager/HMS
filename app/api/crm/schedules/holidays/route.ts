import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError } from "@/lib/auth-guard";
import {
  ScheduleService,
  ScheduleValidationError,
  ScheduleConflictError,
} from "@/services/domain/schedule-service";
import { createClinicHolidaySchema, dateRegex } from "@/lib/validations/master-data";

export async function GET(request: NextRequest) {
  try {
    const { clinicId } = await requireApiAccess(
      { schedule: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    const { searchParams } = new URL(request.url);
    const branchId = searchParams.get("branchId") || undefined;
    const fromDate = searchParams.get("fromDate") || undefined;
    const toDate = searchParams.get("toDate") || undefined;
    const holidayTypeParam = searchParams.get("holidayType") || undefined;
    const includeInactive = searchParams.get("includeInactive") === "true";

    if (branchId && !z.string().uuid().safeParse(branchId).success) {
      return NextResponse.json(
        { success: false, error: "Invalid branchId UUID query parameter" },
        { status: 400 }
      );
    }
    if ((fromDate && !dateRegex.test(fromDate)) || (toDate && !dateRegex.test(toDate))) {
      return NextResponse.json(
        { success: false, error: "Invalid fromDate or toDate format (expected YYYY-MM-DD)" },
        { status: 400 }
      );
    }

    const holidayType =
      holidayTypeParam &&
      ["NATIONAL_PUBLIC", "BRANCH_CLOSURE", "EMERGENCY_CLOSURE"].includes(holidayTypeParam)
        ? (holidayTypeParam as "NATIONAL_PUBLIC" | "BRANCH_CLOSURE" | "EMERGENCY_CLOSURE")
        : undefined;

    const holidays = await ScheduleService.listHolidays(clinicId, {
      branchId,
      fromDate,
      toDate,
      holidayType,
      includeInactive,
    });

    return NextResponse.json({
      success: true,
      count: holidays.length,
      holidays,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { clinicId, user } = await requireApiAccess(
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

    const parsed = createClinicHolidaySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    try {
      const result = await ScheduleService.createHoliday(clinicId, parsed.data, user.id);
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
      if (err instanceof ScheduleConflictError) {
        return NextResponse.json(
          { success: false, error: err.message, code: err.code },
          { status: 409 }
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
    const { clinicId } = await requireApiAccess(
      { schedule: ["manage_all"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    if (!id || !z.string().uuid().safeParse(id).success) {
      return NextResponse.json(
        { success: false, error: "Valid holiday UUID ('id' query param) is required" },
        { status: 400 }
      );
    }

    const removed = await ScheduleService.deleteHoliday(clinicId, id);
    if (!removed) {
      return NextResponse.json(
        { success: false, error: "Holiday or branch closure not found" },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      message: "Holiday / branch closure removed successfully",
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
