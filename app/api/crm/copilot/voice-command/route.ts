import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  requireApiAccess,
  handleAuthError,
  getEffectiveBranchScope,
  getStaffAccessContext,
} from "@/lib/auth-guard";
import { describeEvaError, isBusyError } from "@/lib/eva/errors";
import { validateAiInput } from "@/modules/ai/guardrails";
import { defaultLlmClient } from "@/modules/ai/llm-client";
import { recordAiAudit } from "@/modules/ai/telemetry";
import { env } from "@/lib/env";
import {
  executeCopilotTool,
  getAuthorizedToolNames,
  getAuthorizedToolPromptList,
  type EvaPageContext,
} from "@/modules/ai/copilot/tool-registry";
import {
  defaultChatOrchestrator,
  selectVoiceContextTier,
  type ContextTier,
} from "@/modules/ai/copilot/chat-orchestrator";
import {
  evaPageContextSchema,
  recentTurnSchema,
  pendingIntentSchema,
  voicePlanSchema,
  buildVoicePlanResponseSchema,
  buildVoicePlannerSystemPrompt,
  prepareCommands,
  isEmptyPlan,
  refusesForAccess,
  resolveClarificationQuestion,
  summarizeOutcome,
  type EvaPendingClarification,
  type VoiceCommandStreamEvent,
  type VoicePlan,
} from "@/modules/ai/copilot/voice-planner";

export const maxDuration = 120;

const MAX_AUDIO_BYTES = 10 * 1024 * 1024; // 10 MB

/**
 * Multi-minute clinical dictations legitimately exceed the default 4000-char
 * WEB_COPILOT guardrail cap. Prompt-injection screening still applies.
 */
const MAX_VOICE_TRANSCRIPT_CHARS = 12000;

const verbatimSttSchema = z.object({
  // Required on purpose: a default would mark the field optional for the model.
  transcript: z.string(),
});

const jsonBodySchema = z.object({
  text: z.string().trim().min(1, "Command cannot be empty").max(3000),
  pageContext: evaPageContextSchema.optional().nullable(),
  recentTurns: z.array(recentTurnSchema).max(4).optional(),
  pendingIntent: pendingIntentSchema.optional().nullable(),
});

/**
 * POST /api/crm/copilot/voice-command
 * Single-pass multimodal voice/text command planner with NDJSON streaming.
 * Replaces the legacy 2-hop `/transcribe` -> `/page-command` pipeline.
 */
const normalizePlan = (raw: z.input<typeof voicePlanSchema>): VoicePlan => {
  const rawClarification = raw.clarification;
  const questions = Array.isArray(rawClarification?.questions)
    ? rawClarification.questions
        .filter((q) => q.prompt?.trim())
        .slice(0, 3)
        .map((q, idx) => ({
          id: q.id || `q-${idx + 1}`,
          prompt: q.prompt.trim(),
          selectionType: q.selectionType === "multiple" ? ("multiple" as const) : ("single" as const),
          options: Array.isArray(q.options)
            ? q.options.filter((o) => o.label && o.value).slice(0, 6)
            : [],
        }))
    : [];

  const builtClarification: EvaPendingClarification | null =
    rawClarification && (rawClarification.question?.trim() || questions.length > 0)
      ? {
          question: (rawClarification.question ?? "").trim(),
          missingFields: Array.isArray(rawClarification.missingFields)
            ? rawClarification.missingFields.filter(Boolean)
            : [],
          quickReplies: Array.isArray(rawClarification.quickReplies)
            ? rawClarification.quickReplies
                .filter((qr) => qr.label && qr.value)
                .slice(0, 5)
            : [],
          questions,
          pendingIntentTool: rawClarification.pendingIntentTool ?? "",
          pendingIntentArgsJson: rawClarification.pendingIntentArgsJson ?? "{}",
        }
      : null;

  return {
    transcript: raw.transcript ?? "",
    summary: raw.summary ?? "",
    commands: (raw.commands ?? []).map((c) => ({
      tool: c.tool,
      argsJson: c.argsJson ?? "{}",
    })),
    needsFullContextRetry: raw.needsFullContextRetry ?? false,
    // Guarantees a clarification is never dropped just because the model only
    // populated the structured `questions[]` array.
    clarification: resolveClarificationQuestion(builtClarification),
  };
};

