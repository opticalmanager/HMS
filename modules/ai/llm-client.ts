import crypto from "node:crypto";
import type { z } from "zod";
import {
  type LLMProvider,
  type DocumentPartInput,
  type GenerateTextRequest,
  type GenerateTextResponse,
  type GenerateStructuredRequest,
  type GenerateStructuredResponse,
  type GenerateFromAudioRequest,
  AiPromptBlockedError,
  AiRateLimitError,
  AiSchemaValidationError,
  AiTimeoutError,
} from "./types";
import { GeminiProvider } from "./providers/gemini-provider";
import { ModelRouter, type AiTaskType } from "./model-router";
import { validateAiInput, applyPatientSafetyGuardrail, type AiChannel } from "./guardrails";
import { recordAiAudit } from "./telemetry";
import { env } from "@/lib/env";

export interface LlmCallOptions {
  organizationId: string;
  traceId?: string;
  channel?: AiChannel;
  actorRole?: string | null;
  actorId?: string | null;
  task: AiTaskType;
  systemPrompt?: string;
  userPrompt: string;
  temperature?: number;
  maxOutputTokens?: number;
  thinkingBudget?: number;
  /** See `GenerateStructuredRequest.responseSchema`. */
  responseSchema?: Record<string, unknown>;
  modelOverride?: string;
  timeoutMs?: number;
  /** Time for the first model, so that part of `timeoutMs` is left for the fallback. */
  primaryTimeoutMs?: number;
  signal?: AbortSignal;
  /**
   * Raises the inbound guardrail character cap for callers that legitimately
   * carry long verbatim payloads (e.g. multi-minute voice dictation transcripts).
   */
  maxInputChars?: number;
}

export interface LlmAudioCallOptions {
  organizationId: string;
  traceId?: string;
  channel?: AiChannel;
  actorRole?: string | null;
  actorId?: string | null;
  task: AiTaskType;
  audioBase64: string;
  mimeType: string;
  systemPrompt?: string;
  userPrompt?: string;
  temperature?: number;
  maxOutputTokens?: number;
  thinkingBudget?: number;
  modelOverride?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface LlmDocumentsCallOptions {
  organizationId: string;
  traceId?: string;
  channel?: AiChannel;
  actorRole?: string | null;
  actorId?: string | null;
  task: AiTaskType;
  documents: DocumentPartInput[];
  systemPrompt?: string;
  userPrompt?: string;
  temperature?: number;
  maxOutputTokens?: number;
  modelOverride?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

function isEligibleForFallback(err: any): boolean {
  if (!err) return false;
  if (
    err instanceof AiRateLimitError ||
    err instanceof AiTimeoutError ||
    err instanceof AiSchemaValidationError
  ) {
    return true;
  }
  const status = err?.status || err?.statusCode || err?.code;
  if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504) return true;
  if (
    err?.code === "AI_RATE_LIMIT_EXCEEDED" ||
    err?.code === "AI_REQUEST_TIMEOUT" ||
    err?.code === "AI_SCHEMA_VALIDATION_FAILED"
  ) {
    return true;
  }
  const msg = String(err?.message || err).toLowerCase();
  return (
    msg.includes("rate limit") ||
    msg.includes("resource_exhausted") ||
    msg.includes("quota") ||
    msg.includes("timed out") ||
    msg.includes("timeout") ||
    msg.includes("high demand") ||
    msg.includes("overloaded") ||
    msg.includes("unavailable") ||
    msg.includes("503")
  );
}

export class LlmClient {
  private provider: LLMProvider;

  constructor(provider?: LLMProvider) {
    this.provider = provider || new GeminiProvider();
  }

  /**
   * Sets or overrides the active provider (e.g. for mock injection in test suites).
   */
  setProvider(provider: LLMProvider): void {
    this.provider = provider;
  }

