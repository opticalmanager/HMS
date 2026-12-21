import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError } from "@/lib/auth-guard";
import { OpdDomainService, OpdNotFoundError } from "@/services/domain/opd-service";

const workupSummarySchema = z.object({
  workupId: z.string().uuid().optional().nullable(),
  patientId: z.string().uuid("Valid patientId is required"),
  doctorId: z.string().uuid().optional().nullable(),
  appointmentId: z.string().uuid().optional().nullable(),
  chiefComplaint: z.string().nullable().optional(),
  symptoms: z.array(z.string()).optional().default([]),
  diagnosis: z.string().nullable().optional(),
  clinicalSummary: z.string().nullable().optional(),
  rawTranscript: z.string().nullable().optional(),
  clinicalAdvice: z.string().nullable().optional(),
  followUpInstructions: z.string().nullable().optional(),
  followUpDate: z.string().nullable().optional(),
  medicines: z
    .array(
      z.object({
        brandName: z.string().optional(),
        genericName: z.string().nullable().optional(),
        dosage: z.string().optional(),
        frequency: z.string().optional(),
        durationDays: z.number().optional(),
        instructions: z.string().optional(),
      })
    )
    .optional()
    .default([]),
  therapies: z
    .array(
      z.object({
        therapyName: z.string(),
        frequency: z.string().optional(),
        duration: z.string().optional(),
        instructions: z.string().optional(),
      })
    )
    .optional()
    .default([]),
  billableItems: z
    .array(
      z.object({
        description: z.string(),
        quantity: z.number().optional(),
        amount: z.number().optional(),
      })
    )
    .optional()
    .default([]),
  missingInfoWarnings: z.array(z.string()).optional().default([]),
  status: z.enum(["DRAFT", "FINALIZED"]).optional().default("DRAFT"),
});

export async function POST(request: NextRequest) {
  try {
    const { clinicId } = await requireApiAccess(
      { prescription: ["draft"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname, control: "canUseAiCopilot" }
    );

    const body = await request.json().catch(() => null);
    const parsed = workupSummarySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid workup summary payload",
        },
        { status: 400 }
      );
    }

    const consultation = await OpdDomainService.saveCopilotDictationWorkup(
      clinicId,
      parsed.data
    );

    return NextResponse.json({
      success: true,
      consultation,
    });
  } catch (error) {
    if (error instanceof OpdNotFoundError) {
      return NextResponse.json({ success: false, error: error.message }, { status: 404 });
    }
    return handleAuthError(error);
  }
}
