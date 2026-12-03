import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  requireDoctorAgent,
  assertDoctorScope,
  recordAgentAudit,
  handleAgentError,
  AgentNotFoundError,
} from "@/lib/agent-auth";
import { DoctorAgentService } from "@/services/domain/agent-service";

const deleteSchema = z.object({
  doctorId: z.string().optional().nullable(),
  reason: z.string().trim().max(500).optional().nullable(),
});

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireDoctorAgent(request, { skipAuditInsert: true });
    const { id } = await context.params;
    const { searchParams } = new URL(request.url);
    assertDoctorScope(auth.doctorId, searchParams.get("doctorId"));

    let reason: string | undefined;
    try {
      const text = await request.text();
      if (text) {
        const body = JSON.parse(text) as unknown;
        if (body && typeof body === "object" && "doctorId" in body) {
          assertDoctorScope(auth.doctorId, (body as { doctorId?: unknown }).doctorId);
        }
        const parsed = deleteSchema.safeParse(body);
        if (parsed.success && parsed.data.reason) {
          reason = parsed.data.reason;
        }
      }
    } catch (err) {
      if (err && typeof err === "object" && "code" in err) {
        throw err;
      }
      // Optional body; ignore invalid/empty non-JSON text
    }

    if (!z.string().uuid().safeParse(id).success) {
      await recordAgentAudit({
        organizationId: auth.clinicId,
        doctorId: auth.doctorId,
        action: "CANCEL_APPOINTMENT_NOT_FOUND",
        payload: { appointmentId: id },
        ipAddress: auth.ipAddress,
      });
      throw new AgentNotFoundError("Appointment not found.");
    }

    try {
      const result = await DoctorAgentService.cancelAppointment(auth, id, reason);
      await recordAgentAudit({
        organizationId: auth.clinicId,
        doctorId: auth.doctorId,
        action: "CANCEL_APPOINTMENT",
        payload: { appointmentId: id, reason: reason ?? null },
        ipAddress: auth.ipAddress,
      });
      return NextResponse.json(result);
    } catch (err) {
      await recordAgentAudit({
        organizationId: auth.clinicId,
        doctorId: auth.doctorId,
        action: "CANCEL_APPOINTMENT_FAILED",
        payload: {
          appointmentId: id,
          error: err instanceof Error ? err.message : String(err),
        },
        ipAddress: auth.ipAddress,
      });
      throw err;
    }
  } catch (error) {
    return handleAgentError(error);
  }
}
