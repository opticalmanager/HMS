import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  getEffectiveBranchScope,
  getStaffAccessContext,
  handleAuthError,
  requireApiAccess,
} from "@/lib/auth-guard";
import { canUseEvaTool } from "@/modules/ai/copilot/access-policy";
import { createLiveSpeechPass } from "@/modules/ai/live-speech";
import { EvaLookupService } from "@/services/domain/eva-lookup-service";

const bodySchema = z.object({ branchId: z.string().uuid().nullish() }).strict();

/**
 * POST /api/crm/copilot/live-speech
 * One-time pass for live dictation. The names of patients around today, as far as this
 * person may see them, go along as spelling hints.
 */
export async function POST(request: NextRequest) {
  try {
    const { clinicId, user, role } = await requireApiAccess(
      { clinic: ["read"] },
      {
        headers: request.headers,
        redirectIfUnauthorized: false,
        pathname: request.nextUrl.pathname,
        control: "canUseAiCopilot",
      }
    );
    const body = bodySchema.safeParse(await request.json().catch(() => ({})));
    if (!body.success) {
      return NextResponse.json({ success: false, error: "Invalid request" }, { status: 400 });
    }
    const [branchScope, staffAccess] = await Promise.all([
      getEffectiveBranchScope(clinicId, user.id, role),
      getStaffAccessContext(clinicId, user.id, role),
    ]);
    const names = canUseEvaTool("list_appointments", { role, ...staffAccess }).allowed
      ? await EvaLookupService.listNamesAroundToday(
          {
            organizationId: clinicId,
            branchIds: branchScope.isRestricted ? branchScope.allowedBranchIds : undefined,
            limitPatients: true,
          },
          body.data.branchId ?? null
        )
      : { doctors: [], patients: [] };
    const pass = await createLiveSpeechPass([
      ...names.doctors.slice(0, 10),
      ...names.patients.slice(0, 50),
    ]).catch(() => null);
    if (!pass) {
      // The browser then sends the recording after the person stops, as before.
      return NextResponse.json(
        { success: false, error: "Live dictation is not available right now." },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { success: true, ...pass },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    return handleAuthError(error);
  }
}
