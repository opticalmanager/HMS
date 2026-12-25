import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  requireApiAccess,
  handleAuthError,
  getEffectiveBranchScope,
  getStaffAccessContext,
} from "@/lib/auth-guard";
import { validateAiInput } from "@/modules/ai/guardrails";
import { defaultLlmClient } from "@/modules/ai/llm-client";
import {
  executeCopilotTool,
  getAuthorizedToolPromptList,
  type EvaPageAction,
} from "@/modules/ai/copilot/tool-registry";
import { defaultChatOrchestrator } from "@/modules/ai/copilot/chat-orchestrator";
import { OPD_WORKUP_REASONS } from "@/lib/validations/opd-workup";

export const maxDuration = 45;

const pageCommandSchema = z.object({
  transcript: z.string().trim().min(1, "Command cannot be empty").max(2000),
  pageContext: z
    .object({
      pathname: z.string().max(200),
      pageLabel: z.string().max(80).optional(),
      activeAppointmentId: z.string().uuid().optional().nullable(),
      activePatientId: z.string().uuid().optional().nullable(),
      activePatientName: z.string().max(160).optional().nullable(),
      activeWorkupReason: z.enum(OPD_WORKUP_REASONS).optional().nullable(),
      availableWorkupReasons: z.array(z.enum(OPD_WORKUP_REASONS)).optional(),
      activeWorkupSummary: z.record(z.string(), z.unknown()).optional().nullable(),
    })
    .optional()
    .nullable(),
});

const parsedPlanSchema = z.object({
  summary: z.string().default("Done."),
  commands: z
    .array(
      z.object({
        tool: z.string().min(1),
        args: z.record(z.string(), z.unknown()).default({}),
      })
    )
    .max(10)
    .default([]),
});

/**
 * POST /api/crm/copilot/page-command
 * Fast structured command endpoint used by Eva AI's in-page Voice Dictation Dock.
 * Interprets a spoken/typed instruction into 1–5 RBAC-gated page_action or action_card outputs.
 */
