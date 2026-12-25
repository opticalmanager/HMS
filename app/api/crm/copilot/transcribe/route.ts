import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError } from "@/lib/auth-guard";
import { defaultLlmClient } from "@/modules/ai/llm-client";
import {
  AiNotConfiguredError,
  AiPayloadTooLargeError,
  AiPromptBlockedError,
  AiRateLimitError,
  AiSchemaValidationError,
  AiTimeoutError,
} from "@/modules/ai/types";

export const maxDuration = 45;

const MAX_AUDIO_BYTES = 10 * 1024 * 1024; // 10 MB

const transcribeOutputSchema = z.object({
  transcript: z.string().default(""),
});

/**
 * POST /api/crm/copilot/transcribe
 * Fast verbatim speech-to-text endpoint for Eva AI's in-page Voice Dock.
 * Does NOT extract prescriptions, require doctorId, or write to the database.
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

    const buffer = Buffer.from(await audioFile.arrayBuffer());
    const audioBase64 = buffer.toString("base64");
    const mimeType = (audioFile.type || "audio/webm").split(";")[0].trim();

    const result = await defaultLlmClient.generateStructuredFromAudio(
      {
        organizationId: clinicId,
        channel: "WEB_COPILOT",
        actorRole: role,
        actorId: user.id,
        task: "copilot_chat",
        audioBase64,
        mimeType,
        temperature: 0,
        timeoutMs: 30000,
        systemPrompt:
          "You are a verbatim clinical speech-to-text transcriber for an eye clinic CRM. " +
          "Transcribe EXACTLY what the speaker said into plain English/Roman-Hindi text without summarizing, rewriting, or inventing anything. " +
          "Preserve commands (e.g., 'select patient', 'add Myopia Case Sheet', 'open Orthoptics', 'enter right eye minus 2.50'), numbers, measurements, signs (+/-), optical/optometry terms (SPH, CYL, AXIS, BCVA, NPA, NPC, NRA, PRA, OD, OS, OU, RGP, Scleral, Soft Lens, Myopia, Orthoptics, BV, Thorington, axial length, prism, vault, haptic, base curve), and patient names verbatim. " +
          "Return JSON: {\"transcript\": \"...\"}. If the audio is silent or unintelligible, return {\"transcript\": \"\"}.",
        userPrompt: "Transcribe this voice command verbatim.",
      },
      transcribeOutputSchema
    );

    const transcript = (result.data.transcript || "").trim();
    return NextResponse.json({
      success: true,
      transcript,
    });
  } catch (error) {
    if (
      error instanceof AiNotConfiguredError ||
      error instanceof AiPayloadTooLargeError ||
      error instanceof AiPromptBlockedError ||
      error instanceof AiRateLimitError ||
      error instanceof AiSchemaValidationError ||
      error instanceof AiTimeoutError
    ) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code },
        { status: error.status }
      );
    }
    return handleAuthError(error);
  }
}
