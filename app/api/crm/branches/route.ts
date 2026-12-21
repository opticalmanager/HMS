import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  requireApiAccess,
  handleAuthError,
  getEffectiveBranchScope,
} from "@/lib/auth-guard";
import {
  BranchService,
  BranchConflictError,
  BranchValidationError,
} from "@/services/domain/branch-service";
import {
  createBranchSchema,
  updateBranchSchema,
} from "@/lib/validations/master-data";

export async function GET(request: NextRequest) {
  try {
    const { clinicId, role, user } = await requireApiAccess(
      { branch: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    const { searchParams } = new URL(request.url);
    const activeOnly = searchParams.get("activeOnly") === "true";
    const branchTypeParam = searchParams.get("branchType");
    const branchType =
      branchTypeParam === "PRIMARY" || branchTypeParam === "OUTSTATION"
        ? branchTypeParam
        : undefined;

    const [allBranches, scope] = await Promise.all([
      BranchService.listBranches(clinicId, {
        isActiveOnly: activeOnly,
        branchType,
      }),
      getEffectiveBranchScope(clinicId, user.id, role),
    ]);

    const list = scope.isRestricted
      ? allBranches.filter((b) => scope.allowedBranchIds.includes(b.id))
      : allBranches;

    return NextResponse.json(
      {
        success: true,
        clinicId,
        role,
        dataScopeMode: scope.isRestricted ? "ASSIGNED_BRANCHES" : "ALL_BRANCHES",
        count: list.length,
        branches: list,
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

export async function POST(request: NextRequest) {
  try {
    const { clinicId } = await requireApiAccess(
      { branch: ["manage"] },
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

    const parsed = createBranchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    try {
      const created = await BranchService.createBranch(clinicId, parsed.data);
      return NextResponse.json({ success: true, branch: created }, { status: 201 });
    } catch (err) {
      if (err instanceof BranchConflictError) {
        return NextResponse.json(
          { success: false, error: err.message, code: err.code },
          { status: 409 }
        );
      }
      if (err instanceof BranchValidationError) {
        return NextResponse.json(
          { success: false, error: err.message, code: err.code },
          { status: 400 }
        );
      }
      throw err;
    }
  } catch (error) {
    return handleAuthError(error);
  }
}

const updateWithIdSchema = updateBranchSchema.extend({
  id: z.string().uuid("Invalid branch UUID"),
});

async function handleUpdate(request: NextRequest) {
  try {
    const { clinicId } = await requireApiAccess(
      { branch: ["manage"] },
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

    const parsed = updateWithIdSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    try {
      const { id, ...updates } = parsed.data;
      const updated = await BranchService.updateBranch(clinicId, id, updates);
      if (!updated) {
        return NextResponse.json(
          { success: false, error: "Branch not found" },
          { status: 404 }
        );
      }
      return NextResponse.json({ success: true, branch: updated });
    } catch (err) {
      if (err instanceof BranchConflictError) {
        return NextResponse.json(
          { success: false, error: err.message, code: err.code },
          { status: 409 }
        );
      }
      if (err instanceof BranchValidationError) {
        return NextResponse.json(
          { success: false, error: err.message, code: err.code },
          { status: 400 }
        );
      }
      throw err;
    }
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function PATCH(request: NextRequest) {
  return handleUpdate(request);
}

export async function PUT(request: NextRequest) {
  return handleUpdate(request);
}

export async function DELETE(request: NextRequest) {
  try {
    const { clinicId } = await requireApiAccess(
      { branch: ["manage"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    if (!id || !z.string().uuid().safeParse(id).success) {
      return NextResponse.json(
        { success: false, error: "Valid branch UUID ('id' query param) is required" },
        { status: 400 }
      );
    }

    try {
      const deactivated = await BranchService.deactivateBranch(clinicId, id);
      if (!deactivated) {
        return NextResponse.json(
          { success: false, error: "Branch not found" },
          { status: 404 }
        );
      }

      return NextResponse.json({
        success: true,
        message: "Branch deactivated successfully",
        branch: deactivated,
      });
    } catch (err) {
      if (err instanceof BranchConflictError) {
        return NextResponse.json(
          { success: false, error: err.message, code: err.code },
          { status: 409 }
        );
      }
      throw err;
    }
  } catch (error) {
    return handleAuthError(error);
  }
}
