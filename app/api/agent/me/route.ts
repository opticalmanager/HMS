import { NextResponse, type NextRequest } from "next/server";
import {
  requireDoctorAgent,
  assertDoctorScope,
  handleAgentError,
} from "@/lib/agent-auth";
import { DoctorAgentService } from "@/services/domain/agent-service";

export async function GET(request: NextRequest) {
  try {
    const auth = await requireDoctorAgent(request, { action: "GET_ME" });
    const { searchParams } = new URL(request.url);
    assertDoctorScope(auth.doctorId, searchParams.get("doctorId"));

    const profile = await DoctorAgentService.getMe(auth);
    return NextResponse.json(profile);
  } catch (error) {
    return handleAgentError(error);
  }
}
