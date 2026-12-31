import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handleAuthError, requireOpdAccess } from "@/lib/auth-guard";
import { saveRxDraftSchema } from "@/lib/validations/rx-draft";
import { OpdNotFoundError } from "@/services/domain/opd-service";
import { isMissingTable } from "@/services/domain/patient-document-service";
import { RxDraftConflictError, RxDraftService } from "@/services/domain/rx-draft-service";

async function open(request: NextRequest, action: "read" | "draft", appointmentId: string) {
  const { clinicId, user, branchLimit, scope } = await requireOpdAccess(action, {
    headers: request.headers,
    redirectIfUnauthorized: false,
    pathname: request.nextUrl.pathname,
  });
  await RxDraftService.assertAppointment(
    clinicId,
    appointmentId,
    branchLimit ?? (scope.isRestricted ? scope.allowedBranchIds : null)
  );
  return { clinicId, userId: user.id };
}

function draftError(error: unknown) {
  if (error instanceof RxDraftConflictError) {
    return NextResponse.json(
      { success: false, error: error.message, code: "CONFLICT", ...error.current },
      { status: 409 }
    );
  }
  if (error instanceof OpdNotFoundError) {
    return NextResponse.json({ success: false, error: error.message }, { status: 404 });
  }
  if (isMissingTable(error)) {
    return NextResponse.json(
      {
        success: false,
        error: "Shared prescription drafts are not switched on yet. The database update 0015 is still to be applied.",
        code: "NOT_SET_UP",
      },
      { status: 503 }
    );
  }
  return handleAuthError(error);
}

const invalid = () =>
  NextResponse.json({ success: false, error: "Validation failed" }, { status: 400 });

const idFrom = (request: NextRequest) =>
  z.string().uuid().safeParse(request.nextUrl.searchParams.get("appointmentId"));

export async function GET(request: NextRequest) {
  try {
    const id = idFrom(request);
    if (!id.success) return invalid();
    const { clinicId } = await open(request, "read", id.data);
    const found = await RxDraftService.get(clinicId, id.data);
    return NextResponse.json({ success: true, draft: null, updatedAt: null, ...found });
  } catch (error) {
    return draftError(error);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const parsed = saveRxDraftSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return invalid();
    const { clinicId, userId } = await open(request, "draft", parsed.data.appointmentId);
    const saved = await RxDraftService.save(clinicId, userId, parsed.data);
    return NextResponse.json({ success: true, ...saved });
  } catch (error) {
    return draftError(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const id = idFrom(request);
    if (!id.success) return invalid();
    const { clinicId } = await open(request, "draft", id.data);
    await RxDraftService.remove(clinicId, id.data);
    return NextResponse.json({ success: true });
  } catch (error) {
    return draftError(error);
  }
}
