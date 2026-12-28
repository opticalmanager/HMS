import { NextResponse, type NextRequest } from "next/server";
import {
  AgentRateLimitError,
  extractRequestIp,
  isValidInternalCronSecret,
} from "@/lib/agent-auth";
import { DoctorService } from "@/services/domain/doctor-service";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
} as const;

/**
 * Internal endpoint exposing active, agent-enabled doctor bearer tokens
 * to Hermes so it can build its WhatsApp phone -> token registry.
 */
export async function GET(request: NextRequest) {
  if (!isValidInternalCronSecret(request.headers.get("authorization"))) {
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
