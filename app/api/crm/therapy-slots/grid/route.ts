import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { branches } from "@/db/schema/branches";
import { requireApiAccess, handleAuthError, getEffectiveBranchScope } from "@/lib/auth-guard";
import { TherapySlotService, TherapySlotError } from "@/services/domain/therapy-slot-service";

export async function GET(request: NextRequest) {
  try {
    const { clinicId, user, role } = await requireApiAccess(
      { appointment: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );
    const scope = await getEffectiveBranchScope(clinicId, user.id, role);
    const { searchParams } = request.nextUrl;

    const rawBranchId = searchParams.get("branchId") || "";
    const isAllMode = !rawBranchId || rawBranchId === "all";

    const rawDate = searchParams.get("date") || "";
    const dateStr = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
      ? rawDate
      : new Intl.DateTimeFormat("en-CA", {
          timeZone: "Asia/Kolkata",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).format(new Date());

    if (isAllMode) {
      const branchMatrices = await TherapySlotService.getMultiBranchMatrices(
        clinicId,
        scope.isRestricted ? scope.allowedBranchIds : undefined,
        dateStr
      );
      return NextResponse.json({
        success: true,
        mode: "MULTI_BRANCH",
        date: dateStr,
        branches: branchMatrices,
        matrix: branchMatrices[0]?.matrix ?? null,
      });
    }

    if (!z.string().uuid().safeParse(rawBranchId).success) {
      return NextResponse.json({ success: false, error: "Invalid branchId" }, { status: 400 });
    }
    if (scope.isRestricted && !scope.allowedBranchIds.includes(rawBranchId)) {
      return NextResponse.json(
        { success: false, error: "Forbidden: You do not have access to this branch." },
        { status: 403 }
      );
    }

    const conds = [eq(branches.organizationId, clinicId), eq(branches.isActive, true)];
    if (scope.isRestricted) {
      conds.push(inArray(branches.id, scope.allowedBranchIds));
    }

    const [matrix, allBranches] = await Promise.all([
      TherapySlotService.getDayMatrix(clinicId, rawBranchId, dateStr),
      db
        .select({ id: branches.id, name: branches.name, branchCode: branches.branchCode })
        .from(branches)
        .where(and(...conds))
        .orderBy(asc(branches.createdAt)),
    ]);

    const currentBranch = allBranches.find((b) => b.id === rawBranchId);

    return NextResponse.json({
      success: true,
      mode: "SINGLE_BRANCH",
      date: dateStr,
      matrix,
      availableBranches: allBranches,
      branches: [
        {
          branchId: rawBranchId,
          branchName: currentBranch?.name || "Branch",
          branchCode: currentBranch?.branchCode || "",
          matrix,
        },
      ],
    });
  } catch (error) {
    if (error instanceof TherapySlotError) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code },
        { status: error.status }
      );
    }
    return handleAuthError(error);
  }
}
