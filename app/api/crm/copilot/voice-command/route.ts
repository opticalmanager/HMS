import crypto from "node:crypto";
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
import { recordAiAudit } from "@/modules/ai/telemetry";
import {
  executeCopilotTool,
  getAuthorizedToolPromptList,
  type EvaPageContext,
} from "@/modules/ai/copilot/tool-registry";
import { validateCopilotToolArgs } from "@/modules/ai/copilot/tool-schemas";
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
  safeParseToolArgsJson,
  buildVoicePlannerSystemPrompt,
  type VoiceCommandStreamEvent,
  type VoicePlan,
} from "@/modules/ai/copilot/voice-planner";

export const maxDuration = 45;

const MAX_AUDIO_BYTES = 10 * 1024 * 1024; // 10 MB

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
const normalizePlan = (raw: z.input<typeof voicePlanSchema>): VoicePlan => ({
  transcript: raw.transcript ?? "",
  summary: raw.summary ?? "",
  commands: (raw.commands ?? []).map((c) => ({
    tool: c.tool,
    argsJson: c.argsJson ?? "{}",
  })),
  needsFullContextRetry: raw.needsFullContextRetry ?? false,
  clarification:
    raw.clarification && raw.clarification.question?.trim()
      ? {
          question: raw.clarification.question.trim(),
          missingFields: Array.isArray(raw.clarification.missingFields)
            ? raw.clarification.missingFields.filter(Boolean)
            : [],
          quickReplies: Array.isArray(raw.clarification.quickReplies)
            ? raw.clarification.quickReplies
                .filter((qr) => qr.label && qr.value)
                .slice(0, 5)
            : [],
          pendingIntentTool: raw.clarification.pendingIntentTool ?? "",
          pendingIntentArgsJson: raw.clarification.pendingIntentArgsJson ?? "{}",
        }
      : null,
});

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

          let ctx = await defaultChatOrchestrator.buildContext({
            organizationId: clinicId,
            branchId: pageCtx?.activeBranchId ?? null,
            allowedBranchIds,
            actorUserId: user.id,
            patientId: pageCtx?.activePatientId ?? null,
            appointmentId: pageCtx?.activeAppointmentId ?? null,
            tier: activeTier,
            skipPatientLookup: activeTier === "fast" && Boolean(pageCtx?.activePatientName),
          });

          const systemPrompt = buildVoicePlannerSystemPrompt({
            role,
            allowedPages: staffAccess.allowedPages,
            ctx,
            pageCtx,
            authorizedTools,
            includeTranscriptionRules: inputMode === "audio",
            tier: activeTier,
            recentTurns,
            pendingIntent,
          });

          const llmStart = Date.now();
          let plan: VoicePlan;
          if (inputMode === "audio" && audioBase64) {
            const structured = await defaultLlmClient.generateStructuredFromAudio(
              {
                organizationId: clinicId,
                traceId,
                channel: "WEB_COPILOT",
                actorRole: role,
                actorId: user.id,
                task: "voice_turn",
                audioBase64,
                mimeType: audioMimeType,
                systemPrompt,
                userPrompt:
                  "Transcribe verbatim and plan the matching tool commands using argsJson strings.",
                temperature: 0,
                maxOutputTokens: 700,
                thinkingBudget: 0,
                timeoutMs: 14000,
              },
              voicePlanSchema
            );
            plan = normalizePlan(structured.data);
          } else {
            const structured = await defaultLlmClient.generateStructured(
              {
                organizationId: clinicId,
                traceId,
                channel: "WEB_COPILOT",
                actorRole: role,
                actorId: user.id,
                task: "voice_turn",
                systemPrompt,
                userPrompt: commandText,
                temperature: 0,
                maxOutputTokens: 700,
                thinkingBudget: 0,
                timeoutMs: 10000,
              },
              voicePlanSchema
            );
            plan = normalizePlan(structured.data);
          }
          llmMs += Date.now() - llmStart;

          const transcript = (plan.transcript || commandText || "").trim();
          if (transcript) {
            send({ type: "transcript", transcript });
          }

          // Guardrail check on transcribed audio text before running tools
          if (inputMode === "audio" && transcript) {
            const audioGuardrail = validateAiInput(transcript, "WEB_COPILOT");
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

          // Automatic Tier 0 -> Tier 2 upgrade when model needs queue/staff context (no 2nd audio upload!)
          if (plan.needsFullContextRetry && activeTier === "fast" && transcript) {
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
            const retryStructured = await defaultLlmClient.generateStructured(
              {
                organizationId: clinicId,
                traceId,
                channel: "WEB_COPILOT",
                actorRole: role,
                actorId: user.id,
                task: "voice_turn",
                systemPrompt: upgradedPrompt,
                userPrompt: transcript,
                temperature: 0,
                maxOutputTokens: 700,
                thinkingBudget: 0,
                timeoutMs: 10000,
              },
              voicePlanSchema
            );
            llmMs += Date.now() - retryStart;
            plan = {
              ...normalizePlan(retryStructured.data),
              transcript,
            };
          }

          send({
            type: "status",
            stage: "executing",
            label: pageCtx?.activeWorkupReason
              ? `Applying to ${pageCtx.activeWorkupReason.replace(/_/g, " ")}…`
              : "Applying command…",
          });

          const execStart = Date.now();
          for (const cmd of plan.commands) {
            const parsedArgs = safeParseToolArgsJson(cmd.argsJson);
            if (!parsedArgs.ok) {
              toolErrors.push(`Invalid args for '${cmd.tool}': ${parsedArgs.error}`);
              continue;
            }
            const checkedArgs = validateCopilotToolArgs(cmd.tool, parsedArgs.data);
            if (!checkedArgs.success) {
              toolErrors.push(checkedArgs.error);
              continue;
            }

            const execRes = await executeCopilotTool(cmd.tool, checkedArgs.data, {
              organizationId: clinicId,
              branchId: pageCtx?.activeBranchId ?? null,
              allowedBranchIds,
              actorUserId: user.id,
              actorRole: role,
              allowedPages: staffAccess.allowedPages,
              staffAccess: evaAccess,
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
            summary: plan.summary || (transcript ? "Done." : "No speech detected."),
            errors: toolErrors,
            meta: { tier: activeTier, llmMs, toolExecMs, totalMs },
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Voice command failed.";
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
