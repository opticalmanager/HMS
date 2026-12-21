import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError } from "@/lib/auth-guard";
import { EnquiryService } from "@/services/domain/enquiry-service";

const suggestSchema = z.object({
  chiefComplaint: z.string().trim().min(1, "Chief complaint is required"),
  branchId: z.string().uuid().nullable().optional(),
  isFollowUp: z.boolean().optional(),
  isOutstation: z.boolean().optional(),
});

export async function POST(request: NextRequest) {
  try {
    const { clinicId } = await requireApiAccess(
      { appointmentType: ["read"] },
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

    const parsed = suggestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const suggestions = await EnquiryService.suggestAppointmentType(clinicId, parsed.data);
    return NextResponse.json({
      success: true,
      suggestions,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
