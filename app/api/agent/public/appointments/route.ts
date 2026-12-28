import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  AgentInvalidSlotError,
  extractRequestIp,
  handleAgentError,
  isValidInternalCronSecret,
} from "@/lib/agent-auth";
import { PublicAgentService } from "@/services/domain/public-agent-service";

export const dynamic = "force-dynamic";

const publicCreateAppointmentSchema = z
  .object({
    organizationSlug: z.string().trim().max(120).optional().nullable(),
    senderPhone: z.string().trim().min(7).max(32).optional().nullable(),
    patientName: z.string().trim().min(1, "patientName is required").max(160),
    patientPhone: z.string().trim().min(7, "patientPhone is required").max(32),
    centre: z.string().trim().min(1, "centre is required").max(120),
    doctorId: z.string().uuid().optional().nullable(),
    doctorName: z.string().trim().max(160).optional().nullable(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD"),
    time: z.string().regex(/^\d{2}:\d{2}$/, "time must be HH:mm"),
    appointmentTypeId: z.string().uuid().optional().nullable(),
    notes: z.string().trim().max(1000).optional().nullable(),
  })
  .refine((v) => Boolean(v.doctorId || v.doctorName?.trim()), {
    message: "Either doctorId or doctorName is required.",
  });

export async function GET(request: NextRequest) {
  if (!isValidInternalCronSecret(request.headers.get("authorization"))) {
    return NextResponse.json({ ok: false, error: "invalid_token" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const senderPhone =
      request.headers.get("x-sender-phone") || searchParams.get("senderPhone") || "";
    if (!senderPhone.trim()) {
      throw new AgentInvalidSlotError("senderPhone is required to look up your appointments.");
    }

    const result = await PublicAgentService.listPatientAppointments({
      organizationSlug: searchParams.get("organizationSlug") || searchParams.get("org"),
      senderPhone,
    });

    return NextResponse.json({ ok: true, ...result }, { status: 200 });
  } catch (error) {
    return handleAgentError(error);
  }
}

export async function POST(request: NextRequest) {
  if (!isValidInternalCronSecret(request.headers.get("authorization"))) {
    return NextResponse.json({ ok: false, error: "invalid_token" }, { status: 401 });
  }

  try {
    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      throw new AgentInvalidSlotError("Invalid JSON request body.");
    }

    const parsed = publicCreateAppointmentSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AgentInvalidSlotError(
        parsed.error.issues.map((i) => i.message).join("; ") || "Invalid booking payload."
      );
    }

    const senderPhone =
      request.headers.get("x-sender-phone") || parsed.data.senderPhone || parsed.data.patientPhone;

    const created = await PublicAgentService.createPublicAppointment({
      organizationSlug: parsed.data.organizationSlug,
      senderPhone,
      patientName: parsed.data.patientName,
      patientPhone: parsed.data.patientPhone,
      centre: parsed.data.centre,
      doctorId: parsed.data.doctorId,
      doctorName: parsed.data.doctorName,
      date: parsed.data.date,
      time: parsed.data.time,
      appointmentTypeId: parsed.data.appointmentTypeId,
      notes: parsed.data.notes,
      ipAddress: extractRequestIp(request),
    });

    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    return handleAgentError(error);
  }
}
