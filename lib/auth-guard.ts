import "server-only";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { auth } from "./auth";
import { clinicRoles, type ClinicRole } from "./auth-permissions";
import { getOrSetCache, invalidateCachePrefix } from "./server-cache";

const AUTH_META_TTL_MS = 30_000;

export function invalidateStaffAuthCache(clinicId: string, userId?: string): void {
  invalidateCachePrefix(`clinic:${clinicId}:staff_access:`);
  if (userId) {
    invalidateCachePrefix(`auth:member:${userId}:`);
  }
}

export class ClinicAuthError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 401, code = "UNAUTHORIZED") {
    super(message);
    this.name = "ClinicAuthError";
    this.status = status;
    this.code = code;
  }
}

export class UnauthorizedError extends ClinicAuthError {
  constructor(message = "Authentication required. No active session found.") {
    super(message, 401, "UNAUTHENTICATED");
    this.name = "UnauthorizedError";
  }
}

export class NoActiveClinicError extends ClinicAuthError {
  constructor(message = "No active clinic organization selected. Please complete onboarding.") {
    super(message, 409, "NO_ACTIVE_CLINIC");
    this.name = "NoActiveClinicError";
  }
}

export class ForbiddenError extends ClinicAuthError {
  constructor(message = "Access forbidden: Insufficient permissions for role") {
    super(message, 403, "FORBIDDEN");
    this.name = "ForbiddenError";
  }
}

export function handleAuthError(err: unknown): NextResponse {
  if (typeof err === "object" && err !== null && "digest" in err) {
    throw err;
  }
  if (err instanceof ClinicAuthError) {
    return NextResponse.json(
      { success: false, error: err.message, code: err.code },
      { status: err.status }
    );
  }
  const message = err instanceof Error ? err.message : "Internal server error";
  return NextResponse.json(
    { success: false, error: message, code: "INTERNAL_ERROR" },
    { status: 500 }
  );
}

export type PermissionCheck = Record<string, string[]>;

export interface RequireClinicSessionOptions {
  headers?: Headers;
  redirectIfUnauthorized?: boolean;
  permission?: PermissionCheck;
  // Optional pre-resolved session for unit testing and internal server-to-server contexts
  session?: {
    user: {
      id: string;
      email: string;
      name: string;
      [key: string]: unknown;
    };
    session: {
      id: string;
      userId: string;
      activeOrganizationId?: string | null;
      [key: string]: unknown;
    };
  } | null;
  // Optional pre-resolved role for unit testing
  role?: ClinicRole;
  memberId?: string;
}

export interface ClinicSessionResult {
  user: {
    id: string;
    email: string;
    name: string;
    [key: string]: unknown;
  };
  session: {
    id: string;
    userId: string;
    activeOrganizationId?: string | null;
    [key: string]: unknown;
  };
  clinicId: string;
  role: ClinicRole;
  memberId: string;
}

/**
 * Validates the Better Auth session and ensures the user belongs to an active clinic organization.
 * Enforces RBAC permissions through Better Auth's hasPermission API and custom access control matrices.
 * Never trusts client-supplied organizationId/clinicId.
 */
