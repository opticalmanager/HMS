import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireClinicSession, handleAuthError } from "@/lib/auth-guard";
import { FormDomainService, FormServiceError } from "@/services/domain/form-service";
import { createFormSubmissionSchema } from "@/lib/validations/forms";

export async function GET(request: NextRequest) {
  try {
    const { clinicId } = await requireClinicSession(
      { clinic: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false }
    );

    const sp = request.nextUrl.searchParams;
    const patientId = sp.get("patientId") || undefined;
    const appointmentId = sp.get("appointmentId") || undefined;
    const rawStatus = sp.get("status");
    const status =
      rawStatus === "PENDING" ||
      rawStatus === "SUBMITTED" ||
      rawStatus === "EXPIRED" ||
      rawStatus === "REVOKED"
        ? rawStatus
        : undefined;
    const rawCat = sp.get("category");
    const category = rawCat === "CONSENT" || rawCat === "FOLLOW_UP" ? rawCat : undefined;

    if (patientId && !z.string().uuid().safeParse(patientId).success) {
      return NextResponse.json({ success: false, error: "Invalid patientId" }, { status: 400 });
    }
    if (appointmentId && !z.string().uuid().safeParse(appointmentId).success) {
      return NextResponse.json({ success: false, error: "Invalid appointmentId" }, { status: 400 });
    }

    const submissions = await FormDomainService.listPatientSubmissions(clinicId, {
      patientId,
      appointmentId,
      status,
      category,
    });

    return NextResponse.json(
      { success: true, submissions },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    return handleAuthError(error);
  }
}

function resolvePublicOrigin(request: NextRequest): string | null {
  const fwdHost = request.headers.get("x-forwarded-host");
  const fwdProto = request.headers.get("x-forwarded-proto") || "https";
  if (fwdHost && !fwdHost.includes("127.0.0.1") && !fwdHost.includes("localhost")) {
    return `${fwdProto}://${fwdHost}`;
  }
  const host = request.headers.get("host");
  if (host && (host.includes("localhost") || host.includes("127.0.0.1"))) {
    return `http://${host}`;
  }
  return request.nextUrl?.origin || null;
}

export async function POST(request: NextRequest) {
  try {
    const { clinicId, user } = await requireClinicSession(
      { appointment: ["create"] },
      { headers: request.headers, redirectIfUnauthorized: false }
    );

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ success: false, error: "Invalid JSON body" }, { status: 400 });
    }

    const parsed = createFormSubmissionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const result = await FormDomainService.createAndSendSubmission(clinicId, {
      ...parsed.data,
      sentByUserId: user.id,
      publicOrigin: resolvePublicOrigin(request),
    });

    return NextResponse.json({ success: true, ...result }, { status: 201 });
  } catch (error) {
    if (error instanceof FormServiceError) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code },
        { status: error.status }
      );
    }
    return handleAuthError(error);
  }
}
