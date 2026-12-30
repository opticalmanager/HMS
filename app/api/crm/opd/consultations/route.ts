import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { assertInBranchLimit, handleAuthError, requireOpdAccess } from "@/lib/auth-guard";
import {
  OpdDomainService,
  OpdLockedError,
  OpdNotFoundError,
  OpdValidationError,
} from "@/services/domain/opd-service";
import { upsertOpdConsultationSchema } from "@/lib/validations/opd-workup";

export async function GET(request: NextRequest) {
  try {
    const { clinicId, scope, branchLimit } = await requireOpdAccess("read", {
      headers: request.headers,
      redirectIfUnauthorized: false,
      pathname: request.nextUrl.pathname,
    });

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
      if (branchLimit) {
        assertInBranchLimit(
          branchLimit,
          await OpdDomainService.getAppointmentBranchId(clinicId, appointmentId)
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
        patientId,
        { allowedBranchIds: branchLimit ?? undefined }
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
    const { clinicId, branchLimit, canApprove } = await requireOpdAccess("draft", {
      headers: request.headers,
      redirectIfUnauthorized: false,
      pathname: request.nextUrl.pathname,
    });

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

    if (branchLimit) {
      const { appointmentId } = parsed.data;
      assertInBranchLimit(
        branchLimit,
        appointmentId
          ? await OpdDomainService.getAppointmentBranchId(clinicId, appointmentId)
          : null
      );
    }

    const consultation = await OpdDomainService.upsertConsultationWorkup(
      clinicId,
      parsed.data,
      { allowFinalized: canApprove }
    );

    return NextResponse.json({
      success: true,
      consultation,
    });
  } catch (error) {
    if (error instanceof OpdNotFoundError) {
      return NextResponse.json({ success: false, error: error.message }, { status: 404 });
    }
    if (error instanceof OpdLockedError) {
      return NextResponse.json({ success: false, error: error.message }, { status: 409 });
    }
    if (error instanceof OpdValidationError) {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }
    return handleAuthError(error);
  }
}
