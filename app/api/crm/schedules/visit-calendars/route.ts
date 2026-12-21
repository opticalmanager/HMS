import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError, ForbiddenError } from "@/lib/auth-guard";
import { ScheduleService, ScheduleValidationError } from "@/services/domain/schedule-service";
import { DoctorService } from "@/services/domain/doctor-service";
import {
  upsertMonthlyVisitCalendarSchema,
  publishMonthlyVisitCalendarSchema,
  cancelMonthlyVisitSchema,
  monthRegex,
} from "@/lib/validations/master-data";

export async function GET(request: NextRequest) {
  try {
    const { clinicId } = await requireApiAccess(
      { schedule: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    const { searchParams } = new URL(request.url);
    const doctorId = searchParams.get("doctorId") || undefined;
    const branchId = searchParams.get("branchId") || undefined;
    const calendarMonth = searchParams.get("calendarMonth") || undefined;
    const statusParam = searchParams.get("status") || undefined;
    const visitTypeParam = searchParams.get("visitType") || undefined;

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
    if (calendarMonth && !monthRegex.test(calendarMonth)) {
      return NextResponse.json(
        { success: false, error: "Invalid calendarMonth format (expected YYYY-MM)" },
        { status: 400 }
      );
    }

    const status =
      statusParam && ["DRAFT", "PUBLISHED", "CANCELLED"].includes(statusParam)
        ? (statusParam as "DRAFT" | "PUBLISHED" | "CANCELLED")
        : undefined;
    const visitType =
      visitTypeParam && ["SCHEDULED_VISIT", "OUTSTATION"].includes(visitTypeParam)
        ? (visitTypeParam as "SCHEDULED_VISIT" | "OUTSTATION")
        : undefined;

    const calendars = await ScheduleService.listMonthlyVisitCalendars(clinicId, {
      doctorId,
      branchId,
      calendarMonth,
      status,
      visitType,
    });

    return NextResponse.json({
      success: true,
      count: calendars.length,
      calendars,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}

async function handleUpsert(request: NextRequest) {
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

    const parsed = upsertMonthlyVisitCalendarSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    if (role === "doctor") {
      const ownDoc = await DoctorService.getDoctorByUserId(clinicId, user.id);
      if (!ownDoc || ownDoc.id !== parsed.data.doctorId) {
        throw new ForbiddenError("Doctors may only manage their own monthly visit calendars.");
      }
    }

    try {
      const result = await ScheduleService.upsertMonthlyVisitCalendar(
        clinicId,
        parsed.data,
        user.id
      );
      return NextResponse.json(
        {
          success: true,
          calendar: result.calendar,
          isPublishedOnTime: result.isPublishedOnTime,
          targetPublishDate: result.targetPublishDate,
        },
        { status: request.method === "POST" ? 201 : 200 }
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

export async function POST(request: NextRequest) {
  return handleUpsert(request);
}

export async function PUT(request: NextRequest) {
  return handleUpsert(request);
}

const patchActionSchema = z.discriminatedUnion("action", [
  publishMonthlyVisitCalendarSchema.extend({ action: z.literal("PUBLISH") }),
  cancelMonthlyVisitSchema.extend({ action: z.literal("CANCEL_VISIT") }),
]);

export async function PATCH(request: NextRequest) {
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

    const parsed = patchActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const existing = await ScheduleService.getMonthlyVisitCalendarById(clinicId, parsed.data.id);
    if (!existing) {
      return NextResponse.json(
        { success: false, error: "Monthly visit calendar not found" },
        { status: 404 }
      );
    }

    if (role === "doctor") {
      const ownDoc = await DoctorService.getDoctorByUserId(clinicId, user.id);
      if (!ownDoc || ownDoc.id !== existing.doctorId) {
        throw new ForbiddenError("Doctors may only modify their own monthly visit calendars.");
      }
    }

    try {
      if (parsed.data.action === "PUBLISH") {
        const result = await ScheduleService.publishMonthlyVisitCalendar(
          clinicId,
          parsed.data.id,
          user.id,
          parsed.data.publishedAt ? new Date(parsed.data.publishedAt) : undefined
        );
        return NextResponse.json({
          success: true,
          calendar: result!.calendar,
          isPublishedOnTime: result!.isPublishedOnTime,
          targetPublishDate: result!.targetPublishDate,
        });
      }

      const cancelResult = await ScheduleService.cancelMonthlyVisit(
        clinicId,
        parsed.data,
        user.id
      );
      return NextResponse.json({
        success: true,
        ...cancelResult,
      });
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
    const { clinicId, role, user } = await requireApiAccess(
      { schedule: ["manage_own"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    if (!id || !z.string().uuid().safeParse(id).success) {
      return NextResponse.json(
        { success: false, error: "Valid calendar UUID ('id' query param) is required" },
        { status: 400 }
      );
    }

    const existing = await ScheduleService.getMonthlyVisitCalendarById(clinicId, id);
    if (!existing) {
      return NextResponse.json(
        { success: false, error: "Monthly visit calendar not found" },
        { status: 404 }
      );
    }

    if (role === "doctor") {
      const ownDoc = await DoctorService.getDoctorByUserId(clinicId, user.id);
      if (!ownDoc || ownDoc.id !== existing.doctorId) {
        throw new ForbiddenError("Doctors may only delete their own monthly visit calendars.");
      }
    }

    try {
      await ScheduleService.deleteMonthlyVisitCalendar(clinicId, id);
      return NextResponse.json({ success: true, message: "Monthly visit calendar deleted" });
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