export async function requireClinicSession(
  permissionOrOptions?: PermissionCheck | RequireClinicSessionOptions,
  maybeOptions?: RequireClinicSessionOptions
): Promise<ClinicSessionResult> {
  let permission: PermissionCheck | undefined;
  let options: RequireClinicSessionOptions | undefined;

  if (
    permissionOrOptions &&
    ("permission" in permissionOrOptions ||
      "headers" in permissionOrOptions ||
      "redirectIfUnauthorized" in permissionOrOptions ||
      "session" in permissionOrOptions ||
      "role" in permissionOrOptions ||
      "memberId" in permissionOrOptions)
  ) {
    options = permissionOrOptions as RequireClinicSessionOptions;
    permission = options.permission;
  } else {
    permission = permissionOrOptions as PermissionCheck | undefined;
    options = maybeOptions;
    if (!permission && options?.permission) {
      permission = options.permission;
    }
  }

  let reqHeaders: Headers;
  try {
    reqHeaders = options?.headers ?? (await headers());
  } catch {
    reqHeaders = new Headers();
  }

  const shouldRedirect = options?.redirectIfUnauthorized ?? false;

  // 1. Validate session from request headers (or trusted testing override)
  let session = options?.session;
  if (session === undefined) {
    session = await auth.api.getSession({
      headers: reqHeaders,
    });
  }

  if (!session || !session.user || !session.session) {
    if (shouldRedirect) {
      redirect("/login");
    }
    throw new UnauthorizedError();
  }

  // 2. Resolve active organization or fallback to user's clinic from DB
  let clinicId = session.session.activeOrganizationId;
  let role: ClinicRole | undefined = options?.role;
  let memberId = options?.memberId || `mem-${session.user.id}`;

  if (!clinicId && options?.session) {
    if (shouldRedirect) {
      redirect("/onboarding");
    }
    throw new NoActiveClinicError();
  }

  if (!role) {
    const memberRecord = await getOrSetCache(
      `auth:member:${session.user.id}:${clinicId || "primary"}`,
      AUTH_META_TTL_MS,
      async () => {
        const { member } = await import("@/db/schema/auth");
        const { db } = await import("@/lib/drizzle");
        const { eq, and, desc } = await import("drizzle-orm");

        if (clinicId) {
          const [m] = await db
            .select({
              id: member.id,
              role: member.role,
              organizationId: member.organizationId,
            })
            .from(member)
            .where(and(eq(member.organizationId, clinicId), eq(member.userId, session.user.id)))
            .limit(1);
          // Fail closed: never fall back to a different organization's membership
          // when an explicit activeOrganizationId is set on the session.
          return m ?? null;
        }

        const [fallback] = await db
          .select({
            id: member.id,
            role: member.role,
            organizationId: member.organizationId,
          })
          .from(member)
          .where(eq(member.userId, session.user.id))
          .orderBy(desc(member.createdAt))
          .limit(1);
        return fallback ?? null;
      }
    );

    if (memberRecord && !clinicId) {
      clinicId = memberRecord.organizationId;
    }

    if (!memberRecord) {
      if (clinicId) {
        if (shouldRedirect) {
          redirect("/onboarding");
        }
        throw new ForbiddenError("Access forbidden: You are not an active member of this clinic");
      }
      if (shouldRedirect) {
        redirect("/onboarding");
      }
      throw new NoActiveClinicError();
    }

    if (!clinicId) {
      if (shouldRedirect) {
        redirect("/onboarding");
      }
      throw new NoActiveClinicError();
    }

    role = (memberRecord.role as ClinicRole) || "receptionist";
    memberId = memberRecord.id;
  }

  if (!clinicId) {
    if (shouldRedirect) {
      redirect("/onboarding");
    }
    throw new NoActiveClinicError();
  }

  if (!clinicRoles[role]) {
    throw new ForbiddenError(`Access forbidden: Invalid clinical role '${role}'`);
  }

  // Enforce staff login kill-switch from staff_access_controls when DB-backed session is active
  if (!options?.session && role !== "owner") {
    const accessRow = await getOrSetCache(
      `clinic:${clinicId}:staff_access:${session.user.id}`,
      AUTH_META_TTL_MS,
      async () => {
        const { staffAccessControls } = await import("@/db/schema/staff");
        const { db } = await import("@/lib/drizzle");
        const { eq, and } = await import("drizzle-orm");
        const [row] = await db
          .select()
          .from(staffAccessControls)
          .where(
            and(
              eq(staffAccessControls.organizationId, clinicId as string),
              eq(staffAccessControls.userId, session.user.id)
            )
          )
          .limit(1);
        return row ?? null;
      }
    );

    if (accessRow && accessRow.loginEnabled === false) {
      if (shouldRedirect) {
        redirect("/login?error=account_disabled");
      }
      throw new ForbiddenError(
        "Your login access has been disabled by the clinic administrator."
      );
    }
  }

  // 3. Validate permissions if required
  if (permission) {
    const roleDef = clinicRoles[role];
    const authResult = roleDef?.authorize(permission);
    if (!authResult?.success) {
      if (shouldRedirect) {
        redirect("/dashboard?error=forbidden");
      }
      throw new ForbiddenError(
        `Access forbidden: Insufficient permissions for role '${role}'`
      );
    }
  }

  return {
    user: session.user,
    session: session.session,
    clinicId: clinicId as string,
    role,
    memberId,
  };
}

