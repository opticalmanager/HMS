import { NextResponse, type NextRequest } from "next/server";
import { and, asc, eq, inArray } from "drizzle-orm";
import {
  requireApiAccess,
  handleAuthError,
  getStaffAccessContext,
  roleHasPermission,
} from "@/lib/auth-guard";
import { db } from "@/lib/drizzle";
import { branches } from "@/db/schema/branches";

export async function GET(request: NextRequest) {
  try {
    const { clinicId, role, user, memberId } = await requireApiAccess({
      headers: request.headers,
      redirectIfUnauthorized: false, pathname: request.nextUrl.pathname,
    });

    const access = await getStaffAccessContext(clinicId, user.id, role);

    const branchIds = Array.isArray(access.allowedBranchIds)
      ? access.allowedBranchIds
      : [];

    const allowedBranches =
      branchIds.length > 0
        ? await db
            .select({
              id: branches.id,
              name: branches.name,
              branchCode: branches.branchCode,
            })
            .from(branches)
            .where(
              and(
                eq(branches.organizationId, clinicId),
                inArray(branches.id, branchIds)
              )
            )
            .orderBy(asc(branches.createdAt))
        : [];

    return NextResponse.json(
      {
        success: true,
        clinicId,
        memberId,
        userId: user.id,
        role,
        ...access,
        allowedBranches,
        canReadTeam: roleHasPermission(role, { team: ["read"] }),
        canManageTeam: roleHasPermission(role, { team: ["update_role"] }),
      },
      {
        headers: {
          "Cache-Control": "private, no-store",
          Vary: "Cookie",
        },
      }
    );
  } catch (error) {
    return handleAuthError(error);
  }
}
