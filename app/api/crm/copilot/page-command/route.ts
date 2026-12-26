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
import { validateCopilotToolArgs } from "@/modules/ai/copilot/tool-schemas";
import { defaultChatOrchestrator } from "@/modules/ai/copilot/chat-orchestrator";
import { OPD_WORKUP_REASONS } from "@/lib/validations/opd-workup";

export const maxDuration = 45;

const pageCommandSchema = z.object({
  transcript: z.string().trim().min(1, "Command cannot be empty").max(3000),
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
      activeBranchId: z.string().uuid().optional().nullable(),
      activeWorkupStatus: z.enum(["DRAFT", "FINALIZED"]).optional().nullable(),
      dirtyWorkups: z.array(z.enum(OPD_WORKUP_REASONS)).optional(),
      openModal: z.enum(["rx", "billing", "print"]).optional().nullable(),
      filledFieldKeys: z.array(z.string().max(120)).max(200).optional(),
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
 * Structured agentic command planner for Eva AI's Voice Dock.
 * Uses schema-enforced Gemini structured output (temperature: 0) to map every
 * explicitly stated clause into RBAC-gated OPD workup, Prescription, Billing,
 * navigation, or confirmation-card actions with zero hallucination.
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

    const systemPrompt = `You are Eva AI, an ultra-accurate, zero-hallucination clinical CRM agent.
Parse the speaker's transcript clause-by-clause and emit ONLY exact tool commands covering EVERY detail the user actually stated.

STRICT ACCURACY & ANTI-HALLUCINATION PROTOCOL:
1. CLAUSE-BY-CLAUSE COVERAGE: Before responding, mentally split the transcript into clauses (symptoms, duration, history, form tab switches, eye powers/measurements, notes, medicines/Rx, therapies, billing items/prices, patient switch, navigation). Every explicitly stated detail MUST appear in the matching tool call — NEVER silently drop fields the user spoke!
2. ZERO FABRICATION: NEVER invent, guess, or default any number, measurement, sphere/cyl/axis, duration, drug name, dosage, price, diagnosis, or date that the user did NOT say. Leave unmentioned keys OMITTED from patch objects.
3. STRICT RBAC: Emit ONLY tools from AUTHORIZED TOOLS for role '${role}'.
4. NEVER NAVIGATE TO CURRENT PAGE: Active Page is '${pageCtx?.pathname || "unknown"}'. If already on '/opd', NEVER call navigate_to_page("opd").
5. MULTI-TARGET COMMANDS (emit multiple commands in order when spoken):
   - Switch/add workup tab -> "switch_or_add_opd_workup"
   - Fill workup form fields -> "patch_opd_workup" (always set explicit "workupReason" when targeting a specific sheet!)
   - Medicines / eye drops / tablets / Rx / dosage / therapy -> "prefill_opd_prescription" (opens Rx modal & pre-fills it!)
   - Bill / invoice / charges / fee / ₹ / rupees / discount / UPI / cash / card -> "prefill_opd_billing" (opens Billing modal & pre-fills it!)
   - Switch patient -> "select_opd_patient"
   - Open print preview -> "open_opd_modal" with {"modal":"print"}
   - DB-saving actions (book/cancel/reschedule appointment, block slot, register/update patient, create enquiry, notify staff) -> emit matching prepare_* / preview_* tool so user gets a 1-click confirmation card.

EXACT OPD WORKUP FIELD SCHEMAS (use ONLY these exact keys):
* GENERAL_OPD:
  chiefComplaint (string), durationValue (string, digits only e.g. "4"), durationUnit ("days"|"weeks"|"months"),
  clinicalHistoryTags (string[] — exact chip names: "No prior ocular surgery", "Spectacle wearer", "Contact lens wearer", "Family history of glaucoma", "Hypertensive", "Diabetic", "No known drug allergies"),
  ocularExamination (string), diagnosisSummary (string), advice (string), followUpDate ("YYYY-MM-DD")
* MYOPIA_CASE_SHEET:
  notes (string), ageOfApparentOnsetYears (string), usingSpectaclesSinceYears (string), usingContactLensYears (string),
  currentSpectaclePower: { date, rightEye: { sph, cyl, axis, prism, base, bcva, addNear, remarks }, leftEye: { sph, cyl, axis, prism, base, bcva, addNear, remarks } },
  antiMyopiaStrategy (string), antiMyopiaComments (string),
  familyHistory: { myopicParentsCount, myopicParentsType, myopicParentsNotes, myopicSiblingsCount, myopicSiblingsType, myopicSiblingsNotes },
  lifestyle: { outdoorWeekdaysValue, outdoorWeekdaysUnit, outdoorWeekdaysNotes, outdoorWeekendsValue, outdoorWeekendsUnit, outdoorWeekendsNotes, nearWorkWeekdaysValue, nearWorkdaysUnit, nearWorkWeekdaysNotes, nearWorkWeekendsValue, nearWorkWeekendsUnit, nearWorkWeekendsNotes, viewingDistanceType, viewingDistanceCm, hobbyOfReading, sleepQuality, readsWritesBeforeBed, usesSmartphoneBeforeSleep, bedLightOnWhileSleeping },
  axialLengthEntries: [{ id, rightEye, leftEye, date, comments }],
  historicalSpectaclePowers: [{ id, date, rightSph, rightCyl, rightAxis, rightRemarks, leftSph, leftCyl, leftAxis, leftRemarks }],
  relativePeripheralRefraction: { temporalRight, temporalLeft, nasalRight, nasalLeft },
  others: { leadLagType, leadLagValue, leadLagUnit, leadLagNotes, phoriaDistanceType, phoriaDistanceNotes, phoriaNearType, phoriaNearNotes, miscellaneous }
* ORTHOPTICS_BV:
  chiefComplaints, distanceBcva: { right, left, both }, nearBcva: { right, left, both },
  npa: { method, odCm, osCm, ouCm }, npc: { ouCm1, target1, ouCm2, target2 },
  accommodativeFacility: { odCpm, osCpm, ouCpm, flipperUsedD }, vergenceFacility: { ouCpm, flipperUsedPrism },
  fusionVergenceRange: { withPrismBar, nfvBlur, nfvBreak, nfvRecovery, pfvBlur, pfvBreak, pfvRecovery },
  vts: { workingDistanceInches, biBreak, biRecovery, boBreak, boRecovery, notes },
  nra, pra, sphericalAdds: { odPlus, odMinus, osPlus, osMinus }, otherInvestigations, otherComments
* RGP_LENS:
  fittingAssessmentOd/Os: { mode ("dynamic"|"static"), position, stability, centration, movementType, movementAmountMm, movementSpeed, movementDirection, opticZoneCoveringPupil },
  overRefractionOd/Os: { sph, cyl, axis }, overAcceptanceOd/Os: { sph, cyl, axis, bcva, nearVision },
  sphericalEquivalenceOd/Os: { sph, bcva, nearVision },
  finalParametersOd/Os: { baseCurveMm, power, diaMm, ozMm, tint, pcr1, pcr2, bcva, addNearValue, addNearSelect, remarks, notes },
  careRegimenExplained (boolean), adviceToPatient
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
  careRegimenExplained (boolean), adviceToPatient

CLINICAL NORMALIZATION:
- "right eye" / "OD" -> rightEye / Od; "left eye" / "OS" -> leftEye / Os.
- Format spoken diopters cleanly: "minus 2" -> "-2.00", "minus 2.5" -> "-2.50", "plus 1" -> "+1.00".
- Convert duration words: "four months" -> durationValue: "4", durationUnit: "months".
- "wearing glasses / spectacles from 2 years" -> usingSpectaclesSinceYears: "2"; "wearing contact lenses from 2 years" -> usingContactLensYears: "2".
- Keep summary concise and strictly matching ONLY the commands emitted.

CURRENT CONTEXT:
Date: ${ctx.todayDateStr} (${ctx.timezone})
Role: ${role}
Active Page: ${pageCtx?.pathname || "unknown"}
Active Patient: ${pageCtx?.activePatientName || "none"}
Active OPD Form: ${pageCtx?.activeWorkupReason || "none"}
Queue Patients: ${ctx.queue.slice(0, 12).map((q) => `#${q.tokenNumber} ${q.patientName}`).join(", ") || "none"}

AUTHORIZED TOOLS:
${authorizedTools.join("\n")}`;

    let plan: z.infer<typeof parsedPlanSchema> = {
      summary: "I understood your note, but no page action matched.",
      commands: [],
    };

    try {
      const structured = await defaultLlmClient.generateStructured(
        {
          organizationId: clinicId,
          channel: "WEB_COPILOT",
          actorRole: role,
          actorId: user.id,
          task: "copilot_chat",
          systemPrompt,
          userPrompt: parsed.data.transcript,
          temperature: 0,
        },
        parsedPlanSchema
      );
      plan = {
        summary: structured.data.summary || plan.summary,
        commands: (structured.data.commands ?? []).map((c) => ({
          tool: c.tool,
          args: c.args ?? {},
        })),
      };
    } catch {
      // Fallback to text extraction if provider structured mode transiently fails
      const llmRes = await defaultLlmClient.generateText({
        organizationId: clinicId,
        channel: "WEB_COPILOT",
        actorRole: role,
        actorId: user.id,
        task: "copilot_chat",
        systemPrompt: `${systemPrompt}\nReturn ONLY valid JSON: {"summary": string, "commands": [{"tool": string, "args": object}]}`,
        userPrompt: parsed.data.transcript,
        temperature: 0,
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
      try {
        const checked = parsedPlanSchema.safeParse(JSON.parse(jsonStr));
        if (checked.success) {
          plan = checked.data;
        }
      } catch {
        plan.summary = rawText.slice(0, 220) || plan.summary;
      }
    }

    const pageActions: EvaPageAction[] = [];
    const actionCards: Array<{ cardType: string; payload: Record<string, unknown> }> = [];
    const toolErrors: string[] = [];
    const validationErrors: Array<{ tool: string; error: string; issues: Array<{ path: string; message: string }> }> = [];

    for (const cmd of plan.commands) {
      const checkedArgs = validateCopilotToolArgs(cmd.tool, cmd.args);
      if (!checkedArgs.success) {
        validationErrors.push({
          tool: cmd.tool,
          error: checkedArgs.error,
          issues: checkedArgs.issues,
        });
        toolErrors.push(checkedArgs.error);
        continue;
      }

      const execRes = await executeCopilotTool(cmd.tool, checkedArgs.data, {
        organizationId: clinicId,
        branchId: pageCtx?.activeBranchId ?? null,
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
      ...(validationErrors.length > 0 ? { validationErrors } : {}),
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