export async function getStaffAccessContext(
  clinicId: string,
  userId: string,
  role: ClinicRole
) {
  const { getDefaultAccessForRole } = await import("./staff-access");
  const defaults = getDefaultAccessForRole(role);

  if (role === "owner") {
    return defaults;
  }

  const row = await getOrSetCache(
    `clinic:${clinicId}:staff_access:${userId}`,
    AUTH_META_TTL_MS,
    async () => {
      const { staffAccessControls } = await import("@/db/schema/staff");
      const { db } = await import("@/lib/drizzle");
      const { eq, and } = await import("drizzle-orm");

      const [found] = await db
        .select()
        .from(staffAccessControls)
        .where(
          and(
            eq(staffAccessControls.organizationId, clinicId),
            eq(staffAccessControls.userId, userId)
          )
        )
        .limit(1);
      return found ?? null;
    }
  );

  if (!row) {
    return defaults;
  }

  return {
    allowedPages:
      Array.isArray(row.allowedPages) && row.allowedPages.length > 0
        ? row.allowedPages
        : defaults.allowedPages,
    dataScopeMode: row.dataScopeMode,
    allowedBranchIds: Array.isArray(row.allowedBranchIds)
      ? row.allowedBranchIds
      : [],
    canAccessAllClinicPatients: row.canAccessAllClinicPatients,
    controls: {
      ...defaults.controls,
      ...(row.controls || {}),
    },
    loginEnabled: row.loginEnabled,
  };
}

export async function getEffectiveBranchScope(
  clinicId: string,
  userId: string,
  role: ClinicRole
): Promise<{ isRestricted: boolean; allowedBranchIds: string[] }> {
  if (role === "owner") {
    return { isRestricted: false, allowedBranchIds: [] };
  }
  const access = await getStaffAccessContext(clinicId, userId, role);
  if (access.dataScopeMode !== "ASSIGNED_BRANCHES") {
    return { isRestricted: false, allowedBranchIds: [] };
  }
  return {
    isRestricted: true,
    allowedBranchIds: access.allowedBranchIds,
  };
}

/**
 * Server Component wrapper that redirects cleanly to /login, /onboarding, or /dashboard?error=forbidden
 */
export async function requirePageSession(
  options?: RequireClinicSessionOptions | PermissionCheck
): Promise<ClinicSessionResult> {
  const opts: RequireClinicSessionOptions =
    options &&
    ("permission" in options ||
      "headers" in options ||
      "redirectIfUnauthorized" in options ||
      "session" in options ||
      "role" in options)
      ? { ...(options as RequireClinicSessionOptions), redirectIfUnauthorized: true }
      : { permission: options as PermissionCheck, redirectIfUnauthorized: true };

  try {
    return await requireClinicSession(opts);
  } catch (err) {
    if (typeof err === "object" && err !== null && "digest" in err) {
      throw err;
    }
    if (err instanceof UnauthorizedError) {
      redirect("/login");
    }
    if (err instanceof NoActiveClinicError) {
      redirect("/onboarding");
    }
    if (err instanceof ForbiddenError) {
      redirect("/dashboard?error=forbidden");
    }
    redirect("/login");
  }
}
