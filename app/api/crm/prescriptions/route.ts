import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  assertInBranchLimit,
  getEffectiveBranchScope,
  handleAuthError,
  requireOpdAccess,
} from "@/lib/auth-guard";
import { OpdDomainService } from "@/services/domain/opd-service";
import { PrescriptionDomainService } from "@/services/domain/prescription-service";
import { VisitExtractionSchema } from "@/lib/validations/clinical-ai";

const createPrescriptionApiSchema = z.object({
  doctorId: z.string().uuid("Invalid doctor UUID"),
  patientId: z.string().uuid("Invalid patient UUID"),
  appointmentId: z.string().uuid("Invalid appointment UUID").optional().nullable(),
  branchId: z.string().uuid("Invalid branch UUID").optional().nullable(),
  rawTranscript: z.string().optional().nullable(),
  extraction: VisitExtractionSchema,
});

export async function GET(request: NextRequest) {
  try {
    const { clinicId, role, user } = await requireOpdAccess("read", {
      headers: request.headers,
      redirectIfUnauthorized: false,
      pathname: request.nextUrl.pathname,
    });
    const scope = await getEffectiveBranchScope(clinicId, user.id, role);

    const { searchParams } = new URL(request.url);
    const patientId = searchParams.get("patientId") || undefined;
    const doctorId = searchParams.get("doctorId") || undefined;
    const branchIdParam = searchParams.get("branchId") || undefined;
    const branchId =
      branchIdParam && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(branchIdParam)
        ? branchIdParam
        : undefined;
    const status = (searchParams.get("status") as "DRAFT" | "APPROVED") || undefined;
    const limit = searchParams.get("limit") ? parseInt(searchParams.get("limit")!, 10) : 50;

    const data = await PrescriptionDomainService.listPrescriptions(clinicId, {
      patientId,
      doctorId,
      branchId,
      allowedBranchIds: scope.isRestricted ? scope.allowedBranchIds : undefined,
      status,
      limit,
    });

    return NextResponse.json({
      success: true,
      count: data.length,
      prescriptions: data,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { clinicId, role, user, branchLimit } = await requireOpdAccess("draft", {
      headers: request.headers,
      redirectIfUnauthorized: false,
      pathname: request.nextUrl.pathname,
    });
    const scope = await getEffectiveBranchScope(clinicId, user.id, role);

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid JSON request body" },
        { status: 400 }
      );
    }

    const parsed = createPrescriptionApiSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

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

    if (branchLimit) {
      const { appointmentId, branchId } = parsed.data;
      assertInBranchLimit(
        branchLimit,
        appointmentId
          ? await OpdDomainService.getAppointmentBranchId(clinicId, appointmentId)
          : branchId
      );
    }

    const prescription = await PrescriptionDomainService.createDraftPrescription({
      organizationId: clinicId,
      branchId: parsed.data.branchId,
      doctorId: parsed.data.doctorId,
      patientId: parsed.data.patientId,
      appointmentId: parsed.data.appointmentId,
      rawTranscript: parsed.data.rawTranscript,
      extraction: parsed.data.extraction,
      namesChecked: true,
    });

    return NextResponse.json(
      {
        success: true,
        prescription,
      },
      { status: 201 }
    );
  } catch (error) {
    return handleAuthError(error);
  }
}
