import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError, getEffectiveBranchScope } from "@/lib/auth-guard";
import { AuditService } from "@/services/domain/audit-service";
import {
  PrescriptionDomainService,
  AlreadyApprovedError,
  PrescriptionNotFoundError,
} from "@/services/domain/prescription-service";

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
        { success: false, error: "Invalid prescription UUID" },
        { status: 400 }
      );
    }

    const scope = await getEffectiveBranchScope(clinicId, user.id, role);
    if (scope.isRestricted) {
      const existing = await PrescriptionDomainService.getPrescriptionById(clinicId, id);
      if (existing && (!existing.branchId || !scope.allowedBranchIds.includes(existing.branchId))) {
        return NextResponse.json(
          { success: false, error: "Forbidden: Prescription belongs to another branch" },
          { status: 403 }
        );
      }
    }

    try {
      const approved = await PrescriptionDomainService.approvePrescription({
        organizationId: clinicId,
        prescriptionId: id,
        approvedByUserId: user.id,
      });
      await AuditService.record({
        organizationId: clinicId,
        branchId: approved.branchId,
        actor: { id: user.id, email: user.email, role },
        action: "PRESCRIPTION_APPROVED",
        module: "opd",
        entityType: "prescription",
        entityId: approved.id,
      });

      return NextResponse.json({
        success: true,
        prescription: approved,
      });
    } catch (err: unknown) {
      if (err instanceof AlreadyApprovedError) {
        return NextResponse.json(
          { success: false, error: err.message, code: err.code },
          { status: 409 }
        );
      }
      if (err instanceof PrescriptionNotFoundError) {
        return NextResponse.json(
          { success: false, error: err.message, code: err.code },
          { status: 404 }
        );
      }
      throw err;
    }
  } catch (error) {
    return handleAuthError(error);
  }
}
