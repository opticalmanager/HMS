import "server-only";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { auth } from "./auth";
import { clinicRoles, type ClinicRole } from "./auth-permissions";
import { getOrSetCache, invalidateCachePrefix } from "./server-cache";
import {
  STAFF_CONTROL_CATALOG,
  resolveEffectiveAllowedPages,
  resolvePageKeysForApiPath,
} from "./staff-access";
import type { StaffOperationalControls } from "@/db/schema/staff";

const AUTH_META_TTL_MS = 5 * 60_000; // 5 min; immediately busted by invalidateStaffAuthCache() on any role/access edit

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
    // Fail-closed: an explicitly stored page list is authoritative even when empty.
    allowedPages: resolveEffectiveAllowedPages(row, role),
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

/** Pure RBAC check against the static role matrix (no DB / cache access). */
export function roleHasPermission(role: ClinicRole, permission: PermissionCheck): boolean {
  const roleDef = clinicRoles[role];
  if (!roleDef) return false;
  return roleDef.authorize(permission)?.success === true;
}

/**
 * Enforces the per-staff `allowedPages` module whitelist on the server.
 *
 * Accepts either a single page key or a list of page keys. With a list, the caller
 * passes when they hold AT LEAST ONE of the keys — clinic APIs are shared across
 * modules (see `STAFF_API_PAGE_KEYS`), so "any of" is the correct semantic.
 *
 * Owners are never restricted, and `notifications` is always reachable because
 * `AppSidebar` and `DashboardShell` both exempt it from `allowedPages`.
 * A null/empty key list means the endpoint is not page-gated (RBAC-only).
 */
export async function assertPageAccess(
  clinicId: string,
  userId: string,
  role: ClinicRole,
  pageKeys: string | string[] | null | undefined
): Promise<void> {
  if (!pageKeys) return;
  if (role === "owner") return;

  const required = (Array.isArray(pageKeys) ? pageKeys : [pageKeys]).filter(
    (key): key is string => typeof key === "string" && key.length > 0
  );
  if (required.length === 0) return;
  // Notifications is an always-on personal inbox — mirrors AppSidebar/DashboardShell.
  if (required.includes("notifications")) return;

  const access = await getStaffAccessContext(clinicId, userId, role);
  if (!required.some((key) => access.allowedPages.includes(key))) {
    throw new ForbiddenError(
      `Access forbidden: your account is not permitted to open the '${required[0]}' module`
    );
  }
}

/**
 * Enforces a per-staff operational control toggle (e.g. `canApprovePrescriptions`).
 * Fail-closed: a control that is missing or not explicitly `true` is treated as denied.
 * Owners bypass the toggle but still pass through RBAC on the route itself.
 */
export async function assertControl(
  clinicId: string,
  userId: string,
  role: ClinicRole,
  controlKey: keyof StaffOperationalControls
): Promise<void> {
  if (role === "owner") return;
  const access = await getStaffAccessContext(clinicId, userId, role);
  if (access.controls?.[controlKey] !== true) {
    const label = STAFF_CONTROL_CATALOG.find((c) => c.key === controlKey)?.label ?? controlKey;
    throw new ForbiddenError(
      `"${label}" is turned off in your Staff Access settings. Ask the clinic owner to turn it on.`
    );
  }
}

/**
 * Enforces branch isolation for a single-record or single-branch operation.
 * Fail-closed: a branch-restricted staff member must always supply a branch that is
 * inside their `allowedBranchIds`; omitting the branch is rejected.
 */
export function assertBranchInScope(
  scope: { isRestricted: boolean; allowedBranchIds: string[] },
  branchId: string | null | undefined
): void {
  if (!scope.isRestricted) return;
  if (!branchId) {
    throw new ForbiddenError(
      "Access forbidden: a specific branch within your assigned branch scope is required"
    );
  }
  if (!scope.allowedBranchIds.includes(branchId)) {
    throw new ForbiddenError(
      "Access forbidden: this branch is outside your assigned branch scope"
    );
  }
}

