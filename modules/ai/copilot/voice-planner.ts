import { z } from "zod";
import { OPD_WORKUP_REASONS } from "@/lib/validations/opd-workup";
import type { ClinicRole } from "@/lib/auth-permissions";
import type {
  CopilotContextData,
  EvaPageAction,
  EvaPageContext,
} from "./tool-registry";
import { buildActiveWorkupPromptSection } from "./workup-schema-catalog";

/**
 * Shared client-safe Zod schema for `pageContext` across voice & page-command routes.
 */
export const evaPageContextSchema = z.object({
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
});

export const recentTurnSchema = z.object({
  role: z.enum(["user", "assistant"]),
  text: z.string().max(600),
});

/**
 * Gemini OpenAPI-3-safe structured plan schema.
 * Uses `argsJson: z.string()` instead of arbitrary `z.record(z.string(), z.unknown())`
 * so `responseSchema` never fails under OpenAPI 3 strict object validation.
 */
export const voicePlanSchema = z.object({
  transcript: z.string().default(""),
  summary: z.string().default(""),
  commands: z
    .array(
      z.object({
        tool: z.string().min(1),
        argsJson: z.string().default("{}"),
      })
    )
    .max(10)
    .default([]),
  needsFullContextRetry: z.boolean().default(false),
});

export type VoicePlan = z.infer<typeof voicePlanSchema>;

export type VoiceCommandStreamEvent =
  | {
      type: "status";
      stage: "understanding" | "executing" | "upgrading_context";
      label: string;
    }
  | { type: "transcript"; transcript: string }
  | { type: "page_action"; action: EvaPageAction }
  | {
      type: "action_card";
      card: { cardType: string; payload: Record<string, unknown> };
    }
  | { type: "error"; message: string }
  | {
      type: "done";
      summary: string;
      errors: string[];
      meta: {
        tier: "fast" | "standard" | "full";
        llmMs: number;
        toolExecMs: number;
        totalMs: number;
      };
    };

/**
 * Safely parses `cmd.argsJson` returned by Gemini without throwing on malformed JSON.
 */
export function safeParseToolArgsJson(
  argsJson: string | undefined | null
): { ok: true; data: Record<string, unknown> } | { ok: false; error: string } {
  const raw = (argsJson ?? "").trim();
  if (!raw) return { ok: true, data: {} };

  const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/.exec(raw);
  const candidate = fenceMatch ? fenceMatch[1].trim() : raw;
  try {
    const parsed: unknown = JSON.parse(candidate);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, error: "Tool argsJson must decode to a JSON object." };
    }
    return { ok: true, data: parsed as Record<string, unknown> };
  } catch (err) {
    return {
      ok: false,
      error: `Malformed tool argsJson: ${err instanceof Error ? err.message : "invalid JSON"}`,
    };
  }
}

