import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError } from "@/lib/auth-guard";
import { WaitlistService } from "@/services/domain/waitlist-service";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    const { clinicId } = await requireApiAccess(
      { waitlist: ["manage"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json({ success: false, error: "Invalid waitlist UUID" }, { status: 400 });
    }

    const reason = new URL(request.url).searchParams.get("reason") || undefined;
    const cancelled = await WaitlistService.cancelWaitlistEntry(clinicId, id, reason);
    if (!cancelled) {
      return NextResponse.json(
        { success: false, error: "Waitlist entry not found", code: "NOT_FOUND" },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true, entry: cancelled });
  } catch (error) {
    return handleAuthError(error);
  }
}
