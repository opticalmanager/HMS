import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError, getEffectiveBranchScope } from "@/lib/auth-guard";
import {
  AppointmentDomainService,
  SchedulingRuleError,
} from "@/services/domain/appointment-service";

const completeConsultationSchema = z.object({
  consultationNotes: z.string().trim().optional().nullable(),
  diagnosisSummary: z.string().trim().optional().nullable(),
  treatmentPlan: z.string().trim().optional().nullable(),
  recommendedFollowUpDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Format: YYYY-MM-DD")
    .optional()
    .nullable(),
  recommendedFollowUpTypeCode: z.string().trim().optional().nullable(),
  autoScheduleFollowUp: z.boolean().default(false),
});

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    const { clinicId, role, user } = await requireApiAccess(
      { appointment: ["update"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname, control: "canManageAppointments" }
    );

    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json(
        { success: false, error: "Invalid appointment UUID" },
        { status: 400 }
      );
    }

    const scope = await getEffectiveBranchScope(clinicId, user.id, role);
    if (scope.isRestricted) {
      const existing = await AppointmentDomainService.getAppointmentById(clinicId, id);
      if (existing && (!existing.branchId || !scope.allowedBranchIds.includes(existing.branchId))) {
        return NextResponse.json(
          { success: false, error: "Forbidden: Appointment belongs to another branch" },
          { status: 403 }
        );
      }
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

    const parsed = completeConsultationSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    try {
      const result = await AppointmentDomainService.completeConsultation(
        clinicId,
        id,
        parsed.data,
        {
          userId: user.id,
          role,
          userEmail: user.email,
        }
      );
      if (!result) {
        return NextResponse.json(
          { success: false, error: "Appointment not found", code: "NOT_FOUND" },
          { status: 404 }
        );
      }

      return NextResponse.json({
        success: true,
        ...result,
      });
    } catch (err) {
      if (err instanceof SchedulingRuleError) {
        return NextResponse.json(
          { success: false, error: err.message, code: err.code },
          { status: err.status }
        );
      }
      throw err;
    }
  } catch (error) {
    return handleAuthError(error);
  }
}
