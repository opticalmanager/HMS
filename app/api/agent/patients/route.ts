import { NextResponse, type NextRequest } from "next/server";
import {
  requireDoctorAgent,
  assertDoctorScope,
  handleAgentError,
} from "@/lib/agent-auth";
import { DoctorAgentService } from "@/services/domain/agent-service";

export async function GET(request: NextRequest) {
  try {
    const auth = await requireDoctorAgent(request, { action: "SEARCH_PATIENTS" });
    const { searchParams } = new URL(request.url);
    assertDoctorScope(auth.doctorId, searchParams.get("doctorId"));

    const q = searchParams.get("q") || "";
    const result = await DoctorAgentService.searchPatients(auth, q);
    return NextResponse.json(result);
  } catch (error) {
    return handleAgentError(error);
  }
}
