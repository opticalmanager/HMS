import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  requireApiAccess,
  handleAuthError,
  getEffectiveBranchScope,
  getStaffAccessContext,
} from "@/lib/auth-guard";
import { describeEvaError, evaErrorCode } from "@/lib/eva/errors";
import { validateAiInput } from "@/modules/ai/guardrails";
import { defaultLlmClient } from "@/modules/ai/llm-client";
import { recordAiAudit } from "@/modules/ai/telemetry";
import { env } from "@/lib/env";
import type { EvaPageContext } from "@/modules/ai/copilot/tool-registry";
import type { ContextTier } from "@/modules/ai/copilot/chat-orchestrator";
import {
  evaPageContextSchema,
  recentTurnSchema,
  pendingIntentSchema,
  withConversationPatient,
  type VoiceCommandStreamEvent,
} from "@/modules/ai/copilot/voice-planner";
import { runVoiceCommand } from "@/modules/ai/copilot/voice-runner";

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
  text: z.string().trim().min(1, "Command cannot be empty").max(MAX_VOICE_TRANSCRIPT_CHARS),
  pageContext: evaPageContextSchema.optional().nullable(),
  recentTurns: z.array(recentTurnSchema).max(8).optional(),
  pendingIntent: pendingIntentSchema.optional().nullable(),
  step: z.number().int().min(0).max(10).optional(),
});

/**
 * POST /api/crm/copilot/voice-command
 * Single-pass multimodal voice/text command planner with NDJSON streaming.
 * Replaces the legacy 2-hop `/transcribe` -> `/page-command` pipeline.
 */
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
    let step = 0;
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
          if (checkedCtx.success) pageCtx = withConversationPatient(checkedCtx.data);
        } catch {
          // ignore malformed optional pageContext JSON
        }
      }
      const rawTurns = formData.get("recentTurns");
      if (typeof rawTurns === "string" && rawTurns.trim()) {
        try {
          const checkedTurns = z.array(recentTurnSchema).max(8).safeParse(JSON.parse(rawTurns));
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
      const guardrailCheck = validateAiInput(
        parsed.data.text,
        "WEB_COPILOT",
        MAX_VOICE_TRANSCRIPT_CHARS
      );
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
      step = parsed.data.step ?? 0;
      pageCtx = withConversationPatient(parsed.data.pageContext ?? null);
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

        let activeTier: ContextTier = "fast";
        let llmMs = 0;
        let toolExecMs = 0;

        try {
          send({
            type: "status",
            stage: "understanding",
            label: "Understanding…",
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
                // Used when live dictation is not possible. The model that thinks first took up
                // to 30 seconds for the same words.
                modelOverride: env.AI_MODEL_FAST,
                systemPrompt:
                  "You are a verbatim clinical speech-to-text transcriber for an eye clinic CRM. " +
                  "Transcribe EXACTLY what the speaker said into plain English/Roman-Hindi text without summarizing, explaining, reasoning, or inventing anything. " +
                  "Preserve numbers, signs (+/-), durations, optometry terms (SPH, CYL, AXIS, BCVA, NPA, NPC, NRA, PRA, OD, OS, OU, RGP, Scleral, Soft Lens, Myopia, Orthoptics, BV, Thorington, axial length, prism, vault, haptic, base curve), medicines, dosages, fees, and patient names verbatim. " +
                  "If silent or unintelligible, return {\"transcript\": \"\"}.",
                userPrompt: "Transcribe this audio verbatim into JSON.",
                temperature: 0,
                maxOutputTokens: 2048,
                timeoutMs: 25000,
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

          const run = await runVoiceCommand(
            {
              organizationId: clinicId,
              userId: user.id,
              role,
              access: evaAccess,
              allowedPages: staffAccess.allowedPages,
              allowedBranchIds: branchScope.isRestricted ? branchScope.allowedBranchIds : undefined,
              traceId,
              text: transcript,
              pageContext: pageCtx,
              recentTurns,
              pendingIntent,
              step,
              maxInputChars: MAX_VOICE_TRANSCRIPT_CHARS,
            },
            send
          );
          activeTier = run.tier;
          llmMs += run.llmMs;
          toolExecMs = run.toolExecMs;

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
            summary: run.summary,
            errors: run.errors,
            ...(run.continueWith ? { continueWith: run.continueWith } : {}),
            meta: { tier: activeTier, llmMs, toolExecMs, totalMs },
          });
        } catch (err) {
          const msg = describeEvaError(err);
          const errorCode = evaErrorCode(err);
          console.error("[EVA_COMMAND_FAILED]", { traceId, errorCode });
          void recordAiAudit({
            organizationId: clinicId,
            traceId,
            channel: "WEB_COPILOT",
            actorRole: role,
            actorId: user.id,
            actionType: `voice_command_${inputMode}_${activeTier}`,
            latencyMs: Date.now() - startedAt,
            status: "ERROR",
            errorCode,
          });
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