  /**
   * Generates text with input/output guardrails, task model routing, automatic fallback,
   * and non-blocking audit logging.
   */
  async generateText(options: LlmCallOptions): Promise<GenerateTextResponse> {
    const traceId = options.traceId || crypto.randomUUID();
    const channel = options.channel || "WEB_COPILOT";

    // 1. Inbound Guardrail
    const inputCheck = validateAiInput(options.userPrompt, channel, options.maxInputChars);
    if (!inputCheck.allowed) {
      await recordAiAudit({
        organizationId: options.organizationId,
        traceId,
        channel: channel as any,
        actorRole: options.actorRole,
        actorId: options.actorId,
        actionType: options.task,
        status: "BLOCKED",
        errorCode: inputCheck.reason,
      });
      throw new AiPromptBlockedError(inputCheck.reason);
    }

    // 2. Model Routing
    const resolution = ModelRouter.resolveModelForTask(options.task);
    const startMs = Date.now();
    const totalTimeout = options.timeoutMs || Math.max(env.AI_REQUEST_TIMEOUT_MS, 45000);
    const primaryTimeout = options.timeoutMs
      ? Math.min(options.timeoutMs, 35000)
      : Math.min(totalTimeout, 32000);
    let fallbackUsed = false;

    try {
      let res: GenerateTextResponse;
      try {
        res = await this.provider.generateText({
          model: resolution.primaryModel,
          systemPrompt: options.systemPrompt,
          userPrompt: options.userPrompt,
          temperature: options.temperature,
          timeoutMs: primaryTimeout,
          signal: options.signal,
        });
      } catch (err: any) {
        // Fallback retry if primary fails with transient error, timeout, or model overload
        if (isEligibleForFallback(err)) {
          fallbackUsed = true;
          const remainingTimeout = Math.max(15000, totalTimeout - (Date.now() - startMs));
          res = await this.provider.generateText({
            model: resolution.fallbackModel,
            systemPrompt: options.systemPrompt,
            userPrompt: options.userPrompt,
            temperature: options.temperature,
            timeoutMs: remainingTimeout,
            signal: options.signal,
          });
        } else {
          throw err;
        }
      }

      // 3. Outbound Patient Safety Guardrail
      const guarded = applyPatientSafetyGuardrail(res.text, options.userPrompt, channel);
      const finalText = guarded.text;

      // 4. Async Telemetry
      await recordAiAudit({
        organizationId: options.organizationId,
        traceId,
        channel: channel as any,
        actorRole: options.actorRole,
        actorId: options.actorId,
        actionType: options.task,
        model: res.model,
        latencyMs: Date.now() - startMs,
        tokensIn: res.usage.tokensIn,
        tokensOut: res.usage.tokensOut,
        fallbackUsed,
        status: "SUCCESS",
      });

      return {
        ...res,
        fallbackUsed,
        text: finalText,
      };
    } catch (error: any) {
      await recordAiAudit({
        organizationId: options.organizationId,
        traceId,
        channel: channel as any,
        actorRole: options.actorRole,
        actorId: options.actorId,
        actionType: options.task,
        model: resolution.primaryModel,
        latencyMs: Date.now() - startMs,
        fallbackUsed,
        status: "ERROR",
        errorCode: error?.code || error?.message,
      });
      throw error;
    }
  }