export async function POST(request: NextRequest) {
  try {
    const { clinicId, user, role } = await requireApiAccess(
      { appointment: ["read"] },
      {
        headers: request.headers,
        redirectIfUnauthorized: false,
        pathname: request.nextUrl.pathname,
        control: "canUseAiCopilot",
      }
    );

    const [branchScope, staffAccess] = await Promise.all([
      getEffectiveBranchScope(clinicId, user.id, role),
      getStaffAccessContext(clinicId, user.id, role),
    ]);

    const body = await request.json().catch(() => null);
    const parsed = pageCommandSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid command" },
        { status: 400 }
      );
    }

    const guardrailCheck = validateAiInput(parsed.data.transcript, "WEB_COPILOT");
    if (!guardrailCheck.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: "Blocked by AI safety guardrails.",
          code: "AI_PROMPT_BLOCKED",
        },
        { status: 400 }
      );
    }

    const pageCtx = parsed.data.pageContext ?? null;
    const ctx = await defaultChatOrchestrator.buildContext({
      organizationId: clinicId,
      branchId: null,
      allowedBranchIds: branchScope.isRestricted ? branchScope.allowedBranchIds : undefined,
      actorUserId: user.id,
      patientId: pageCtx?.activePatientId ?? null,
      appointmentId: pageCtx?.activeAppointmentId ?? null,
    });

    const authorizedTools = getAuthorizedToolPromptList(role);

    const systemPrompt = `You are Eva AI executing a direct voice/page command inside a multi-tenant eye-clinic CRM.
Return ONLY valid JSON matching:
{"summary": "short 1-sentence confirmation of what you did", "commands": [{"tool": "TOOL_NAME", "args": {...}}]}

CRITICAL RULES:
1. ZERO FABRICATION: Fill ONLY fields explicitly stated by the user. Never invent clinical measurements, drug doses, diagnoses, or dates.
2. STRICT RBAC: Use ONLY tools listed below. If the user asks for something unavailable for role '${role}', return commands: [] and explain briefly in summary.
3. NEVER NAVIGATE TO THE CURRENT PAGE:
   - Active Page is '${pageCtx?.pathname || "unknown"}'. If the user is already on '/opd', DO NOT call "navigate_to_page" with page="opd" or "OPD"!
   - Only call "navigate_to_page" when the user explicitly asks to go to a DIFFERENT page (e.g., billing, patients, appointments, inventory, reports, settings).
4. ON '/opd', USE THESE TOOLS DIRECTLY:
   - Selecting/switching patient -> "select_opd_patient" with {"query": "patient name/token/UHID"}
   - Adding or switching a workup form tab -> "switch_or_add_opd_workup" with {"workupReason": "MYOPIA_CASE_SHEET" | "ORTHOPTICS_BV" | "RGP_LENS" | "SCLERAL_LENS" | "SOFT_CONTACT_LENS" | "GENERAL_OPD"}
   - Entering/filling ANY form fields -> "patch_opd_workup" with {"workupReason": "...", "summary": "brief description of fields filled", "patch": { ...exact nested keys... }}
   - If the user mentions a DIFFERENT form AND field values (e.g. "open Myopia Case Sheet and enter right eye minus 2.50, onset 8 years"), emit BOTH "switch_or_add_opd_workup" AND "patch_opd_workup" (with workupReason="MYOPIA_CASE_SHEET") in the same commands array!
   - Opening Rx / Billing / Print modal -> "open_opd_modal" with {"modal": "rx" | "billing" | "print"}
5. EXACT OPD WORKUP FIELD SCHEMAS (use ONLY exact keys below):
   * GENERAL_OPD:
     chiefComplaint (string), durationValue (string), durationUnit ("days"|"weeks"|"months"),
     clinicalHistoryTags (string[] — use EXACT chip strings when applicable: "No prior ocular surgery", "Spectacle wearer", "Contact lens wearer", "Family history of glaucoma", "Hypertensive", "Diabetic", "No known drug allergies"), ocularExamination (string), diagnosisSummary (string),
     advice (string), followUpDate ("YYYY-MM-DD")
   * MYOPIA_CASE_SHEET:
     notes (string), ageOfApparentOnsetYears (string), usingSpectaclesSinceYears (string), usingContactLensYears (string),
     currentSpectaclePower: { date, rightEye: { sph, cyl, axis, prism, base, bcva, addNear, remarks }, leftEye: { sph, cyl, axis, prism, base, bcva, addNear, remarks } },
     antiMyopiaStrategy (string), antiMyopiaComments (string),
     familyHistory: { myopicParentsCount, myopicParentsType, myopicParentsNotes, myopicSiblingsCount, myopicSiblingsType, myopicSiblingsNotes },
     lifestyle: { outdoorWeekdaysValue, outdoorWeekdaysUnit, outdoorWeekdaysNotes, outdoorWeekendsValue, outdoorWeekendsUnit, outdoorWeekendsNotes, nearWorkWeekdaysValue, nearWorkWeekdaysUnit, nearWorkWeekdaysNotes, nearWorkWeekendsValue, nearWorkWeekendsUnit, nearWorkWeekendsNotes, viewingDistanceType, viewingDistanceCm, hobbyOfReading, sleepQuality, readsWritesBeforeBed, usesSmartphoneBeforeSleep, bedLightOnWhileSleeping },
     axialLengthEntries: [{ id, rightEye, leftEye, date, comments }],
     historicalSpectaclePowers: [{ id, date, rightSph, rightCyl, rightAxis, rightRemarks, leftSph, leftCyl, leftAxis, leftRemarks }],
     relativePeripheralRefraction: { temporalRight, temporalLeft, nasalRight, nasalLeft },
     others: { leadLagType, leadLagValue, leadLagUnit, leadLagNotes, phoriaDistanceType, phoriaDistanceNotes, phoriaNearType, phoriaNearNotes, miscellaneous }
   * ORTHOPTICS_BV:
     chiefComplaints (string),
     distanceBcva: { right, left, both }, nearBcva: { right, left, both },
     npa: { method, odCm, osCm, ouCm },
     npc: { ouCm1, target1, ouCm2, target2 },
     accommodativeFacility: { odCpm, osCpm, ouCpm, flipperUsedD },
     vergenceFacility: { ouCpm, flipperUsedPrism },
     fusionVergenceRange: { withPrismBar, nfvBlur, nfvBreak, nfvRecovery, pfvBlur, pfvBreak, pfvRecovery },
     vts: { workingDistanceInches, biBreak, biRecovery, boBreak, boRecovery, notes },
     nra, pra, sphericalAdds: { odPlus, odMinus, osPlus, osMinus },
     otherInvestigations, otherComments
   * RGP_LENS:
     fittingAssessmentOd/Os: { mode ("dynamic"|"static"), position, stability, centration, movementType, movementAmountMm, movementSpeed, movementDirection, opticZoneCoveringPupil },
     overRefractionOd/Os: { sph, cyl, axis }, overAcceptanceOd/Os: { sph, cyl, axis, bcva, nearVision },
     sphericalEquivalenceOd/Os: { sph, bcva, nearVision },
     finalParametersOd/Os: { baseCurveMm, power, diaMm, ozMm, tint, pcr1, pcr2, bcva, addNearValue, addNearSelect, remarks, notes },
     careRegimenExplained (boolean), adviceToPatient (string)
   * SCLERAL_LENS:
     averageWearingTimeHrs, wearingRemarks, ageOfContactLensYears, ageOfContactLensMonths, wakingWearingTimeHrs, usageOfSaline, dailyCleaner, historySleepingWithCl,
     visionUnit, distanceVisionOd, distanceVisionOs, nearVisionOd, nearVisionOs,
     overAcceptanceOd/Os: { sph, cyl, axis, bcva, nearVision, addNear },
     fittingAssessmentOd/Os: { vault, haptic, mhc, edgeLift, impingement, lensMovement, conjunctivalCrowding, frontSurfaceDebris, debriCollection },
     corneaOdNotes, corneaOsNotes, impressionOfFitOd, impressionOfFitOs, finalAdjustmentOd, finalAdjustmentOs, remarksOd, remarksOs, preOrderTrainingSession, advice
   * SOFT_CONTACT_LENS:
     fittingAssessmentOd/Os: { coverage, centrationXMm, centrationYMm, displacement, movementAmountMm, lagType, lagMm, tightnessPercent, fluting, rotationDeg, rotationDirection, impression },
     overRefractionOd/Os: { sph, cyl, axis }, overAcceptanceOd/Os: { sph, cyl, axis, bcva, nearVision },
     sphericalEquivalenceOd/Os: { sph, cyl, axis },
     finalParametersOd/Os: { baseCurveMm, sph, cyl, axis, diameterMm, bcva, addNearValue, addNearSelect, remarks, notes },
     careRegimenExplained (boolean), adviceToPatient (string)
   Note: When doctor mentions "right eye" / "OD" map to rightEye / Od; "left eye" / "OS" map to leftEye / Os. Format diopter powers cleanly (e.g. "-2.50", "+1.25").
6. For destructive or DB-saving actions (booking, cancelling, blocking slots, registering/updating patients, notifying staff), emit the matching prepare_* / preview_* tool so the user gets a 1-click confirmation card.

EXAMPLE:
User (on /opd, active form GENERAL_OPD): "Myopia case sheet open karo aur right eye sphere minus 2.50, onset 8 years, notes fast progression add karo"
Output:
{"summary":"Opened Myopia Case Sheet and filled right eye sphere, onset, and notes.","commands":[{"tool":"switch_or_add_opd_workup","args":{"workupReason":"MYOPIA_CASE_SHEET"}},{"tool":"patch_opd_workup","args":{"workupReason":"MYOPIA_CASE_SHEET","summary":"Filled OD SPH -2.50, onset 8 yrs, notes","patch":{"ageOfApparentOnsetYears":"8","notes":"Fast progression","currentSpectaclePower":{"rightEye":{"sph":"-2.50"}}}}}]}

CURRENT CONTEXT:
Date: ${ctx.todayDateStr} (${ctx.timezone})
Role: ${role}
Active Page: ${pageCtx?.pathname || "unknown"}
Active Patient: ${pageCtx?.activePatientName || "none"}
Active OPD Form: ${pageCtx?.activeWorkupReason || "none"}
Queue Patients: ${ctx.queue.slice(0, 12).map((q) => `#${q.tokenNumber} ${q.patientName}`).join(", ") || "none"}

