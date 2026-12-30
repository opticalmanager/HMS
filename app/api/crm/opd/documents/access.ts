import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { handleAuthError, requireOpdAccess } from "@/lib/auth-guard";
import type { DocumentActor } from "@/services/domain/patient-document-service";
import { PatientDomainError } from "@/services/domain/patient-service";

export async function openDocuments(request: NextRequest, action: "read" | "draft") {
  const { clinicId, branchLimit, scope, canApprove, user, role } = await requireOpdAccess(action, {
    headers: request.headers,
    redirectIfUnauthorized: false,
    pathname: request.nextUrl.pathname,
  });
  const actor: DocumentActor = {
    userId: user.id,
    role,
    userEmail: user.email,
    userName: user.name,
    canApprove,
  };
  // Files are the patient's own papers, so the branch limit counts for every restricted person.
  return {
    clinicId,
    actor,
    branchLimit: branchLimit ?? (scope.isRestricted ? scope.allowedBranchIds : null),
  };
}

export function documentError(error: unknown) {
  if (error instanceof PatientDomainError) {
    return NextResponse.json(
      { success: false, error: error.message, code: error.code },
      { status: error.status }
    );
  }
  return handleAuthError(error);
}
