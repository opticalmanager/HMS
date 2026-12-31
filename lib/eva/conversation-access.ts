import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import {
  getEffectiveBranchScope,
  getStaffAccessContext,
  handleAuthError,
  requireApiAccess,
} from "@/lib/auth-guard";
import {
  EvaConversationError,
  type EvaConversationOwner,
  type EvaFormAccess,
} from "@/services/domain/eva-conversation-service";
import { isMissingTable } from "@/services/domain/patient-document-service";

/** The signed-in person, with today's Staff Access. Nothing about them comes from the request. */
export async function requireConversationOwner(request: NextRequest) {
  const { clinicId, user, role } = await requireApiAccess(
    { clinic: ["read"] },
    {
      headers: request.headers,
      redirectIfUnauthorized: false,
      pathname: request.nextUrl.pathname,
      control: "canUseAiCopilot",
    }
  );
  const scope = await getEffectiveBranchScope(clinicId, user.id, role);
  const owner: EvaConversationOwner = {
    organizationId: clinicId,
    userId: user.id,
    branchLimit: scope.isRestricted ? scope.allowedBranchIds : null,
  };
  return { owner, role };
}

/** Which form states this person may see, from today's Staff Access. */
export async function readFormAccess(
  owner: EvaConversationOwner,
  role: Parameters<typeof getStaffAccessContext>[2]
): Promise<EvaFormAccess> {
  const { allowedPages } = await getStaffAccessContext(owner.organizationId, owner.userId, role);
  const hasPage = (page: string) => role === "owner" || allowedPages.includes(page);
  return {
    opd: hasPage("opd"),
    billing: hasPage("billing"),
    appointments: hasPage("appointments"),
  };
}

export const invalidRequest = () =>
  NextResponse.json({ success: false, error: "Validation failed" }, { status: 400 });

export function conversationError(error: unknown) {
  if (error instanceof EvaConversationError) {
    return NextResponse.json(
      { success: false, error: error.message, code: error.code },
      { status: error.status }
    );
  }
  if (isMissingTable(error)) {
    return NextResponse.json(
      {
        success: false,
        error:
          "Saved conversations are not switched on yet. The database update 0016 is still to be applied.",
        code: "NOT_SET_UP",
      },
      { status: 503 }
    );
  }
  return handleAuthError(error);
}
