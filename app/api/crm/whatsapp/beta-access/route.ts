import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError } from "@/lib/auth-guard";
import { PublicAgentService } from "@/services/domain/public-agent-service";
import { DoctorReferenceError } from "@/services/domain/doctor-service";

const updateBetaAccessSchema = z.object({
  mode: z.enum(["DISABLED", "BETA_ALLOWLIST", "OPEN"]),
  betaPhones: z
    .array(
      z.object({
        phone: z.string().trim().min(10, "Phone number must have at least 10 digits").max(20),
        label: z.string().trim().max(80).optional().nullable(),
        addedAt: z.string().optional().nullable(),
      })
    )
    .max(200),
});

export async function GET(request: NextRequest) {
  try {
    const { clinicId } = await requireApiAccess(
      { clinic: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    const config = await PublicAgentService.getPatientBetaConfig(clinicId);
    return NextResponse.json({ success: true, ...config });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const { clinicId } = await requireApiAccess(
      { clinic: ["update"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid JSON request body" },
        { status: 400 }
      );
    }

    const parsed = updateBetaAccessSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    try {
      const updated = await PublicAgentService.updatePatientBetaConfig(clinicId, parsed.data);
      return NextResponse.json({ success: true, ...updated });
    } catch (err) {
      if (err instanceof DoctorReferenceError) {
        return NextResponse.json({ success: false, error: err.message }, { status: 400 });
      }
      throw err;
    }
  } catch (error) {
    return handleAuthError(error);
  }
}
