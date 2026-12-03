import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  requireDoctorAgent,
  assertDoctorScope,
  recordAgentAudit,
  handleAgentError,
  AgentInvalidSlotError,
} from "@/lib/agent-auth";
import { DoctorAgentService } from "@/services/domain/agent-service";

const createBlockSchema = z.object({
  doctorId: z.string().optional().nullable(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD"),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, "startTime must be HH:mm"),
  endTime: z.string().regex(/^\d{2}:\d{2}$/, "endTime must be HH:mm"),
  reason: z.string().trim().max(500).optional().nullable(),
});

export async function POST(request: NextRequest) {
  try {
    const auth = await requireDoctorAgent(request, { skipAuditInsert: true });

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      await recordAgentAudit({
        organizationId: auth.clinicId,
        doctorId: auth.doctorId,
        action: "CREATE_BLOCK_INVALID_JSON",
        ipAddress: auth.ipAddress,
      });
      throw new AgentInvalidSlotError("Invalid JSON request body.");
    }

    if (rawBody && typeof rawBody === "object" && "doctorId" in rawBody) {
      assertDoctorScope(auth.doctorId, (rawBody as { doctorId?: unknown }).doctorId);
    }

    const parsed = createBlockSchema.safeParse(rawBody);
    if (!parsed.success) {
      await recordAgentAudit({
        organizationId: auth.clinicId,
        doctorId: auth.doctorId,
        action: "CREATE_BLOCK_VALIDATION_FAILED",
        payload: { issues: parsed.error.issues.map((i) => i.message) },
        ipAddress: auth.ipAddress,
      });
      throw new AgentInvalidSlotError(
        parsed.error.issues.map((i) => i.message).join("; ") || "Invalid block payload."
      );
    }

    try {
      const result = await DoctorAgentService.createBlock(auth, {
        date: parsed.data.date,
        startTime: parsed.data.startTime,
        endTime: parsed.data.endTime,
        reason: parsed.data.reason ?? undefined,
      });

      await recordAgentAudit({
        organizationId: auth.clinicId,
        doctorId: auth.doctorId,
        action: "CREATE_BLOCK",
        payload: {
          blockId: result.blockId ?? null,
          date: result.date,
          startTime: result.startTime,
          endTime: result.endTime,
        },
        ipAddress: auth.ipAddress,
      });

      return NextResponse.json(result, { status: 201 });
    } catch (err) {
      await recordAgentAudit({
        organizationId: auth.clinicId,
        doctorId: auth.doctorId,
        action: "CREATE_BLOCK_FAILED",
        payload: {
          date: parsed.data.date,
          startTime: parsed.data.startTime,
          endTime: parsed.data.endTime,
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
