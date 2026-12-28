import { NextResponse, type NextRequest } from "next/server";
import {
  AgentInvalidSlotError,
  extractRequestIp,
  handleAgentError,
  isValidInternalCronSecret,
} from "@/lib/agent-auth";
import { PublicAgentService } from "@/services/domain/public-agent-service";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (!isValidInternalCronSecret(request.headers.get("authorization"))) {
    return NextResponse.json({ ok: false, error: "invalid_token" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const centre = searchParams.get("centre") || searchParams.get("branchCode") || searchParams.get("branch");
    if (!centre || !centre.trim()) {
      throw new AgentInvalidSlotError(
        "centre (or branchCode) query parameter is required, e.g. NOIDA, LAJPAT, PATNA, JAMSHEDPUR."
      );
    }

    const senderPhone =
      request.headers.get("x-sender-phone") || searchParams.get("senderPhone") || null;

    const result = await PublicAgentService.getPublicSlots({
      organizationSlug: searchParams.get("organizationSlug") || searchParams.get("org"),
      senderPhone,
      centre,
      date: searchParams.get("date"),
      doctorId: searchParams.get("doctorId"),
      doctorName: searchParams.get("doctorName"),
      appointmentTypeId: searchParams.get("appointmentTypeId"),
      ipAddress: extractRequestIp(request),
    });

    return NextResponse.json({ ok: true, ...result }, { status: 200 });
  } catch (error) {
    return handleAgentError(error);
  }
}