  /**
   * Generates structured data validated by Zod schema with model routing,
   * guardrails, and telemetry.
   */
  async generateStructured<T>(
    options: LlmCallOptions,
    schema: z.ZodType<T>
  ): Promise<GenerateStructuredResponse<T>> {
    const traceId = options.traceId || crypto.randomUUID();
    const channel = options.channel || "WEB_COPILOT";

    // 1. Inbound Guardrail
    const inputCheck = validateAiInput(options.userPrompt, channel, options.maxInputChars);
    if (!inputCheck.allowed) {
      await recordAiAudit({
        organizationId: options.organizationId,
        traceId,
        channel: channel as any,
        actorRole: options.actorRole,
        actorId: options.actorId,
        actionType: options.task,
        status: "BLOCKED",
        errorCode: inputCheck.reason,
      });
      throw new AiPromptBlockedError(inputCheck.reason);
    }

    // 2. Model Routing
    const resolution = ModelRouter.resolveModelForTask(options.task);
    const primaryModel = options.modelOverride || resolution.primaryModel;
    const startMs = Date.now();
    const totalTimeout = options.timeoutMs || Math.max(env.AI_REQUEST_TIMEOUT_MS, 45000);
    const primaryTimeout =
      options.primaryTimeoutMs ??
      (options.timeoutMs ? Math.min(options.timeoutMs, 55000) : Math.min(totalTimeout, 32000));
    let fallbackUsed = false;

    try {
      let res: GenerateStructuredResponse<T>;
      try {
        res = await this.provider.generateStructured(
          {
            model: primaryModel,
            systemPrompt: options.systemPrompt,
            userPrompt: options.userPrompt,
            temperature: options.temperature,
            maxOutputTokens: options.maxOutputTokens,
            thinkingBudget: options.thinkingBudget,
            responseSchema: options.responseSchema,
            timeoutMs: primaryTimeout,
            signal: options.signal,
          },
          schema
        );
      } catch (err: any) {
        if (isEligibleForFallback(err)) {
          fallbackUsed = true;
          const remainingTimeout = Math.max(5000, totalTimeout - (Date.now() - startMs));
          res = await this.provider.generateStructured(
            {
              model: resolution.fallbackModel,
              systemPrompt: options.systemPrompt,
              userPrompt: options.userPrompt,
              temperature: options.temperature,
              maxOutputTokens: options.maxOutputTokens,
              thinkingBudget: options.thinkingBudget,
              responseSchema: options.responseSchema,
              timeoutMs: remainingTimeout,
              signal: options.signal,
            },
            schema
          );
        } else {
          throw err;
        }
      }

      // 3. Async Telemetry
      await recordAiAudit({
        organizationId: options.organizationId,
        traceId,
        channel: channel as any,
        actorRole: options.actorRole,
        actorId: options.actorId,
        actionType: options.task,
        model: res.model,
        latencyMs: Date.now() - startMs,
        tokensIn: res.usage.tokensIn,
        tokensOut: res.usage.tokensOut,
        fallbackUsed,
        status: "SUCCESS",
      });

      return {
        ...res,
        fallbackUsed,
      };
    } catch (error: any) {
      await recordAiAudit({
        organizationId: options.organizationId,
        traceId,
        channel: channel as any,
        actorRole: options.actorRole,
        actorId: options.actorId,
        actionType: options.task,
        model: resolution.primaryModel,
        latencyMs: Date.now() - startMs,
        fallbackUsed,
        status: "ERROR",
        errorCode: error?.code || error?.message,
      });
      throw error;
    }
  }

