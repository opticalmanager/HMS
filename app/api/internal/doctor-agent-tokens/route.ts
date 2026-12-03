import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { AgentRateLimitError, extractRequestIp } from "@/lib/agent-auth";
import { DoctorService } from "@/services/domain/doctor-service";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
} as const;

function isValidCronSecret(authHeader: string | null): boolean {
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

/**
 * Internal endpoint exposing active, agent-enabled doctor bearer tokens
 * to Hermes so it can build its WhatsApp phone -> token registry.
 */
export async function GET(request: NextRequest) {
  if (!isValidCronSecret(request.headers.get("authorization"))) {
    return NextResponse.json(
      { ok: false, error: "invalid_token" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const ipAddress = extractRequestIp(request);
    const result = await DoctorService.syncDoctorAgentTokens({ ipAddress });
    return NextResponse.json(result, { status: 200, headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof AgentRateLimitError) {
      return NextResponse.json(
        { ok: false, error: "rate_limited", message: error.message },
        { status: 429, headers: NO_STORE_HEADERS }
      );
    }

    console.error(
      "[INTERNAL_DOCTOR_AGENT_TOKENS_ERROR]",
      error instanceof Error ? error.message : String(error)
    );
    return NextResponse.json(
      { ok: false, error: "internal" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
