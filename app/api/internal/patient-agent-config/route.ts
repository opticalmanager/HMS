import { NextResponse, type NextRequest } from "next/server";
import {
  extractRequestIp,
  handleAgentError,
  isValidInternalCronSecret,
} from "@/lib/agent-auth";
import { PublicAgentService } from "@/services/domain/public-agent-service";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
} as const;

/**
 * Internal endpoint exposing the clinic's patient-facing WhatsApp beta mode
 * and allowlisted beta phone numbers to Hermes (10 req/min/IP rate-limited).
 */
export async function GET(request: NextRequest) {
  if (!isValidInternalCronSecret(request.headers.get("authorization"))) {
    return NextResponse.json(
      { ok: false, error: "invalid_token" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const { searchParams } = new URL(request.url);
    const organizationSlug = searchParams.get("organizationSlug") || searchParams.get("org");
    const ipAddress = extractRequestIp(request);

    const result = await PublicAgentService.syncPatientBetaConfig({
      organizationSlug,
      ipAddress,
    });

    return NextResponse.json(result, { status: 200, headers: NO_STORE_HEADERS });
  } catch (error) {
    return handleAgentError(error);
  }
}
