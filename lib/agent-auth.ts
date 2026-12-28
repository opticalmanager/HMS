import "server-only";
import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { eq, and, gte, asc, sql } from "drizzle-orm";
import { env } from "@/lib/env";
import { db } from "@/lib/drizzle";
import { doctors, doctorBranchAssignments } from "@/db/schema/doctors";
import { branches } from "@/db/schema/branches";
import { organizations } from "@/db/schema/organizations";
import { clinicProfiles } from "@/db/schema/clinic-profiles";
import { agentAuditLog } from "@/db/schema/audit";

export const AGENT_RATE_LIMIT_PER_MINUTE = 60;

export interface DoctorAgentContext {
  doctorId: string;
  doctorUserId: string | null;
  fullName: string;
  specialty: string;
  branchId: string | null;
  branchName: string | null;
  branchCode: string | null;
  clinicId: string;
  clinicName: string;
  timezone: string;
  ipAddress: string | null;
}

export class AgentAuthError extends Error {
  status = 401;
  code = "invalid_token";
  constructor(message = "Invalid or disabled doctor agent token.") {
    super(message);
    this.name = "AgentAuthError";
  }
}

export class AgentScopeError extends Error {
  status = 403;
  code = "out_of_scope";
  constructor(message = "Resource belongs to another practitioner.") {
    super(message);
    this.name = "AgentScopeError";
  }
}

export class AgentNotFoundError extends Error {
  status = 404;
  code = "not_found";
  constructor(message = "Requested resource was not found.") {
    super(message);
    this.name = "AgentNotFoundError";
  }
}

export class AgentConflictError extends Error {
  status = 409;
  code = "slot_taken";
  conflicts?: unknown[];
  constructor(message = "Slot is already booked or occupied.", conflicts?: unknown[]) {
    super(message);
    this.name = "AgentConflictError";
    this.conflicts = conflicts;
  }
}

export class AgentInvalidSlotError extends Error {
  status = 422;
  code = "invalid_slot";
  constructor(message = "Requested slot is invalid or outside schedule.") {
    super(message);
    this.name = "AgentInvalidSlotError";
  }
}

export class AgentRateLimitError extends Error {
  status = 429;
  code = "rate_limited";
  constructor(message = "Rate limit exceeded (60 requests/minute).") {
    super(message);
    this.name = "AgentRateLimitError";
  }
}

export class AgentForbiddenError extends Error {
  status = 403;
  code: string;
  constructor(message = "Access denied.", code = "forbidden") {
    super(message);
    this.name = "AgentForbiddenError";
    this.code = code;
  }
}

/**
 * Validates `Authorization: Bearer <INTERNAL_CRON_SECRET>` using constant-time comparison.
 */
export function isValidInternalCronSecret(authHeader: string | null): boolean {
  const secret = env.INTERNAL_CRON_SECRET;
  if (!secret || !authHeader) return false;

  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;

  const provided = match[1].trim();
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(secret, "utf8");
  if (a.length !== b.length) return false;

  return crypto.timingSafeEqual(a, b);
}

export function extractRequestIp(req: Request | NextRequest): string | null {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) {
    return fwd.split(",")[0]?.trim() || null;
  }
  return req.headers.get("x-real-ip")?.trim() || null;
}

export async function recordAgentAudit(params: {
  organizationId: string;
  doctorId: string;
  action: string;
  payload?: Record<string, unknown> | null;
  ipAddress?: string | null;
}): Promise<void> {
  await db.insert(agentAuditLog).values({
    organizationId: params.organizationId,
    doctorId: params.doctorId,
    action: params.action,
    payloadJson: params.payload ?? null,
    ipAddress: params.ipAddress ?? null,
  });
}

export function assertDoctorScope(
  authenticatedDoctorId: string,
  requestedDoctorId?: unknown
): void {
  if (
    requestedDoctorId !== undefined &&
    requestedDoctorId !== null &&
    String(requestedDoctorId).trim() !== "" &&
    String(requestedDoctorId).trim() !== authenticatedDoctorId
  ) {
    throw new AgentScopeError("Requested doctorId is outside the authenticated practitioner's scope.");
  }
}

export function maskPhoneForAgent(rawPhone: string | null | undefined): string | null {
  if (!rawPhone) return null;
  const trimmed = rawPhone.trim();
  if (!trimmed) return null;
  if (trimmed.length >= 10) {
    return `${trimmed.slice(0, 4)}****${trimmed.slice(-4)}`;
  }
  if (trimmed.length >= 5) {
    return `${trimmed.slice(0, 2)}****${trimmed.slice(-2)}`;
  }
  return "****";
}

/**
 * Authenticates every /api/agent/* request using `Authorization: Bearer <agent_token>`.
 * Never reads doctorId from client payloads or query parameters.
 * Enforces `agent_enabled = true` and a 60 req/min PostgreSQL sliding-window rate limit per doctor.
 */
