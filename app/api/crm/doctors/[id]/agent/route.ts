import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError } from "@/lib/auth-guard";
import { DoctorService, DoctorReferenceError } from "@/services/domain/doctor-service";

const updateAgentSettingsSchema = z.object({
  whatsappPhone: z.string().trim().max(32).optional().nullable(),
  agentEnabled: z.boolean().optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { clinicId } = await requireApiAccess(
      { branch: ["manage"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    const { id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json({ success: false, error: "Invalid doctor UUID" }, { status: 400 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid JSON request body" },
        { status: 400 }
      );
    }

    const parsed = updateAgentSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    try {
      const updated = await DoctorService.updateDoctorAgentSettings(clinicId, id, parsed.data);
      if (!updated) {
        return NextResponse.json(
          { success: false, error: "Doctor not found in this clinic" },
          { status: 404 }
        );
      }

      return NextResponse.json({
        success: true,
        doctor: updated,
      });
    } catch (err) {
      if (err instanceof DoctorReferenceError) {
        return NextResponse.json(
          { success: false, error: err.message, code: err.code },
          { status: 400 }
        );
      }
      throw err;
    }
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { clinicId } = await requireApiAccess(
      { branch: ["manage"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    const { id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json({ success: false, error: "Invalid doctor UUID" }, { status: 400 });
    }

    const rotated = await DoctorService.rotateDoctorAgentToken(clinicId, id);
    if (!rotated) {
      return NextResponse.json(
        { success: false, error: "Doctor not found in this clinic" },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      doctor: rotated.doctor,
      agentToken: rotated.agentToken,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
