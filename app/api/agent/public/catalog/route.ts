import { NextResponse, type NextRequest } from "next/server";
import { handleAgentError, isValidInternalCronSecret } from "@/lib/agent-auth";
import { PublicAgentService } from "@/services/domain/public-agent-service";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (!isValidInternalCronSecret(request.headers.get("authorization"))) {
    return NextResponse.json({ ok: false, error: "invalid_token" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const senderPhone =
      request.headers.get("x-sender-phone") || searchParams.get("senderPhone") || undefined;
    const organizationSlug = searchParams.get("organizationSlug") || searchParams.get("org");

    const catalog = await PublicAgentService.getPublicCatalog({
      organizationSlug,
      senderPhone,
    });

    return NextResponse.json({ ok: true, ...catalog }, { status: 200 });
  } catch (error) {
    return handleAgentError(error);
  }
}