  /**
   * Generates structured data directly from multimodal audio payload (native STT + JSON).
   */
  async generateStructuredFromAudio<T>(
    options: LlmAudioCallOptions,
    schema: z.ZodType<T>
  ): Promise<GenerateStructuredResponse<T>> {
    const traceId = options.traceId || crypto.randomUUID();
    const channel = options.channel || "WEB_COPILOT";
    const resolution = ModelRouter.resolveModelForTask(options.task);
    const primaryModel = options.modelOverride || resolution.primaryModel;
    const startMs = Date.now();
    const approxBytes = Math.ceil((options.audioBase64.length * 3) / 4);
    const isLargeAudio = approxBytes > 250 * 1024;
    // An explicit caller budget is a hard ceiling so a streaming route can never
    // overrun its own `maxDuration`; otherwise allow extra headroom for large audio.
    const totalTimeout = options.timeoutMs
      ? options.timeoutMs
      : isLargeAudio
      ? 90000
      : Math.max(env.AI_REQUEST_TIMEOUT_MS, 45000);
    const primaryTimeout = isLargeAudio
      ? Math.min(55000, totalTimeout)
      : options.timeoutMs
      ? Math.min(options.timeoutMs, 35000)
      : Math.min(totalTimeout, 32000);
    let fallbackUsed = false;

    try {
      let res: GenerateStructuredResponse<T>;
      try {
        res = await this.provider.generateStructuredFromAudio(
          {
            model: primaryModel,
            audioBase64: options.audioBase64,
            mimeType: options.mimeType,
            systemPrompt: options.systemPrompt,
            userPrompt: options.userPrompt,
            temperature: options.temperature,
            maxOutputTokens: options.maxOutputTokens,
            thinkingBudget: options.thinkingBudget,
            timeoutMs: primaryTimeout,
            signal: options.signal,
          },
          schema
        );
      } catch (err: any) {
        if (isEligibleForFallback(err)) {
          fallbackUsed = true;
          const remainingTimeout = Math.max(5000, totalTimeout - (Date.now() - startMs));
          res = await this.provider.generateStructuredFromAudio(
            {
              model: resolution.fallbackModel,
              audioBase64: options.audioBase64,
              mimeType: options.mimeType,
              systemPrompt: options.systemPrompt,
              userPrompt: options.userPrompt,
              temperature: options.temperature,
              maxOutputTokens: options.maxOutputTokens,
              thinkingBudget: options.thinkingBudget,
              timeoutMs: remainingTimeout,
              signal: options.signal,
            },
            schema
          );
        } else {
          throw err;
        }
      }

      // Non-blocking telemetry
      await recordAiAudit({
        organizationId: options.organizationId,
        traceId,
        channel: channel as any,
        actorRole: options.actorRole,
        actorId: options.actorId,
        actionType: options.task,
        model: res.model,
        latencyMs: Date.now() - startMs,
        tokensIn: res.usage.tokensIn,
        tokensOut: res.usage.tokensOut,
        fallbackUsed,
        status: "SUCCESS",
      });

      return {
        ...res,
        fallbackUsed,
      };
    } catch (error: any) {
      await recordAiAudit({
        organizationId: options.organizationId,
        traceId,
        channel: channel as any,
        actorRole: options.actorRole,
        actorId: options.actorId,
        actionType: options.task,
        model: primaryModel,
        latencyMs: Date.now() - startMs,
        fallbackUsed,
        status: "ERROR",
        errorCode: error?.code || error?.message,
      });
      throw error;
    }
  }

  async generateStructuredFromDocuments<T>(
    options: LlmDocumentsCallOptions,
    schema: z.ZodType<T>
  ): Promise<GenerateStructuredResponse<T>> {
    if (!this.provider.generateStructuredFromDocuments) {
      throw new Error("Active AI provider does not support document scanning.");
    }
    const traceId = options.traceId || crypto.randomUUID();
    const channel = options.channel || "WEB_COPILOT";
    const resolution = ModelRouter.resolveModelForTask(options.task);
    const primaryModel = options.modelOverride || resolution.primaryModel;
    const startMs = Date.now();
    const totalTimeout = options.timeoutMs ?? 60000;
    let fallbackUsed = false;

    try {
      let res: GenerateStructuredResponse<T>;
      try {
        res = await this.provider.generateStructuredFromDocuments(
          {
            model: primaryModel,
            documents: options.documents,
            systemPrompt: options.systemPrompt,
            userPrompt: options.userPrompt,
            temperature: options.temperature,
            maxOutputTokens: options.maxOutputTokens,
            timeoutMs: Math.min(45000, totalTimeout),
            signal: options.signal,
          },
          schema
        );
      } catch (err: any) {
        if (isEligibleForFallback(err)) {
          fallbackUsed = true;
          const remainingTimeout = Math.max(5000, totalTimeout - (Date.now() - startMs));
          res = await this.provider.generateStructuredFromDocuments(
            {
              model: resolution.fallbackModel,
              documents: options.documents,
              systemPrompt: options.systemPrompt,
              userPrompt: options.userPrompt,
              temperature: options.temperature,
              maxOutputTokens: options.maxOutputTokens,
              timeoutMs: remainingTimeout,
              signal: options.signal,
            },
            schema
          );
        } else {
          throw err;
        }
      }

      await recordAiAudit({
        organizationId: options.organizationId,
        traceId,
        channel: channel as any,
        actorRole: options.actorRole,
        actorId: options.actorId,
        actionType: options.task,
        model: res.model,
        latencyMs: Date.now() - startMs,
        tokensIn: res.usage.tokensIn,
        tokensOut: res.usage.tokensOut,
        fallbackUsed,
        status: "SUCCESS",
      });

      return {
        ...res,
        fallbackUsed,
      };
    } catch (error: any) {
      await recordAiAudit({
        organizationId: options.organizationId,
        traceId,
        channel: channel as any,
        actorRole: options.actorRole,
        actorId: options.actorId,
        actionType: options.task,
        model: primaryModel,
        latencyMs: Date.now() - startMs,
        fallbackUsed,
        status: "ERROR",
        errorCode: error?.code || error?.message,
      });
      throw error;
    }
  }

