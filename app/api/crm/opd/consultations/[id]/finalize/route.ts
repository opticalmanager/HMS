import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError, getEffectiveBranchScope } from "@/lib/auth-guard";
import {
  OpdDomainService,
  OpdNotFoundError,
} from "@/services/domain/opd-service";
import { TestOrderService } from "@/services/domain/test-order-service";
import { TherapyOrderService } from "@/services/domain/therapy-order-service";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { clinicId, user, role } = await requireApiAccess(
      { prescription: ["approve"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname, control: "canApprovePrescriptions" }
    );

    const { id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json(
        { success: false, error: "Invalid consultation UUID" },
        { status: 400 }
      );
    }

    const scope = await getEffectiveBranchScope(clinicId, user.id, role);
    const consultation = await OpdDomainService.finalizeConsultationWorkup(
      clinicId,
      id,
      scope.isRestricted ? scope.allowedBranchIds : null
    );

    // Finalizing closes every form of the visit, so this looks for the General OPD form itself.
    const actor = { id: user.id, name: user.name, email: user.email, role };
    const visitId = consultation.appointmentId;
    const testOrders = await TestOrderService.syncAfterSave(clinicId, visitId, actor);
    const therapyOrders = await TherapyOrderService.syncAfterSave(clinicId, visitId, actor);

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
    return handleAuthError(error);
  }
}
