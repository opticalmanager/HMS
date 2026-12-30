import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { opdConsultations } from "@/db/schema/clinical";
import { assertInBranchLimit, handleAuthError, requireOpdAccess } from "@/lib/auth-guard";
import {
  FINALIZED_MESSAGE,
  OpdDomainService,
  OpdLockedError,
  OpdNotFoundError,
} from "@/services/domain/opd-service";

const patchConsultationSchema = z.object({
  chiefComplaints: z.array(z.string().trim().min(1)).optional(),
  historyOfPresentIllness: z.string().nullable().optional(),
  physicalExamination: z.string().nullable().optional(),
  advice: z.string().nullable().optional(),
  followUpDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Format: YYYY-MM-DD")
    .nullable()
    .optional(),
  diagnoses: z
    .array(
      z.object({
        icdCode: z.string().optional(),
        description: z.string().min(1),
        type: z.enum(["provisional", "differential", "final"]).optional(),
        isPrimary: z.boolean().optional(),
      })
    )
    .optional(),
  labInvestigations: z.array(z.string().trim().min(1)).optional(),
  systolicBp: z.number().int().min(40).max(300).nullable().optional(),
  diastolicBp: z.number().int().min(20).max(200).nullable().optional(),
  pulseRate: z.number().int().min(20).max(250).nullable().optional(),
  temperature: z.string().nullable().optional(),
  spo2: z.number().int().min(40).max(100).nullable().optional(),
  weightKg: z.string().nullable().optional(),
  heightCm: z.string().nullable().optional(),
  bloodSugarRandom: z.number().int().min(20).max(1000).nullable().optional(),
  workupDataJson: z.record(z.string(), z.unknown()).optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { clinicId, branchLimit, canApprove } = await requireOpdAccess("draft", {
      headers: request.headers,
      redirectIfUnauthorized: false,
      pathname: request.nextUrl.pathname,
    });

    const { id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json(
        { success: false, error: "Invalid consultation UUID" },
        { status: 400 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = patchConsultationSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid consultation update payload",
        },
        { status: 400 }
      );
    }

    const [existing] = await db
      .select({
        id: opdConsultations.id,
        branchId: opdConsultations.branchId,
        status: opdConsultations.status,
      })
      .from(opdConsultations)
      .where(
        and(
          eq(opdConsultations.id, id),
          eq(opdConsultations.organizationId, clinicId)
        )
      )
      .limit(1);

    if (!existing) {
      return NextResponse.json(
        { success: false, error: "OPD consultation not found" },
        { status: 404 }
      );
    }

    assertInBranchLimit(branchLimit, existing.branchId);
    if (existing.status === "FINALIZED" && !canApprove) {
      return NextResponse.json({ success: false, error: FINALIZED_MESSAGE }, { status: 409 });
    }

    const data = parsed.data;
    const [updated] = await db
      .update(opdConsultations)
      .set({
        ...(data.chiefComplaints !== undefined ? { chiefComplaints: data.chiefComplaints } : {}),
        ...(data.historyOfPresentIllness !== undefined
          ? { historyOfPresentIllness: data.historyOfPresentIllness }
          : {}),
        ...(data.physicalExamination !== undefined
          ? { physicalExamination: data.physicalExamination }
          : {}),
        ...(data.advice !== undefined ? { advice: data.advice } : {}),
        ...(data.followUpDate !== undefined ? { followUpDate: data.followUpDate } : {}),
        ...(data.diagnoses !== undefined
          ? {
              diagnoses: data.diagnoses.map((d) => ({
                icdCode: d.icdCode ?? "",
                description: d.description,
                type: d.type ?? (d.isPrimary ? "final" : "provisional"),
              })),
            }
          : {}),
        ...(data.labInvestigations !== undefined
          ? { labInvestigations: data.labInvestigations }
          : {}),
        ...(data.systolicBp !== undefined ? { systolicBp: data.systolicBp } : {}),
        ...(data.diastolicBp !== undefined ? { diastolicBp: data.diastolicBp } : {}),
        ...(data.pulseRate !== undefined ? { pulseRate: data.pulseRate } : {}),
        ...(data.temperature !== undefined ? { temperature: data.temperature } : {}),
        ...(data.spo2 !== undefined ? { spo2: data.spo2 } : {}),
        ...(data.weightKg !== undefined ? { weightKg: data.weightKg } : {}),
        ...(data.heightCm !== undefined ? { heightCm: data.heightCm } : {}),
        ...(data.bloodSugarRandom !== undefined
          ? { bloodSugarRandom: data.bloodSugarRandom }
          : {}),
        ...(data.workupDataJson !== undefined ? { workupDataJson: data.workupDataJson } : {}),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(opdConsultations.id, id),
          eq(opdConsultations.organizationId, clinicId)
        )
      )
      .returning();

    return NextResponse.json({
      success: true,
      consultation: updated,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}

/** Removes a draft form that was added by mistake. A finalized form always stays. */
export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { clinicId, branchLimit, scope, user, role } = await requireOpdAccess("draft", {
      headers: request.headers,
      redirectIfUnauthorized: false,
      pathname: request.nextUrl.pathname,
    });
    const { id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json({ success: false, error: "Invalid consultation UUID" }, { status: 400 });
    }
    await OpdDomainService.removeDraft(
      clinicId,
      id,
      { id: user.id, email: user.email, role },
      branchLimit ?? (scope.isRestricted ? scope.allowedBranchIds : null)
    );
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof OpdNotFoundError) {
      return NextResponse.json({ success: false, error: error.message }, { status: 404 });
    }
    if (error instanceof OpdLockedError) {
      return NextResponse.json({ success: false, error: error.message }, { status: 409 });
    }
    return handleAuthError(error);
  }
}
