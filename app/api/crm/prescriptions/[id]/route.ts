import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { assertInBranchLimit, handleAuthError, requireOpdAccess } from "@/lib/auth-guard";
import {
  PrescriptionDomainService,
  AlreadyApprovedError,
  PrescriptionNotFoundError,
} from "@/services/domain/prescription-service";

const patchPrescriptionSchema = z.object({
  chiefComplaint: z.string().nullable().optional(),
  symptoms: z.array(z.string()).optional(),
  diagnosis: z.string().nullable().optional(),
  advice: z.string().nullable().optional(),
  followUpDate: z.string().nullable().optional(),
  followUpInstructions: z.string().nullable().optional(),
  therapies: z
    .array(
      z.object({
        itemType: z.enum(["therapy", "test"]).optional(),
        therapyName: z.string().min(1),
        frequency: z.string().optional(),
        duration: z.string().optional(),
        instructions: z.string().optional(),
        fromOpd: z.boolean().optional(),
      })
    )
    .optional(),
  items: z
    .array(
      z.object({
        spokenName: z.string().optional(),
        brandName: z.string().min(1),
        genericName: z.string().nullable().optional(),
        medicineMasterId: z.string().nullable().optional(),
        strength: z.string().nullable().optional(),
        // A draft may still miss these. The screen asks for them before approving.
        dosage: z.string(),
        frequency: z.string(),
        durationDays: z.number().int().min(0).max(3650),
        instructions: z.string().optional(),
        confidence: z.number().optional(),
        matchScore: z.number().optional(),
        needsReview: z.boolean().optional(),
      })
    )
    .optional(),
});

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { clinicId, branchLimit } = await requireOpdAccess("read", {
      headers: request.headers,
      redirectIfUnauthorized: false,
      pathname: request.nextUrl.pathname,
    });

    const { id } = await context.params;
    const prescription = await PrescriptionDomainService.getPrescriptionById(
      clinicId,
      id
    );
    if (!prescription) {
      return NextResponse.json(
        { success: false, error: "Prescription not found" },
        { status: 404 }
      );
    }

    assertInBranchLimit(branchLimit, prescription.branchId);

    return NextResponse.json({
      success: true,
      prescription,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { clinicId, branchLimit } = await requireOpdAccess("draft", {
      headers: request.headers,
      redirectIfUnauthorized: false,
      pathname: request.nextUrl.pathname,
    });

    const { id } = await context.params;
    const body = await request.json().catch(() => null);
    const parsed = patchPrescriptionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid prescription update",
        },
        { status: 400 }
      );
    }

    if (branchLimit) {
      const existing = await PrescriptionDomainService.getPrescriptionById(clinicId, id);
      assertInBranchLimit(branchLimit, existing?.branchId);
    }

    const updated = await PrescriptionDomainService.updateDraftPrescription(
      clinicId,
      id,
      {
        chiefComplaint: parsed.data.chiefComplaint,
        symptomsJson: parsed.data.symptoms,
        diagnosis: parsed.data.diagnosis,
        advice: parsed.data.advice,
        followUpInstructions: parsed.data.followUpInstructions,
        therapiesJson: parsed.data.therapies,
        followUpDate:
          parsed.data.followUpDate === undefined
            ? undefined
            : parsed.data.followUpDate
            ? new Date(parsed.data.followUpDate)
            : null,
        items: parsed.data.items?.map((item) => ({
          spokenName: item.spokenName || item.brandName,
          brandName: item.brandName,
          genericName: item.genericName ?? null,
          medicineMasterId: item.medicineMasterId ?? null,
          strength: item.strength ?? null,
          dosage: item.dosage,
          frequency: item.frequency,
          durationDays: item.durationDays,
          instructions: item.instructions,
          confidence: item.confidence ?? 1,
          matchScore: item.matchScore ?? 1,
          needsReview: item.needsReview ?? false,
        })),
      }
    );

    return NextResponse.json({
      success: true,
      prescription: updated,
    });
  } catch (error) {
    if (error instanceof PrescriptionNotFoundError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: 404 }
      );
    }
    if (error instanceof AlreadyApprovedError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: 409 }
      );
    }
    return handleAuthError(error);
  }
}