export function buildVoicePlannerSystemPrompt(params: {
  role: ClinicRole;
  ctx: CopilotContextData;
  pageCtx: EvaPageContext | null;
  authorizedTools: string[];
  includeTranscriptionRules: boolean;
  tier: "fast" | "standard" | "full";
  recentTurns?: Array<{ role: "user" | "assistant"; text: string }>;
}): string {
  const { role, ctx, pageCtx, authorizedTools, includeTranscriptionRules, tier, recentTurns } = params;

  const workupSection = buildActiveWorkupPromptSection(
    pageCtx?.activeWorkupReason ?? null,
    pageCtx?.availableWorkupReasons
  );

  const queueLine =
    tier === "fast"
      ? "not loaded (set needsFullContextRetry: true if speaker asks to select/switch patient, check queue/slots, or notify staff)"
      : ctx.queue
          .slice(0, 15)
          .map((q) => `#${q.tokenNumber} ${q.patientName}`)
          .join(", ") || "none";

  const staffLine =
    tier !== "full"
      ? "not loaded (set needsFullContextRetry: true if speaker asks to @tag or notify staff)"
      : ctx.staffList
          .slice(0, 20)
          .map((s) => `${s.name} (${s.role})`)
          .join(", ") || "none";

  const filledLine =
    pageCtx?.filledFieldKeys && pageCtx.filledFieldKeys.length > 0
      ? pageCtx.filledFieldKeys.slice(0, 30).join(", ")
      : "none";

  const turnsSection =
    recentTurns && recentTurns.length > 0
      ? `\nRECENT TURNS:\n${recentTurns.map((t) => `${t.role}: ${t.text}`).join("\n")}`
      : "";

  return `You are Eva AI, an ultra-accurate, zero-hallucination clinical CRM voice agent.
${
  includeTranscriptionRules
    ? `STEP 1 — VERBATIM TRANSCRIPTION: Put the exact spoken words (English/Roman-Hindi, preserving numbers, signs +/-, optometry terms like SPH/CYL/AXIS/BCVA/NPA/NPC/NRA/PRA/OD/OS/OU/RGP/Scleral/Soft Lens/Myopia/Orthoptics/BV, and patient names) into "transcript". If audio is silent/unintelligible, return transcript: "", commands: [], summary: "No speech detected.".`
    : `Put the user's exact input command text into "transcript".`
}
STEP 2 — CLAUSE-BY-CLAUSE PLANNING: Emit ONLY exact tool commands covering EVERY explicitly stated clause. Each command MUST encode its JSON object arguments inside "argsJson" (stringified valid JSON object).

STRICT RULES:
1. ZERO FABRICATION: Never invent measurements, sphere/cyl/axis, duration, drug names, dosages, prices, diagnoses, or dates not stated by the speaker.
2. STRICT RBAC: Emit ONLY tools from AUTHORIZED TOOLS for role '${role}'.
3. NEVER NAVIGATE TO CURRENT PAGE: Active Page is '${pageCtx?.pathname || "unknown"}'.
4. MULTI-TARGET COMMANDS (emit in order):
   - Switch/add workup tab -> "switch_or_add_opd_workup"
   - Fill active workup form fields -> "patch_opd_workup" (always include explicit "workupReason")
   - Medicines / eye drops / tablets / Rx / dosage / therapy -> "prefill_opd_prescription"
   - Bill / invoice / charges / fee / ₹ / discount / UPI / cash / card -> "prefill_opd_billing"
   - Switch patient -> "select_opd_patient"
   - Open print preview -> "open_opd_modal" with argsJson '{"modal":"print"}'
   - DB-saving actions (book/cancel/reschedule appointment, block slot, register/update patient, create enquiry, notify staff) -> emit matching prepare_* / preview_* tool for 1-click confirmation.
5. TIER UPGRADE: If current context tier is 'fast' and fulfilling the speaker's request requires today's patient queue, switching patients, checking slots, or looking up/notifying staff, set "needsFullContextRetry": true and still fill "transcript" verbatim.
6. CLINICAL NORMALIZATION: "right eye"/"OD" -> rightEye/Od; "left eye"/"OS" -> leftEye/Os; "minus 2" -> "-2.00", "plus 1" -> "+1.00"; "four months" -> durationValue: "4", durationUnit: "months".

${workupSection}

CURRENT CONTEXT (tier=${tier}):
Date: ${ctx.todayDateStr} (${ctx.timezone}) | Role: ${role}
Active Page: ${pageCtx?.pathname || "unknown"} | Open Modal: ${pageCtx?.openModal || "none"}
Active Patient: ${pageCtx?.activePatientName || "none"}
Active OPD Form: ${pageCtx?.activeWorkupReason || "none"} (status: ${pageCtx?.activeWorkupStatus || "none"})
Already-Filled Keys: ${filledLine}
Queue Patients: ${queueLine}
Staff Directory: ${staffLine}${turnsSection}

AUTHORIZED TOOLS:
${authorizedTools.join("\n")}`;
}