  /**
   * Streams text with inbound guardrails, task model routing, automatic fallback,
   * and non-blocking audit logging.
   */
  async *streamText(options: LlmCallOptions): AsyncGenerator<string, void, unknown> {
    const traceId = options.traceId || crypto.randomUUID();
    const channel = options.channel || "WEB_COPILOT";

    // 1. Inbound Guardrail
    const inputCheck = validateAiInput(options.userPrompt, channel, options.maxInputChars);
    if (!inputCheck.allowed) {
      await recordAiAudit({
        organizationId: options.organizationId,
        traceId,
        channel: channel as any,
        actorRole: options.actorRole,
        actorId: options.actorId,
        actionType: options.task,
        status: "BLOCKED",
        errorCode: inputCheck.reason,
      });
      throw new AiPromptBlockedError(inputCheck.reason);
    }

    // 2. Model Routing
    const resolution = ModelRouter.resolveModelForTask(options.task);
    const startMs = Date.now();
    let fallbackUsed = false;
    let fullOutput = "";

    try {
      try {
        const stream = this.provider.streamText({
          model: resolution.primaryModel,
          systemPrompt: options.systemPrompt,
          userPrompt: options.userPrompt,
          temperature: options.temperature,
          timeoutMs: options.timeoutMs,
          signal: options.signal,
        });
        for await (const chunk of stream) {
          fullOutput += chunk;
          yield chunk;
        }
      } catch (err: any) {
        if (
          (err instanceof AiRateLimitError ||
            err?.status === 429 ||
            err?.status === 500 ||
            err?.status === 503 ||
            err?.code === "AI_RATE_LIMIT_EXCEEDED") &&
          fullOutput.length === 0
        ) {
          fallbackUsed = true;
          const stream = this.provider.streamText({
            model: resolution.fallbackModel,
            systemPrompt: options.systemPrompt,
            userPrompt: options.userPrompt,
            temperature: options.temperature,
            timeoutMs: options.timeoutMs,
            signal: options.signal,
          });
          for await (const chunk of stream) {
            fullOutput += chunk;
            yield chunk;
          }
        } else {
          throw err;
        }
      }

      await recordAiAudit({
        organizationId: options.organizationId,
        traceId,
        channel: channel as any,
        actorRole: options.actorRole,
        actorId: options.actorId,
        actionType: options.task,
        model: fallbackUsed ? resolution.fallbackModel : resolution.primaryModel,
        latencyMs: Date.now() - startMs,
        tokensIn: 0,
        tokensOut: Math.ceil(fullOutput.length / 4),
        fallbackUsed,
        status: "SUCCESS",
      });
    } catch (error: any) {
      await recordAiAudit({
        organizationId: options.organizationId,
        traceId,
        channel: channel as any,
        actorRole: options.actorRole,
        actorId: options.actorId,
        actionType: options.task,
        model: resolution.primaryModel,
        latencyMs: Date.now() - startMs,
        fallbackUsed,
        status: "ERROR",
        errorCode: error?.code || error?.message,
      });
      throw error;
    }
  }
}

export const defaultLlmClient = new LlmClient();
