import { NextResponse, type NextRequest } from "next/server";
import {
  requireDoctorAgent,
  assertDoctorScope,
  handleAgentError,
} from "@/lib/agent-auth";
import { DoctorAgentService } from "@/services/domain/agent-service";

export async function GET(request: NextRequest) {
  try {
    const auth = await requireDoctorAgent(request, { action: "GET_SLOTS" });
    const { searchParams } = new URL(request.url);
    assertDoctorScope(auth.doctorId, searchParams.get("doctorId"));

    const result = await DoctorAgentService.getSlots(auth, searchParams.get("date"));
    return NextResponse.json({
      date: result.date,
      slots: result.slots,
    });
  } catch (error) {
    return handleAgentError(error);
  }
}
