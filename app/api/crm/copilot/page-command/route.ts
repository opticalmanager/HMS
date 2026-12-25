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
    .max(5)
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
      actorRole: role,
      userMessage: parsed.data.transcript,
      patientId: pageCtx?.activePatientId ?? null,
      appointmentId: pageCtx?.activeAppointmentId ?? null,
    });

    const authorizedTools = getAuthorizedToolPromptList(role);

    const systemPrompt = `You are Eva AI executing a direct voice/page command inside a multi-tenant Clinic CRM.
Return ONLY valid JSON matching:
{"summary": "short 1-sentence confirmation of what you did", "commands": [{"tool": "TOOL_NAME", "args": {...}}]}

CRITICAL RULES:
1. ZERO FABRICATION: Fill ONLY fields explicitly mentioned by the user. Never invent clinical measurements, drug doses, diagnoses, or dates.
2. STRICT RBAC: Use ONLY tools listed below. If the user asks for something unavailable for role '${role}', return commands: [] and explain briefly in summary.
3. For /opd voice commands:
   - Selecting a patient -> "select_opd_patient"
   - Adding or switching a workup form tab (e.g. "add Myopia Case Sheet", "open Orthoptics", "add Scleral Lens") -> "switch_or_add_opd_workup"
   - Filling form fields -> "patch_opd_workup" (use exact nested schema keys:
     * GENERAL_OPD: chiefComplaint, durationValue, durationUnit ("days"|"weeks"|"months"), ocularExamination, diagnosisSummary, advice, followUpDate
     * ORTHOPTICS_BV: chiefComplaints, distanceBcva:{right,left,both}, nearBcva:{right,left,both}, npa:{method,odCm,osCm,ouCm}, npc:{ouCm1,target1,ouCm2,target2}, accommodativeFacility:{odCpm,osCpm,ouCpm,flipperUsedD}, vergenceFacility:{ouCpm,flipperUsedPrism}, nra, pra, otherInvestigations, otherComments
     * MYOPIA_CASE_SHEET: notes, ageOfApparentOnsetYears, usingSpectaclesSinceYears, usingContactLensYears, antiMyopiaStrategy, antiMyopiaComments, currentSpectaclePower:{rightEye:{sph,cyl,axis,bcva,addNear,remarks}, leftEye:{sph,cyl,axis,bcva,addNear,remarks}}
     * RGP_LENS / SOFT_CONTACT_LENS / SCLERAL_LENS: adviceToPatient / advice, careRegimenExplained, remarksOd, remarksOs, etc.)
   - Opening Rx / Billing / Print modal -> "open_opd_modal"
   - Switching CRM page -> "navigate_to_page"
4. For destructive or DB-saving actions (booking, cancelling, blocking slots, registering/updating patients, notifying staff), emit the matching prepare_* / preview_* tool so the user gets a 1-click confirmation card.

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
      task: "copilot_page_command",
      systemPrompt,
      userPrompt: parsed.data.transcript,
      temperature: 0.05,
    });

    const rawText = (llmRes.text || "").trim();
    const jsonMatch = /```(?:json)?\s*([\s\S]*?)```/.exec(rawText);
    const jsonStr = jsonMatch ? jsonMatch[1].trim() : rawText;

    let plan = { summary: "I understood your note, but no page action matched.", commands: [] as Array<{ tool: string; args: Record<string, unknown> }> };
    try {
      const parsedJson = JSON.parse(jsonStr);
      const checked = parsedPlanSchema.safeParse(parsedJson);
      if (checked.success) {
        plan = checked.data;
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
        pageActions.push(execRes.streamEvent.action);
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
