import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  assertBranchInScope,
  ForbiddenError,
  handleAuthError,
  requireApiAccess,
} from "@/lib/auth-guard";
import { DoctorBreakService } from "@/services/domain/doctor-break-service";
import { DoctorService } from "@/services/domain/doctor-service";
import { ScheduleValidationError } from "@/services/domain/schedule-service";

const MAX_DAYS = 92;
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), "Enter a valid date");
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a valid time");

const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;

const rangeSchema = z
  .object({ from: date, to: date, branchId: z.string().uuid().nullable() })
  .refine((v) => v.from <= v.to && daysBetween(v.from, v.to) <= MAX_DAYS, "Choose a shorter period");

const breakSchema = z
  .object({
    doctorIds: z.array(z.string().uuid()).min(1).max(100),
    branchId: z.string().uuid().nullable(),
    startDate: date,
    endDate: date,
    startTime: time.nullable(),
    endTime: time.nullable(),
    reason: z.string().trim().min(1).max(300),
    dryRun: z.boolean(),
    notifyPatients: z.boolean(),
  })
  .strict()
  .refine((v) => v.startDate <= v.endDate, "The end date is before the start date")
  .refine((v) => daysBetween(v.startDate, v.endDate) < MAX_DAYS, `Choose at most ${MAX_DAYS} days`)
  .refine((v) => Boolean(v.startTime) === Boolean(v.endTime), "Enter both times")
  .refine(
    (v) => !v.startTime || !v.endTime || v.startTime < v.endTime,
    "The end time must be after the start time"
  );

const invalid = (error: z.ZodError) =>
  NextResponse.json(
    { success: false, error: error.issues[0]?.message || "Validation failed" },
    { status: 400 }
  );

export async function GET(request: NextRequest) {
  try {
    const { clinicId, scope } = await requireApiAccess(
      { schedule: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );
    const query = request.nextUrl.searchParams;
    const parsed = rangeSchema.safeParse({
      from: query.get("from"),
      to: query.get("to"),
      branchId: query.get("branchId") || null,
    });
    if (!parsed.success) return invalid(parsed.error);
    const { from, to, branchId } = parsed.data;
    if (branchId) assertBranchInScope(scope, branchId);
    const breaks = await DoctorBreakService.list(clinicId, {
      from,
      to,
      branchIds: branchId ? [branchId] : scope.isRestricted ? scope.allowedBranchIds : null,
    });
    return NextResponse.json({ success: true, breaks }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { clinicId, role, user, scope } = await requireApiAccess(
      { schedule: ["manage_own"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );
    const parsed = breakSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return invalid(parsed.error);
    const input = parsed.data;

    if (role === "doctor") {
      const own = await DoctorService.getDoctorByUserId(clinicId, user.id);
      if (!own || input.doctorIds.some((id) => id !== own.id)) {
        throw new ForbiddenError("Doctors may only block their own time. Choose your own name.");
      }
    }
    if (scope.isRestricted && !(role === "doctor" && !input.branchId)) {
      if (!input.branchId) {
        throw new ForbiddenError("Choose one of your branches at the top of the page first.");
      }
      assertBranchInScope(scope, input.branchId);
    }

    const { conflicts, created } = await DoctorBreakService.plan(clinicId, input, {
      userId: user.id,
      role,
      userEmail: user.email,
    });
    return NextResponse.json(
      {
        success: true,
        created,
        conflicts: conflicts.map(({ appointmentId, patientName, appointmentDate, timeSlot }) => ({
          appointmentId,
          patientName,
          appointmentDate,
          timeSlot,
        })),
      },
      { status: input.dryRun ? 200 : 201 }
    );
  } catch (error) {
    if (error instanceof ScheduleValidationError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return handleAuthError(error);
  }
}
