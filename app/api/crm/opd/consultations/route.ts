import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError, getEffectiveBranchScope } from "@/lib/auth-guard";
import {
  OpdDomainService,
  OpdNotFoundError,
  OpdValidationError,
} from "@/services/domain/opd-service";
import { upsertOpdConsultationSchema } from "@/lib/validations/opd-workup";

export async function GET(request: NextRequest) {
  try {
    const { clinicId, role, user } = await requireApiAccess(
      { prescription: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );
    const scope = await getEffectiveBranchScope(clinicId, user.id, role);

    const { searchParams } = new URL(request.url);
    const appointmentId = searchParams.get("appointmentId");
    const patientId = searchParams.get("patientId");

    if (appointmentId) {
      if (!z.string().uuid().safeParse(appointmentId).success) {
        return NextResponse.json(
          { success: false, error: "Invalid appointmentId UUID" },
          { status: 400 }
        );
      }
      const result = await OpdDomainService.getConsultationByAppointment(
        clinicId,
        appointmentId
      );
      if (
        scope.isRestricted &&
        result.consultation?.branchId &&
        !scope.allowedBranchIds.includes(result.consultation.branchId)
      ) {
        return NextResponse.json(
          { success: false, error: "Forbidden: Consultation belongs to another branch" },
          { status: 403 }
        );
      }
      return NextResponse.json({
        success: true,
        ...result,
      });
    }

    if (patientId) {
      if (!z.string().uuid().safeParse(patientId).success) {
        return NextResponse.json(
          { success: false, error: "Invalid patientId UUID" },
          { status: 400 }
        );
      }
      const history = await OpdDomainService.listPatientWorkupHistory(
        clinicId,
        patientId
      );
      return NextResponse.json({
        success: true,
        history,
      });
    }

    return NextResponse.json(
      { success: false, error: "appointmentId or patientId query parameter is required" },
      { status: 400 }
    );
  } catch (error) {
    if (error instanceof OpdNotFoundError) {
      return NextResponse.json({ success: false, error: error.message }, { status: 404 });
    }
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { clinicId } = await requireApiAccess(
      { prescription: ["draft"] },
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

    const parsed = upsertOpdConsultationSchema.safeParse(body);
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

    const consultation = await OpdDomainService.upsertConsultationWorkup(
      clinicId,
      parsed.data
    );

    return NextResponse.json({
      success: true,
      consultation,
    });
  } catch (error) {
    if (error instanceof OpdNotFoundError) {
      return NextResponse.json({ success: false, error: error.message }, { status: 404 });
    }
    if (error instanceof OpdValidationError) {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }
    return handleAuthError(error);
  }
}
