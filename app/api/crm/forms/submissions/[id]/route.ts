import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireClinicSession, handleAuthError } from "@/lib/auth-guard";
import { FormDomainService } from "@/services/domain/form-service";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { clinicId } = await requireClinicSession(
      { clinic: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false }
    );

    const { id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json({ success: false, error: "Invalid submission UUID" }, { status: 400 });
    }

    const record = await FormDomainService.getSubmissionById(clinicId, id);
    if (!record) {
      return NextResponse.json({ success: false, error: "Submission not found" }, { status: 404 });
    }

    return NextResponse.json(
      { success: true, record },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { clinicId } = await requireClinicSession(
      { appointment: ["create"] },
      { headers: request.headers, redirectIfUnauthorized: false }
    );

    const { id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json({ success: false, error: "Invalid submission UUID" }, { status: 400 });
    }

    const revoked = await FormDomainService.revokeSubmission(clinicId, id);
    if (!revoked) {
      return NextResponse.json(
        { success: false, error: "Pending submission not found or already submitted" },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true, submission: revoked });
  } catch (error) {
    return handleAuthError(error);
  }
}