export async function POST(request: NextRequest) {
  const startedAt = Date.now();
  const traceId = crypto.randomUUID();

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

    const contentType = (request.headers.get("content-type") || "").toLowerCase();
    let inputMode: "audio" | "text" = "text";
    let audioBase64: string | null = null;
    let audioMimeType = "audio/webm";
    let commandText = "";
    let pageCtx: EvaPageContext | null = null;
    let recentTurns: Array<{ role: "user" | "assistant"; text: string }> = [];
    let pendingIntent: { tool: string; argsJson: string; question?: string } | null = null;

    if (contentType.includes("multipart/form-data")) {
      inputMode = "audio";
      const formData = await request.formData();
      const audioFile = formData.get("audio") as File | null;
      if (!audioFile || audioFile.size === 0) {
        return NextResponse.json(
          { success: false, error: "Audio recording is required." },
          { status: 400 }
        );
      }
      if (audioFile.size > MAX_AUDIO_BYTES) {
        return NextResponse.json(
          {
            success: false,
            error: "Audio recording exceeds maximum 10 MB payload limit.",
            code: "AI_PAYLOAD_TOO_LARGE",
          },
          { status: 413 }
        );
      }
      const rawPageCtx = formData.get("pageContext");
      if (typeof rawPageCtx === "string" && rawPageCtx.trim()) {
        try {
          const checkedCtx = evaPageContextSchema.safeParse(JSON.parse(rawPageCtx));
          if (checkedCtx.success) pageCtx = checkedCtx.data;
        } catch {
          // ignore malformed optional pageContext JSON
        }
      }
      const rawTurns = formData.get("recentTurns");
      if (typeof rawTurns === "string" && rawTurns.trim()) {
        try {
          const checkedTurns = z.array(recentTurnSchema).max(4).safeParse(JSON.parse(rawTurns));
          if (checkedTurns.success) recentTurns = checkedTurns.data;
        } catch {
          // ignore malformed optional recentTurns JSON
        }
      }
      const rawPending = formData.get("pendingIntent");
      if (typeof rawPending === "string" && rawPending.trim()) {
        try {
          const checkedPending = pendingIntentSchema.safeParse(JSON.parse(rawPending));
          if (checkedPending.success) {
            pendingIntent = {
              tool: checkedPending.data.tool ?? "",
              argsJson: checkedPending.data.argsJson ?? "{}",
              question: checkedPending.data.question,
            };
          }
        } catch {
          // ignore malformed optional pendingIntent JSON
        }
      }
      const buffer = Buffer.from(await audioFile.arrayBuffer());
      audioBase64 = buffer.toString("base64");
      audioMimeType = (audioFile.type || "audio/webm").split(";")[0].trim() || "audio/webm";
    } else {
      const rawJson = await request.json().catch(() => null);
      const parsed = jsonBodySchema.safeParse(rawJson);
      if (!parsed.success) {
        return NextResponse.json(
          { success: false, error: parsed.error.issues[0]?.message || "Invalid command" },
          { status: 400 }
        );
      }
      const guardrailCheck = validateAiInput(parsed.data.text, "WEB_COPILOT");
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
      commandText = parsed.data.text;
      pageCtx = parsed.data.pageContext ?? null;
      recentTurns = parsed.data.recentTurns ?? [];
      pendingIntent = parsed.data.pendingIntent
        ? {
            tool: parsed.data.pendingIntent.tool ?? "",
            argsJson: parsed.data.pendingIntent.argsJson ?? "{}",
            question: parsed.data.pendingIntent.question,
          }
        : null;
    }

    const evaAccess = { role, ...staffAccess };
    const authorizedTools = getAuthorizedToolPromptList(evaAccess);
    const planResponseSchema = buildVoicePlanResponseSchema(getAuthorizedToolNames(evaAccess));
    const allowedBranchIds = branchScope.isRestricted ? branchScope.allowedBranchIds : undefined;
    const initialTier: ContextTier = selectVoiceContextTier(
      pageCtx,
      inputMode === "text" ? commandText : null
    );

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (ev: VoiceCommandStreamEvent) => {
          try {
            controller.enqueue(encoder.encode(`${JSON.stringify(ev)}\n`));
          } catch {
            // stream closed by client
          }
        };

        let activeTier: ContextTier = initialTier;
        let llmMs = 0;
        let toolExecMs = 0;
        const toolErrors: string[] = [];

        try {
          send({
            type: "status",
            stage: "understanding",
            label: inputMode === "audio" ? "Understanding voice command…" : "Planning command…",
          });

          let transcript = commandText.trim();
          const llmStart = Date.now();

          // Step 1 (Audio only): Pure verbatim STT with zero tool/schema instructions
          // Guarantees 0% planning-thought leakage and preserves full 2-3 min dictations.
          if (inputMode === "audio" && audioBase64) {
            send({
              type: "status",
              stage: "understanding",
              label: "Transcribing voice note…",
            });
            const sttResult = await defaultLlmClient.generateStructuredFromAudio(
              {
                organizationId: clinicId,
                traceId,
                channel: "WEB_COPILOT",
                actorRole: role,
                actorId: user.id,
                task: "voice_turn",
                audioBase64,
                mimeType: audioMimeType,
                // Verbatim clinical dictation must NOT run on the flash-lite fast tier:
                // SPH/CYL/AXIS/BCVA values, drug names and dosages need the reasoning model.
                modelOverride: env.AI_MODEL_REASONING,
                systemPrompt:
                  "You are a verbatim clinical speech-to-text transcriber for an eye clinic CRM. " +
                  "Transcribe EXACTLY what the speaker said into plain English/Roman-Hindi text without summarizing, explaining, reasoning, or inventing anything. " +
                  "Preserve numbers, signs (+/-), durations, optometry terms (SPH, CYL, AXIS, BCVA, NPA, NPC, NRA, PRA, OD, OS, OU, RGP, Scleral, Soft Lens, Myopia, Orthoptics, BV, Thorington, axial length, prism, vault, haptic, base curve), medicines, dosages, fees, and patient names verbatim. " +
                  "If silent or unintelligible, return {\"transcript\": \"\"}.",
                userPrompt: "Transcribe this audio verbatim into JSON.",
                temperature: 0,
                maxOutputTokens: 2048,
                timeoutMs: 45000,
              },
              verbatimSttSchema
            );
            transcript = (sttResult.data.transcript || "").trim();
            if (transcript) {
              send({ type: "transcript", transcript });
            } else {
              llmMs += Date.now() - llmStart;
              send({
                type: "done",
                summary: "No speech detected. Try speaking closer to the mic.",
                errors: [],
                meta: { tier: activeTier, llmMs, toolExecMs: 0, totalMs: Date.now() - startedAt },
              });
              controller.close();
              return;
            }
          }

          // Guardrail check on transcribed audio text before running planner/tools
          if (inputMode === "audio" && transcript) {
            const audioGuardrail = validateAiInput(
              transcript,
              "WEB_COPILOT",
              MAX_VOICE_TRANSCRIPT_CHARS
            );
            if (!audioGuardrail.allowed) {
              send({ type: "error", message: "Blocked by AI safety guardrails." });
              send({
                type: "done",
                summary: "Command blocked by safety guardrails.",
                errors: ["AI_PROMPT_BLOCKED"],
                meta: { tier: activeTier, llmMs, toolExecMs: 0, totalMs: Date.now() - startedAt },
              });
              controller.close();
              return;
            }
          }

          // For audio the words are only known now, so the context tier is chosen here.
          activeTier = selectVoiceContextTier(pageCtx, transcript) as ContextTier;
          let ctx = await defaultChatOrchestrator.buildContext({
            organizationId: clinicId,
            branchId: pageCtx?.activeBranchId ?? null,
            allowedBranchIds,
            actorUserId: user.id,
            staffAccess: evaAccess,
            patientId: pageCtx?.activePatientId ?? null,
            appointmentId: pageCtx?.activeAppointmentId ?? null,
            tier: activeTier,
            skipPatientLookup: activeTier === "fast" && Boolean(pageCtx?.activePatientName),
          });

          // Step 2: Structured Planner from clean transcript text
          send({
            type: "status",
            stage: "understanding",
            label: "Planning actions…",
          });
          const plannerSystemPrompt = buildVoicePlannerSystemPrompt({
            role,
            allowedPages: staffAccess.allowedPages,
            ctx,
            pageCtx,
            authorizedTools,
            includeTranscriptionRules: false,
            tier: activeTier,
            recentTurns,
            pendingIntent,
          });
          const isLongDictation = transcript.length > 350;
          const plannerModel = isLongDictation ? env.AI_MODEL_REASONING : env.AI_MODEL_FAST;
          const requestPlan = async (
            systemPrompt: string,
            model: string,
            timeoutMs: number,
            userPrompt = transcript
          ): Promise<VoicePlan> => {
            const ask = () => defaultLlmClient.generateStructured(
              {
                organizationId: clinicId,
                traceId,
                channel: "WEB_COPILOT",
                actorRole: role,
                actorId: user.id,
                task: "voice_turn",
                modelOverride: model,
                systemPrompt,
                userPrompt,
                temperature: 0,
                maxOutputTokens: 8192,
                maxInputChars: MAX_VOICE_TRANSCRIPT_CHARS,
                timeoutMs,
                // A short command normally takes 1 to 6 seconds, so a stuck one is handed over early.
                primaryTimeoutMs: model === env.AI_MODEL_FAST ? 9000 : Math.round(timeoutMs * 0.6),
                responseSchema: planResponseSchema,
              },
              voicePlanSchema
            );
            const structured = await ask().catch(async (err: unknown) => {
              // Both models can be overloaded for a moment, which passes quickly.
              if (!isBusyError(err)) throw err;
              send({ type: "status", stage: "understanding", label: "AI is busy, trying again…" });
              await new Promise((resolve) => setTimeout(resolve, 1500));
              return ask();
            });
            return { ...normalizePlan(structured.data), transcript };
          };
          let plan = await requestPlan(
            plannerSystemPrompt,
            plannerModel,
            isLongDictation ? 45000 : 28000
          );
          // A model sometimes says that something is done without planning it, or writes
          // arguments that cannot be read. It is asked again before anything runs.
          const planOrRecheck = async (systemPrompt: string, first: VoicePlan) => {
            if (!transcript || refusesForAccess(first)) return first;
            const { problems } = prepareCommands(first);
            if (!isEmptyPlan(first) && problems.length === 0) return first;
            const note = isEmptyPlan(first)
              ? 'The last plan had no commands. Plan the commands. If this really cannot be done, return no commands and say why in "summary".'
              : `The last plan had unusable arguments: ${problems.join("; ").slice(0, 600)}. Return the whole plan again, corrected.`;
            const second = await requestPlan(
              systemPrompt,
              env.AI_MODEL_REASONING,
              25000,
              `${transcript}\n\n[${note}]`
            ).catch(() => first);
            return isEmptyPlan(second) && !isEmptyPlan(first) ? first : second;
          };
          plan = await planOrRecheck(plannerSystemPrompt, plan);
          llmMs += Date.now() - llmStart;

          // Upgrade to the full context when the model needs the queue or staff list (no 2nd audio upload!)
          if (plan.needsFullContextRetry && activeTier !== "full" && transcript) {
            activeTier = "full";
            send({
              type: "status",
              stage: "upgrading_context",
              label: "Checking clinic queue & staff…",
            });
            ctx = await defaultChatOrchestrator.buildContext({
              organizationId: clinicId,
              branchId: pageCtx?.activeBranchId ?? null,
              allowedBranchIds,
              actorUserId: user.id,
              staffAccess: evaAccess,
              patientId: pageCtx?.activePatientId ?? null,
              appointmentId: pageCtx?.activeAppointmentId ?? null,
              tier: "full",
            });
            const upgradedPrompt = buildVoicePlannerSystemPrompt({
              role,
              allowedPages: staffAccess.allowedPages,
              ctx,
              pageCtx,
              authorizedTools,
              includeTranscriptionRules: false,
              tier: "full",
              recentTurns,
              pendingIntent,
            });
            const retryStart = Date.now();
            plan = await requestPlan(upgradedPrompt, plannerModel, 28000);
            plan = await planOrRecheck(upgradedPrompt, plan);
            llmMs += Date.now() - retryStart;
          }

          send({
            type: "status",
            stage: "executing",
            label: pageCtx?.activeWorkupReason
              ? `Applying to ${pageCtx.activeWorkupReason.replace(/_/g, " ")}…`
              : "Applying command…",
          });

          const execStart = Date.now();
          const { ready, problems } = prepareCommands(plan);
          if (problems.length > 0) {
            toolErrors.push("Part of that could not be understood. Please say it again.");
          }
          for (const { tool, args } of ready) {
            const execRes = await executeCopilotTool(tool, args, {
              organizationId: clinicId,
              branchId: pageCtx?.activeBranchId ?? null,
              allowedBranchIds,
              actorUserId: user.id,
              actorRole: role,
              allowedPages: staffAccess.allowedPages,
              staffAccess: evaAccess,
              pageContext: pageCtx,
              ctx,
              spokenText: transcript,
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
              send({ type: "page_action", action });
            } else if (execRes.streamEvent?.type === "action_card") {
              send({
                type: "action_card",
                card: {
                  cardType: execRes.streamEvent.cardType,
                  payload: execRes.streamEvent.payload,
                },
              });
            } else if (typeof execRes.result?.error === "string") {
              toolErrors.push(execRes.result.error);
            }
          }
          toolExecMs = Date.now() - execStart;

          if (plan.clarification?.question) {
            send({
              type: "clarification",
              clarification: plan.clarification,
            });
          }

          const totalMs = Date.now() - startedAt;
          void recordAiAudit({
            organizationId: clinicId,
            traceId,
            channel: "WEB_COPILOT",
            actorRole: role,
            actorId: user.id,
            actionType: `voice_command_${inputMode}_${activeTier}`,
            latencyMs: totalMs,
            status: "SUCCESS",
            toolCalls: [
              {
                name: "voice_command_metrics",
                arguments: { tier: activeTier, inputMode, llmMs, toolExecMs, totalMs },
              },
            ],
          });

          send({
            type: "done",
            summary: summarizeOutcome(plan, transcript),
            errors: toolErrors,
            meta: { tier: activeTier, llmMs, toolExecMs, totalMs },
          });
        } catch (err) {
          const msg = describeEvaError(err);
          send({ type: "error", message: msg });
          send({
            type: "done",
            summary: msg,
            errors: [msg],
            meta: { tier: activeTier, llmMs, toolExecMs, totalMs: Date.now() - startedAt },
          });
        } finally {
          controller.close();
        }
      },
    });

    return new NextResponse(stream, {
      status: 200,
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-store, no-transform",
      },
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
