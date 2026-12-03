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

const createAgentAppointmentSchema = z.object({
  doctorId: z.string().optional().nullable(),
  patientName: z.string().trim().min(1, "patientName is required").max(160),
  patientPhone: z.string().trim().min(7, "patientPhone is required").max(32),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD"),
  time: z.string().regex(/^\d{2}:\d{2}$/, "time must be HH:mm"),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export async function GET(request: NextRequest) {
  try {
    const auth = await requireDoctorAgent(request, { action: "LIST_APPOINTMENTS" });
    const { searchParams } = new URL(request.url);
    assertDoctorScope(auth.doctorId, searchParams.get("doctorId"));

    const result = await DoctorAgentService.getAppointments(auth, {
      from: searchParams.get("from"),
      to: searchParams.get("to"),
      status: searchParams.get("status"),
    });

    return NextResponse.json(result);
  } catch (error) {
    return handleAgentError(error);
  }
}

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
        action: "CREATE_APPOINTMENT_INVALID_JSON",
        ipAddress: auth.ipAddress,
      });
      throw new AgentInvalidSlotError("Invalid JSON request body.");
    }

    if (rawBody && typeof rawBody === "object" && "doctorId" in rawBody) {
      assertDoctorScope(auth.doctorId, (rawBody as { doctorId?: unknown }).doctorId);
    }

    const parsed = createAgentAppointmentSchema.safeParse(rawBody);
    if (!parsed.success) {
      await recordAgentAudit({
        organizationId: auth.clinicId,
        doctorId: auth.doctorId,
        action: "CREATE_APPOINTMENT_VALIDATION_FAILED",
        payload: { issues: parsed.error.issues.map((i) => i.message) },
        ipAddress: auth.ipAddress,
      });
      throw new AgentInvalidSlotError(
        parsed.error.issues.map((i) => i.message).join("; ") || "Invalid booking payload."
      );
    }

    try {
      const created = await DoctorAgentService.createAppointment(auth, {
        patientName: parsed.data.patientName,
        patientPhone: parsed.data.patientPhone,
        date: parsed.data.date,
        time: parsed.data.time,
        notes: parsed.data.notes ?? undefined,
      });

      await recordAgentAudit({
        organizationId: auth.clinicId,
        doctorId: auth.doctorId,
        action: "CREATE_APPOINTMENT",
        payload: {
          appointmentId: created.appointmentId,
          date: created.date,
          time: created.time,
          tokenNumber: created.tokenNumber,
        },
        ipAddress: auth.ipAddress,
      });

      return NextResponse.json(created, { status: 201 });
    } catch (err) {
      await recordAgentAudit({
        organizationId: auth.clinicId,
        doctorId: auth.doctorId,
        action: "CREATE_APPOINTMENT_FAILED",
        payload: {
          date: parsed.data.date,
          time: parsed.data.time,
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
