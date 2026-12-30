import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { zodToJsonSchema } from "zod-to-json-schema";
import type { z } from "zod";
import {
  type LLMProvider,
  type GenerateTextRequest,
  type GenerateTextResponse,
  type GenerateStructuredRequest,
  type GenerateStructuredResponse,
  type GenerateFromAudioRequest,
  type GenerateFromDocumentsRequest,
  type StreamTextRequest,
  type StreamStructuredRequest,
  AiNotConfiguredError,
  AiRateLimitError,
  AiPayloadTooLargeError,
  AiSchemaValidationError,
  AiTimeoutError,
} from "../types";
import { env } from "@/lib/env";

const MAX_AUDIO_BYTES = 10 * 1024 * 1024; // 10 Megabytes
const MAX_DOCUMENTS_BYTES = 15 * 1024 * 1024; // 15 Megabytes total across images/PDFs

export class GeminiProvider implements LLMProvider {
  readonly name = "gemini";
  private client: GoogleGenAI | null = null;
  private apiKey: string | null = null;

  constructor(apiKey?: string) {
    this.apiKey = apiKey || env.GEMINI_API_KEY || null;
    if (this.apiKey) {
      this.client = new GoogleGenAI({ apiKey: this.apiKey });
    }
  }

  private ensureClient(): GoogleGenAI {
    if (!this.client) {
      if (this.apiKey) {
        this.client = new GoogleGenAI({ apiKey: this.apiKey });
      } else if (env.GEMINI_API_KEY) {
        this.apiKey = env.GEMINI_API_KEY;
        this.client = new GoogleGenAI({ apiKey: this.apiKey });
      } else {
        throw new AiNotConfiguredError();
      }
    }
    return this.client;
  }

  private isTransientError(err: any): boolean {
    const msg = String(err?.message || err).toLowerCase();
    const status = err?.status || err?.code;
    return (
      status === 429 ||
      status === 500 ||
      status === 503 ||
      msg.includes("429") ||
      msg.includes("resource_exhausted") ||
      msg.includes("rate limit") ||
      msg.includes("quota") ||
      msg.includes("overloaded") ||
      msg.includes("503")
    );
  }

  private isRateLimitError(err: any): boolean {
    const msg = String(err?.message || err).toLowerCase();
    const status = err?.status || err?.code;
    return (
      status === 429 ||
      msg.includes("429") ||
      msg.includes("resource_exhausted") ||
      msg.includes("rate limit")
    );
  }

