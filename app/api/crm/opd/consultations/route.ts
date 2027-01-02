import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { assertInBranchLimit, handleAuthError, requireOpdAccess } from "@/lib/auth-guard";
import {
  OpdConflictError,
  OpdDomainService,
  OpdLockedError,
  OpdNotFoundError,
  OpdValidationError,
} from "@/services/domain/opd-service";
import { TestOrderService } from "@/services/domain/test-order-service";
import { TherapyOrderService } from "@/services/domain/therapy-order-service";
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
      // Asked every half minute by an open form, so it answers with the changed forms only.
      const changedSince = searchParams.get("changedSince");
      if (changedSince) {
        const since = z.string().datetime().safeParse(changedSince);
        if (!since.success) {
          return NextResponse.json(
            { success: false, error: "Invalid changedSince" },
            { status: 400 }
          );
        }
        const changed = await OpdDomainService.listChangedConsultations(
          clinicId,
          appointmentId,
          new Date(since.data)
        );
        const visible = changed.filter(
          (row) =>
            !scope.isRestricted || !row.branchId || scope.allowedBranchIds.includes(row.branchId)
        );
        return NextResponse.json({ success: true, consultations: visible });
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
    const { clinicId, branchLimit, user, role } = await requireOpdAccess("draft", {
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

    const { autosave, ...input } = parsed.data;
    void autosave;
    // All OPD forms remain editable after initial save / finalization
    const consultation = await OpdDomainService.upsertConsultationWorkup(clinicId, input, {
      allowFinalized: true,
      actor: { id: user.id, email: user.email, role },
    });

    // Only a save that the person asked for. Half-typed orders must not reach reception.
    const isOrder = !autosave && input.workupReason === "GENERAL_OPD";
    const actor = { id: user.id, name: user.name, email: user.email, role };
    const [testOrders, therapyOrders] = isOrder
      ? await Promise.all([
          TestOrderService.syncAfterSave(clinicId, consultation.appointmentId, actor),
          TherapyOrderService.syncAfterSave(clinicId, consultation.appointmentId, actor),
        ])
      : [null, null];

    return NextResponse.json({
      success: true,
      consultation,
      testOrders,
      therapyOrders,
    });
  } catch (error) {
    if (error instanceof OpdNotFoundError) {
      return NextResponse.json({ success: false, error: error.message }, { status: 404 });
    }
    if (error instanceof OpdConflictError) {
      return NextResponse.json(
        { success: false, error: error.message, code: "CONFLICT", consultation: error.current },
        { status: 409 }
      );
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
