import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError, getEffectiveBranchScope } from "@/lib/auth-guard";
import { createWaitlistEntrySchema } from "@/lib/validations/intake-waitlist";
import { WaitlistService, WaitlistDomainError } from "@/services/domain/waitlist-service";

export async function GET(request: NextRequest) {
  try {
    const { clinicId, role, user } = await requireApiAccess(
      { waitlist: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );
    const scope = await getEffectiveBranchScope(clinicId, user.id, role);

    const { searchParams } = new URL(request.url);
    const branchId = searchParams.get("branchId") || undefined;
    const status = searchParams.get("status") || undefined;
    const limit = searchParams.get("limit") ? parseInt(searchParams.get("limit")!, 10) : 100;

    if (branchId && branchId !== "all" && !z.string().uuid().safeParse(branchId).success) {
      return NextResponse.json({ success: false, error: "Invalid branchId UUID" }, { status: 400 });
    }

    if (
      scope.isRestricted &&
      branchId &&
      branchId !== "all" &&
      !scope.allowedBranchIds.includes(branchId)
    ) {
      return NextResponse.json({ success: true, count: 0, entries: [] });
    }

    const rawEntries = await WaitlistService.listWaitlistEntries(clinicId, {
      branchId,
      status,
      limit,
    });
    const entries = scope.isRestricted
      ? rawEntries.filter((e) => e.branchId && scope.allowedBranchIds.includes(e.branchId))
      : rawEntries;

    return NextResponse.json({
      success: true,
      count: entries.length,
      entries,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { clinicId, role, user } = await requireApiAccess(
      { waitlist: ["create"] },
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

    const parsed = createWaitlistEntrySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const scope = await getEffectiveBranchScope(clinicId, user.id, role);
    if (
      scope.isRestricted &&
      parsed.data.branchId &&
      !scope.allowedBranchIds.includes(parsed.data.branchId)
    ) {
      return NextResponse.json(
        { success: false, error: "Forbidden: You do not have access to this branch" },
        { status: 403 }
      );
    }

    try {
      const entry = await WaitlistService.addToWaitlist(clinicId, parsed.data, {
        userId: user.id,
        role,
      });
      return NextResponse.json({ success: true, entry }, { status: 201 });
    } catch (err) {
      if (err instanceof WaitlistDomainError) {
        return NextResponse.json(
          { success: false, error: err.message, code: err.code },
          { status: err.status }
        );
      }
      throw err;
    }
  } catch (error) {
    return handleAuthError(error);
  }
}
