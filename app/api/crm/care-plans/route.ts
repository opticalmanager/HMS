import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  requireApiAccess,
  handleAuthError,
  getEffectiveBranchScope,
} from "@/lib/auth-guard";
import {
  CarePlanDomainService,
  CarePlanValidationError,
  type CarePlanSource,
  type CarePlanStatus,
} from "@/services/domain/care-plan-service";

const createCarePlanSchema = z.object({
  patientId: z.string().uuid("Invalid patient UUID"),
  doctorId: z.string().uuid("Invalid doctor UUID"),
  branchId: z.string().uuid("Invalid branch UUID").nullable().optional(),
  appointmentTypeId: z.string().uuid("Invalid appointment type UUID").nullable().optional(),
  department: z.string().trim().min(1).max(120).nullable().optional(),
  planName: z.string().trim().min(1).max(160).nullable().optional(),
  diagnosis: z.string().trim().max(2000).nullable().optional(),
  notes: z.string().trim().max(4000).nullable().optional(),
  totalSessions: z.number().int().min(0).max(60).optional(),
  startDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Format: YYYY-MM-DD")
    .nullable()
    .optional(),
  endDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Format: YYYY-MM-DD")
    .nullable()
    .optional(),
  recurrencePattern: z
    .enum(["DAILY", "WEEKLY", "WEEKDAYS", "ALTERNATE", "CUSTOM_DATES"])
    .nullable()
    .optional(),
  packagePrice: z.union([z.number(), z.string()]).nullable().optional(),
  source: z.enum(["DIRECT", "OPD_PRESCRIPTION", "OPD_CONSULTATION"]).optional(),
  prescriptionId: z.string().uuid("Invalid prescription UUID").nullable().optional(),
  opdConsultationId: z.string().uuid("Invalid consultation UUID").nullable().optional(),
  therapiesJson: z
    .array(
      z.object({
        therapyName: z.string().trim().min(1),
        frequency: z.string().trim().optional(),
        duration: z.string().trim().optional(),
        instructions: z.string().trim().optional(),
      })
    )
    .optional(),
});

export async function GET(request: NextRequest) {
  try {
    const { clinicId, role, user } = await requireApiAccess(
      { appointment: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    const { searchParams } = new URL(request.url);
    const patientId = searchParams.get("patientId") || undefined;
    const doctorId = searchParams.get("doctorId") || undefined;
    const branchId = searchParams.get("branchId") || undefined;
    const statusParam = searchParams.get("status");
    const status: CarePlanStatus | undefined =
      statusParam === "DRAFT" ||
      statusParam === "ACTIVE" ||
      statusParam === "COMPLETED" ||
      statusParam === "CANCELLED"
        ? statusParam
        : undefined;
    const sourceParam = searchParams.get("source");
    const source: CarePlanSource | undefined =
      sourceParam === "DIRECT" ||
      sourceParam === "OPD_PRESCRIPTION" ||
      sourceParam === "OPD_CONSULTATION"
        ? sourceParam
        : undefined;
    const limit = searchParams.get("limit") ? parseInt(searchParams.get("limit")!, 10) : 100;

    if (patientId && !z.string().uuid().safeParse(patientId).success) {
      return NextResponse.json(
        { success: false, error: "Invalid patientId UUID" },
        { status: 400 }
      );
    }
    if (doctorId && doctorId !== "all" && !z.string().uuid().safeParse(doctorId).success) {
      return NextResponse.json(
        { success: false, error: "Invalid doctorId UUID" },
        { status: 400 }
      );
    }
    if (branchId && branchId !== "all" && !z.string().uuid().safeParse(branchId).success) {
      return NextResponse.json(
        { success: false, error: "Invalid branchId UUID" },
        { status: 400 }
      );
    }

    const scope = await getEffectiveBranchScope(clinicId, user.id, role);
    const carePlans = await CarePlanDomainService.listCarePlans(clinicId, {
      patientId,
      doctorId,
      branchId,
      allowedBranchIds: scope.isRestricted ? scope.allowedBranchIds : undefined,
      status,
      source,
      limit,
    });

    return NextResponse.json({
      success: true,
      clinicId,
      role,
      count: carePlans.length,
      carePlans,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { clinicId, role, user } = await requireApiAccess(
      { appointment: ["create"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    const body = await request.json().catch(() => null);
    const parsed = createCarePlanSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid care plan payload",
          code: "VALIDATION_ERROR",
        },
        { status: 400 }
      );
    }

    const scope = await getEffectiveBranchScope(clinicId, user.id, role);
    if (
      scope.isRestricted &&
      parsed.data.branchId &&
      !scope.allowedBranchIds.includes(parsed.data.branchId)
    ) {
      return NextResponse.json(
        { success: false, error: "Forbidden: You do not have access to this branch" },
        { status: 403 }
      );
    }

    const carePlan = await CarePlanDomainService.createCarePlan(clinicId, parsed.data, {
      userId: user.id,
      role,
      userEmail: user.email,
    });

    return NextResponse.json({ success: true, carePlan }, { status: 201 });
  } catch (error) {
    if (error instanceof CarePlanValidationError) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code },
        { status: error.status }
      );
    }
    return handleAuthError(error);
  }
}