AUTHORIZED TOOLS:
${authorizedTools.join("\n")}`;

    const llmRes = await defaultLlmClient.generateText({
      organizationId: clinicId,
      channel: "WEB_COPILOT",
      actorRole: role,
      actorId: user.id,
      task: "copilot_chat",
      systemPrompt,
      userPrompt: parsed.data.transcript,
      temperature: 0.05,
    });

    const rawText = (llmRes.text || "").trim();
    const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/.exec(rawText);
    let jsonStr = fenceMatch ? fenceMatch[1].trim() : rawText;
    if (!jsonStr.startsWith("{")) {
      const firstBrace = jsonStr.indexOf("{");
      const lastBrace = jsonStr.lastIndexOf("}");
      if (firstBrace >= 0 && lastBrace > firstBrace) {
        jsonStr = jsonStr.slice(firstBrace, lastBrace + 1);
      }
    }

    let plan = { summary: "I understood your note, but no page action matched.", commands: [] as Array<{ tool: string; args: Record<string, unknown> }> };
    try {
      const parsedJson = JSON.parse(jsonStr);
      const checked = parsedPlanSchema.safeParse(parsedJson);
      if (checked.success) {
        plan = checked.data;
      } else {
        console.warn("[Eva page-command] Plan schema mismatch:", checked.error.issues.length);
      }
    } catch {
      plan.summary = rawText.slice(0, 220) || plan.summary;
    }

    const pageActions: EvaPageAction[] = [];
    const actionCards: Array<{ cardType: string; payload: Record<string, unknown> }> = [];
    const toolErrors: string[] = [];

    for (const cmd of plan.commands) {
      const execRes = await executeCopilotTool(cmd.tool, cmd.args, {
        organizationId: clinicId,
        branchId: null,
        allowedBranchIds: branchScope.isRestricted ? branchScope.allowedBranchIds : undefined,
        actorUserId: user.id,
        actorRole: role,
        allowedPages: staffAccess.allowedPages,
        pageContext: pageCtx,
        ctx,
        patientId: pageCtx?.activePatientId ?? null,
        appointmentId: pageCtx?.activeAppointmentId ?? null,
      });

      if (execRes.streamEvent?.type === "page_action") {
        const action = execRes.streamEvent.action;
        // Skip redundant navigation when the user is already on that exact page
        if (
          action.type === "NAVIGATE" &&
          pageCtx?.pathname &&
          action.href === pageCtx.pathname
        ) {
          continue;
        }
        pageActions.push(action);
      } else if (execRes.streamEvent?.type === "action_card") {
        actionCards.push({
          cardType: execRes.streamEvent.cardType,
          payload: execRes.streamEvent.payload,
        });
      } else if (typeof execRes.result?.error === "string") {
        toolErrors.push(execRes.result.error);
      }
    }

    return NextResponse.json({
      success: true,
      transcript: parsed.data.transcript,
      summary: plan.summary,
      pageActions,
      actionCards,
      errors: toolErrors,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