export interface ApiAccessOptions extends RequireClinicSessionOptions {
  /** Explicit page key(s); when omitted they are derived from `pathname`. */
  page?: string | string[] | null;
  /** Request pathname used to derive the page keys automatically. */
  pathname?: string | null;
  /** Operational control(s) that must all be enabled for the caller. */
  control?:
    | keyof StaffOperationalControls
    | Array<keyof StaffOperationalControls>;
  /** Branch the operation targets; validated against the caller's branch scope. */
  branchId?: string | null;
}

export interface ApiAccessResult extends ClinicSessionResult {
  scope: { isRestricted: boolean; allowedBranchIds: string[] };
}

const API_ACCESS_OPTION_KEYS = [
  "permission",
  "headers",
  "redirectIfUnauthorized",
  "session",
  "role",
  "memberId",
  "page",
  "pathname",
  "control",
  "branchId",
] as const;

function isApiAccessOptions(value: unknown): value is ApiAccessOptions {
  if (!value || typeof value !== "object") return false;
  return API_ACCESS_OPTION_KEYS.some((key) => key in (value as Record<string, unknown>));
}

/**
 * Composite API guard: RBAC permission + module page whitelist + operational control +
 * branch scope, resolved in a single call. Use this in every tenant API route so that
 * `allowedPages`, `controls`, and `allowedBranchIds` are enforced server-side rather
 * than only in the client shell.
 *
 * Accepts the same two call shapes as `requireClinicSession`:
 *   requireApiAccess({ patient: ["read"] }, { headers, redirectIfUnauthorized, pathname })
 *   requireApiAccess({ headers, redirectIfUnauthorized, pathname })
 */
export async function requireApiAccess(
  permissionOrOptions: PermissionCheck | ApiAccessOptions | undefined,
  maybeOptions?: ApiAccessOptions
): Promise<ApiAccessResult> {
  const options: ApiAccessOptions = isApiAccessOptions(permissionOrOptions)
    ? permissionOrOptions
    : maybeOptions ?? {};
  const permission = isApiAccessOptions(permissionOrOptions)
    ? permissionOrOptions.permission
    : (permissionOrOptions as PermissionCheck | undefined);

  const { page, pathname, control, branchId, ...sessionOptions } = options;
  const session = await requireClinicSession(permission, sessionOptions);
  const { clinicId, user, role } = session;

  const pageKeys = page ?? resolvePageKeysForApiPath(pathname ?? null);
  if (pageKeys) {
    await assertPageAccess(clinicId, user.id, role, pageKeys);
  }
  if (control) {
    const controls = Array.isArray(control) ? control : [control];
    for (const controlKey of controls) {
      await assertControl(clinicId, user.id, role, controlKey);
    }
  }

  const scope = await getEffectiveBranchScope(clinicId, user.id, role);
  if (branchId !== undefined) {
    assertBranchInScope(scope, branchId);
  }

  return { ...session, scope };
}

export interface OpdAccessResult extends ApiAccessResult {
  /** Branches this person may touch, or null when the route's own branch rules are enough. */
  branchLimit: string[] | null;
  /** False for people who may prepare drafts but not change a finalized record. */
  canApprove: boolean;
}

/**
 * Guard for OPD records and draft prescriptions. The person's own "OPD" page in Staff Access
 * is enough to open them and to save drafts, whatever their designation. Without that page
 * the role matrix decides, as everywhere else. Approving and finalizing never use this guard.
 */
export async function requireOpdAccess(
  action: "read" | "draft",
  options: ApiAccessOptions
): Promise<OpdAccessResult> {
  const session = await requireApiAccess(options);
  const { clinicId, user, role, scope } = session;
  const permission: PermissionCheck = { prescription: [action] };
  const coveredByRole = roleHasPermission(role, permission);
  if (!coveredByRole) await assertPageAccess(clinicId, user.id, role, "opd");
  return {
    ...session,
    branchLimit: !coveredByRole && scope.isRestricted ? scope.allowedBranchIds : null,
    canApprove: roleHasPermission(role, { prescription: ["approve"] }),
  };
}

/** Rejects a record outside `branchLimit`. A record without a branch is rejected too. */
export function assertInBranchLimit(
  branchLimit: string[] | null,
  branchId: string | null | undefined
): void {
  if (!branchLimit) return;
  assertBranchInScope({ isRestricted: true, allowedBranchIds: branchLimit }, branchId);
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