export async function requireDoctorAgent(
  req: Request | NextRequest,
  options: { action?: string; skipAuditInsert?: boolean } = {}
): Promise<DoctorAgentContext> {
  const authHeader = req.headers.get("authorization");
  if (!authHeader) {
    throw new AgentAuthError("Missing Authorization header.");
  }

  const match = authHeader.match(/^Bearer\s+([A-Za-z0-9_-]{32,128})$/i);
  if (!match) {
    throw new AgentAuthError("Malformed Bearer token.");
  }
  const token = match[1];

  const [row] = await db
    .select({
      doctorId: doctors.id,
      doctorUserId: doctors.userId,
      fullName: doctors.fullName,
      specialty: doctors.specialty,
      primaryBranchId: doctors.primaryBranchId,
      isActive: doctors.isActive,
      agentEnabled: doctors.agentEnabled,
      clinicId: doctors.organizationId,
      clinicName: organizations.name,
      clinicActive: organizations.isActive,
      clinicTimezone: clinicProfiles.timezone,
      primaryBranchName: branches.name,
      primaryBranchCode: branches.branchCode,
      primaryBranchTimezone: branches.timezone,
    })
    .from(doctors)
    .innerJoin(organizations, eq(doctors.organizationId, organizations.id))
    .leftJoin(clinicProfiles, eq(doctors.organizationId, clinicProfiles.organizationId))
    .leftJoin(branches, eq(doctors.primaryBranchId, branches.id))
    .where(eq(doctors.agentToken, token))
    .limit(1);

  if (!row || !row.isActive || !row.clinicActive || !row.agentEnabled) {
    throw new AgentAuthError("Invalid, rotated, or disabled doctor agent token.");
  }

  let branchId = row.primaryBranchId;
  let branchName = row.primaryBranchName;
  let branchCode = row.primaryBranchCode;
  let timezone = row.primaryBranchTimezone || row.clinicTimezone || "Asia/Kolkata";

  if (!branchId) {
    const [assignedBranch] = await db
      .select({
        id: branches.id,
        name: branches.name,
        branchCode: branches.branchCode,
        timezone: branches.timezone,
      })
      .from(doctorBranchAssignments)
      .innerJoin(branches, eq(doctorBranchAssignments.branchId, branches.id))
      .where(
        and(
          eq(doctorBranchAssignments.organizationId, row.clinicId),
          eq(doctorBranchAssignments.doctorId, row.doctorId),
          eq(doctorBranchAssignments.isActive, true)
        )
      )
      .orderBy(asc(branches.createdAt))
      .limit(1);

    if (assignedBranch) {
      branchId = assignedBranch.id;
      branchName = assignedBranch.name;
      branchCode = assignedBranch.branchCode;
      timezone = assignedBranch.timezone || timezone;
    }
  }

  const ipAddress = extractRequestIp(req);

  // Sliding-window 60 requests / doctor / minute check backed by agent_audit_log
  const windowStart = new Date(Date.now() - 60_000);
  const [rateRes] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(agentAuditLog)
    .where(
      and(eq(agentAuditLog.doctorId, row.doctorId), gte(agentAuditLog.createdAt, windowStart))
    );

  if ((rateRes?.count ?? 0) >= AGENT_RATE_LIMIT_PER_MINUTE) {
    throw new AgentRateLimitError();
  }

  if (!options.skipAuditInsert) {
    await recordAgentAudit({
      organizationId: row.clinicId,
      doctorId: row.doctorId,
      action: options.action || "API_READ",
      ipAddress,
    });
  }

  return {
    doctorId: row.doctorId,
    doctorUserId: row.doctorUserId,
    fullName: row.fullName,
    specialty: row.specialty,
    branchId,
    branchName,
    branchCode,
    clinicId: row.clinicId,
    clinicName: row.clinicName,
    timezone,
    ipAddress,
  };
}

export function handleAgentError(error: unknown): NextResponse {
  if (error instanceof AgentAuthError) {
    return NextResponse.json({ ok: false, error: "invalid_token" }, { status: 401 });
  }
  if (error instanceof AgentScopeError) {
    return NextResponse.json({ ok: false, error: "out_of_scope" }, { status: 403 });
  }
  if (error instanceof AgentNotFoundError) {
    return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
  }
  if (error instanceof AgentConflictError) {
    return NextResponse.json(
      {
        ok: false,
        error: "slot_taken",
        message: error.message,
        ...(error.conflicts ? { conflicts: error.conflicts } : {}),
      },
      { status: 409 }
    );
  }
  if (error instanceof AgentInvalidSlotError) {
    return NextResponse.json(
      {
        ok: false,
        error: "invalid_slot",
        message: error.message,
      },
      { status: 422 }
    );
  }
  if (error instanceof AgentForbiddenError) {
    return NextResponse.json(
      {
        ok: false,
        error: error.code,
        message: error.message,
      },
      { status: 403 }
    );
  }
  if (error instanceof AgentRateLimitError) {
    return NextResponse.json(
      {
        ok: false,
        error: "rate_limited",
        message: error.message,
      },
      { status: 429 }
    );
  }

  console.error("[DOCTOR_AGENT_API_ERROR]", error instanceof Error ? error.message : String(error));
  return NextResponse.json({ ok: false, error: "internal" }, { status: 500 });
}