  private async executeWithRetry<T>(
    fn: () => Promise<T>,
    signal?: AbortSignal,
    maxRetries = 1,
    initialDelayMs = 500
  ): Promise<T> {
    let delay = initialDelayMs;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (signal?.aborted) {
        throw new AiTimeoutError();
      }
      try {
        return await fn();
      } catch (err: any) {
        if (signal?.aborted || err?.name === "AbortError") {
          throw new AiTimeoutError();
        }
        if (attempt === maxRetries || !this.isTransientError(err)) {
          if (this.isRateLimitError(err)) {
            throw new AiRateLimitError(String(err?.message || err));
          }
          throw err;
        }

        // Bounded exponential backoff with jitter
        const jitter = Math.random() * 200;
        await new Promise((res) => setTimeout(res, delay + jitter));
        delay *= 2;
      }
    }
    throw new Error("Retry loop exhausted");
  }

  private parseJsonSafely(rawText: string): unknown {
    const trimmed = (rawText || "").trim();
    const cleaned = trimmed
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();
    return JSON.parse(cleaned || "{}");
  }

  private normalizeNullCollections(parsed: unknown): unknown {
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return parsed;
    }
    const obj = { ...(parsed as Record<string, unknown>) };
    for (const key of [
      "symptoms",
      "medicines",
      "therapies",
      "billableItems",
      "missingInfoWarnings",
      "commands",
      "missingFields",
      "quickReplies",
      "questions",
      "options",
    ]) {
      if (key in obj && obj[key] === null) {
        obj[key] = [];
      }
    }
    if (obj.clarification && typeof obj.clarification === "object" && !Array.isArray(obj.clarification)) {
      const clar = { ...(obj.clarification as Record<string, unknown>) };
      for (const k of ["missingFields", "quickReplies", "questions"]) {
        if (k in clar && clar[k] === null) clar[k] = [];
      }
      if (Array.isArray(clar.questions)) {
        clar.questions = clar.questions.map((q) => {
          if (!q || typeof q !== "object" || Array.isArray(q)) return q;
          const qObj = { ...(q as Record<string, unknown>) };
          if (qObj.options === null || qObj.options === undefined) qObj.options = [];
          return qObj;
        });
      }
      obj.clarification = clar;
    }
    if (obj.transcript === null || obj.transcript === undefined) {
      obj.transcript = "";
    }
    return obj;
  }

  /**
   * Extracts model text while strictly stripping any `part.thought === true`
   * reasoning parts so internal model thinking can never leak into transcripts or JSON.
   */
  private extractResponseText(result: unknown): string {
    const rec = result as {
      text?: string;
      candidates?: Array<{
        content?: {
          parts?: Array<{ text?: string; thought?: boolean }>;
        };
      }>;
    };
    const parts = rec?.candidates?.[0]?.content?.parts;
    if (Array.isArray(parts) && parts.length > 0) {
      return parts
        .filter((p) => p && p.thought !== true && typeof p.text === "string")
        .map((p) => p.text!)
        .join("");
    }
    return rec?.text || "";
  }

  async generateText(req: GenerateTextRequest): Promise<GenerateTextResponse> {
    const ai = this.ensureClient();
    const model = req.model || env.AI_MODEL_FAST;
    const timeoutMs = req.timeoutMs || env.AI_REQUEST_TIMEOUT_MS;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    const signals: AbortSignal[] = [controller.signal];
    if (req.signal) signals.push(req.signal);
    const combinedSignal = (AbortSignal as any).any ? (AbortSignal as any).any(signals) : controller.signal;
    if (req.signal && !(AbortSignal as any).any) {
      req.signal.addEventListener("abort", () => controller.abort(), { once: true });
    }

    const startTime = Date.now();
    try {
      const result = await this.executeWithRetry(async () => {
        return ai.models.generateContent({
          model,
          contents: req.userPrompt,
          config: {
            systemInstruction: req.systemPrompt,
            temperature: req.temperature ?? 0.2,
            abortSignal: combinedSignal,
          },
        });
      }, combinedSignal);

      const latencyMs = Date.now() - startTime;
      const text = this.extractResponseText(result);
      const usage = {
        tokensIn: (result as any).usageMetadata?.promptTokenCount ?? 0,
        tokensOut: (result as any).usageMetadata?.candidatesTokenCount ?? 0,
      };

      return {
        text,
        usage,
        model,
        latencyMs,
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  async generateStructured<T>(
    req: GenerateStructuredRequest,
    zodSchema: z.ZodType<T>
  ): Promise<GenerateStructuredResponse<T>> {
    const ai = this.ensureClient();
    const model = req.model || env.AI_MODEL_REASONING;
    const timeoutMs = req.timeoutMs || env.AI_REQUEST_TIMEOUT_MS;

    const rawJsonSchema =
      req.responseSchema ??
      (zodToJsonSchema(zodSchema, {
        target: "openApi3",
        $refStrategy: "none",
      }) as any);
    delete rawJsonSchema["$schema"];

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    const signals: AbortSignal[] = [controller.signal];
    if (req.signal) signals.push(req.signal);
    const combinedSignal = (AbortSignal as any).any ? (AbortSignal as any).any(signals) : controller.signal;
    if (req.signal && !(AbortSignal as any).any) {
      req.signal.addEventListener("abort", () => controller.abort(), { once: true });
    }

    const startTime = Date.now();
    try {
      const result = await this.executeWithRetry(async () => {
        return ai.models.generateContent({
          model,
          contents: req.userPrompt,
          config: {
            systemInstruction: req.systemPrompt,
            responseMimeType: "application/json",
            responseSchema: rawJsonSchema,
            temperature: req.temperature ?? 0.1,
            maxOutputTokens: req.maxOutputTokens ?? 8192,
            abortSignal: combinedSignal,
          },
        });
      }, combinedSignal, 1);

      const latencyMs = Date.now() - startTime;
      const rawText = this.extractResponseText(result) || "{}";

      let parsed: unknown;
      try {
        parsed = this.normalizeNullCollections(this.parseJsonSafely(rawText));
      } catch (e: any) {
        throw new AiSchemaValidationError(`Invalid JSON returned by Gemini: ${e?.message}`);
      }

      const validation = zodSchema.safeParse(parsed);
      if (!validation.success) {
        throw new AiSchemaValidationError(
          `Gemini output failed Zod schema validation: ${validation.error.message}`,
          validation.error.issues
        );
      }

      const usage = {
        tokensIn: (result as any).usageMetadata?.promptTokenCount ?? 0,
        tokensOut: (result as any).usageMetadata?.candidatesTokenCount ?? 0,
      };

      return {
        data: validation.data,
        usage,
        model,
        latencyMs,
        rawText,
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  async generateStructuredFromAudio<T>(
    req: GenerateFromAudioRequest,
    zodSchema: z.ZodType<T>
  ): Promise<GenerateStructuredResponse<T>> {
    // 1. Strict server-side payload size guard (reject audio > 10 MB before calling API)
    const approximateBytes = Math.ceil((req.audioBase64.length * 3) / 4);
    if (approximateBytes > MAX_AUDIO_BYTES) {
      throw new AiPayloadTooLargeError();
    }

    const ai = this.ensureClient();
    const model = req.model || env.AI_MODEL_REASONING;
    const isLargeAudio = approximateBytes > 250 * 1024;
    const timeoutMs = req.timeoutMs || (isLargeAudio ? 55000 : env.AI_REQUEST_TIMEOUT_MS);

    const rawJsonSchema = zodToJsonSchema(zodSchema, {
      target: "openApi3",
      $refStrategy: "none",
    }) as any;
    delete rawJsonSchema["$schema"];

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    const signals: AbortSignal[] = [controller.signal];
    if (req.signal) signals.push(req.signal);
    const combinedSignal = (AbortSignal as any).any ? (AbortSignal as any).any(signals) : controller.signal;
    if (req.signal && !(AbortSignal as any).any) {
      req.signal.addEventListener("abort", () => controller.abort(), { once: true });
    }

    const startTime = Date.now();
    try {
      const result = await this.executeWithRetry(async () => {
        return ai.models.generateContent({
          model,
          contents: [
            {
              role: "user",
              parts: [
                {
                  inlineData: {
                    data: req.audioBase64,
                    mimeType: req.mimeType,
                  },
                },
                {
                  text: req.userPrompt || "Extract clinical consultation visit data into structured JSON",
                },
              ],
            },
          ],
          config: {
            systemInstruction: req.systemPrompt,
            responseMimeType: "application/json",
            responseSchema: rawJsonSchema,
            temperature: req.temperature ?? 0.1,
            maxOutputTokens: req.maxOutputTokens ?? 8192,
            abortSignal: combinedSignal,
          },
        });
      }, combinedSignal, 1);

      const latencyMs = Date.now() - startTime;
      const rawText = this.extractResponseText(result) || "{}";

      let parsed: unknown;
      try {
        parsed = this.normalizeNullCollections(this.parseJsonSafely(rawText));
      } catch (e: any) {
        throw new AiSchemaValidationError(`Invalid JSON returned by Gemini: ${e?.message}`);
      }

      const validation = zodSchema.safeParse(parsed);
      if (!validation.success) {
        throw new AiSchemaValidationError(
          `Gemini audio extraction failed Zod schema validation: ${validation.error.message}`,
          validation.error.issues
        );
      }

      const usage = {
        tokensIn: (result as any).usageMetadata?.promptTokenCount ?? 0,
        tokensOut: (result as any).usageMetadata?.candidatesTokenCount ?? 0,
      };

      return {
        data: validation.data,
        usage,
        model,
        latencyMs,
        rawText,
      };
    } catch (err: any) {
      console.warn("[GEMINI_AUDIO_EXTRACT_ERROR]", {
        model,
        mimeType: req.mimeType,
        audioBytes: approximateBytes,
        latencyMs: Date.now() - startTime,
        status: err?.status ?? err?.code ?? null,
        name: err?.name ?? null,
      });
      throw err;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  async generateStructuredFromDocuments<T>(
    req: GenerateFromDocumentsRequest,
    zodSchema: z.ZodType<T>
  ): Promise<GenerateStructuredResponse<T>> {
    const totalBytes = req.documents.reduce(
      (sum, doc) => sum + Math.ceil((doc.dataBase64.length * 3) / 4),
      0
    );
    if (req.documents.length === 0 || totalBytes > MAX_DOCUMENTS_BYTES) {
      throw new AiPayloadTooLargeError(
        req.documents.length === 0
          ? "At least one scanned document or image is required."
          : "Uploaded pages exceed the 15 MB total scan limit."
      );
    }

    const ai = this.ensureClient();
    const model = req.model || env.AI_MODEL_REASONING;
    const timeoutMs = req.timeoutMs || 60000;

    const rawJsonSchema = zodToJsonSchema(zodSchema, {
      target: "openApi3",
      $refStrategy: "none",
    }) as any;
    delete rawJsonSchema["$schema"];

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    const signals: AbortSignal[] = [controller.signal];
    if (req.signal) signals.push(req.signal);
    const combinedSignal = (AbortSignal as any).any ? (AbortSignal as any).any(signals) : controller.signal;
    if (req.signal && !(AbortSignal as any).any) {
      req.signal.addEventListener("abort", () => controller.abort(), { once: true });
    }

    const parts: Array<
      | { inlineData: { data: string; mimeType: string } }
      | { text: string }
    > = [];
    req.documents.forEach((doc, idx) => {
      parts.push({
        text: doc.label ? `Page ${idx + 1} (${doc.label}):` : `Page ${idx + 1}:`,
      });
      parts.push({
        inlineData: {
          data: doc.dataBase64,
          mimeType: doc.mimeType,
        },
      });
    });
    parts.push({
      text: req.userPrompt || "Extract clinical records from the scanned pages into structured JSON.",
    });

    const startTime = Date.now();
    try {
      const result = await this.executeWithRetry(async () => {
        return ai.models.generateContent({
          model,
          contents: [
            {
              role: "user",
              parts,
            },
          ],
          config: {
            systemInstruction: req.systemPrompt,
            responseMimeType: "application/json",
            responseSchema: rawJsonSchema,
            temperature: req.temperature ?? 0.1,
            maxOutputTokens: req.maxOutputTokens ?? 8192,
            abortSignal: combinedSignal,
          },
        });
      }, combinedSignal, 1);

      const latencyMs = Date.now() - startTime;
      const rawText = this.extractResponseText(result) || "{}";

      let parsed: unknown;
      try {
        parsed = this.normalizeNullCollections(this.parseJsonSafely(rawText));
      } catch (e: any) {
        throw new AiSchemaValidationError(`Invalid JSON returned by Gemini: ${e?.message}`);
      }

      const validation = zodSchema.safeParse(parsed);
      if (!validation.success) {
        throw new AiSchemaValidationError(
          `Gemini document extraction failed Zod schema validation: ${validation.error.message}`,
          validation.error.issues
        );
      }

      const usage = {
        tokensIn: (result as any).usageMetadata?.promptTokenCount ?? 0,
        tokensOut: (result as any).usageMetadata?.candidatesTokenCount ?? 0,
      };

      return {
        data: validation.data,
        usage,
        model,
        latencyMs,
        rawText,
      };
    } catch (err: any) {
      console.warn("[GEMINI_DOCUMENT_SCAN_ERROR]", {
        model,
        pageCount: req.documents.length,
        totalBytes,
        latencyMs: Date.now() - startTime,
        status: err?.status ?? err?.code ?? null,
        name: err?.name ?? null,
      });
      throw err;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  async *streamStructured(req: StreamStructuredRequest): AsyncGenerator<string, void, unknown> {
    const stream = await this.ensureClient().models.generateContentStream({
      model: req.model,
      contents: req.userPrompt,
      config: {
        systemInstruction: req.systemPrompt,
        responseMimeType: "application/json",
        responseSchema: req.responseSchema,
        temperature: req.temperature ?? 0,
        maxOutputTokens: req.maxOutputTokens ?? 8192,
        // Long thinking is what made spoken commands wait. The lite models think little anyway.
        ...(/-lite/.test(req.model) ? {} : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }),
        abortSignal: req.signal,
      },
    });
    for await (const chunk of stream) {
      const text = this.extractResponseText(chunk);
      if (text) yield text;
    }
  }

  async *streamText(req: StreamTextRequest): AsyncGenerator<string, void, unknown> {
    const ai = this.ensureClient();
    const model = req.model || env.AI_MODEL_FAST;

    const streamResult = await ai.models.generateContentStream({
      model,
      contents: req.userPrompt,
      config: {
        systemInstruction: req.systemPrompt,
        temperature: req.temperature ?? 0.3,
        abortSignal: req.signal,
      },
    });

    for await (const chunk of streamResult) {
      if (chunk.text) {
        yield chunk.text;
      }
    }
  }
}
