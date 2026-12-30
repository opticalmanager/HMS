import "server-only";
import { GoogleGenAI, Modality } from "@google/genai";
import { env } from "@/lib/env";
import { AiNotConfiguredError } from "@/modules/ai/types";

/** Eye-clinic words that a general speech model often writes wrongly. */
const CLINIC_WORDS = [
  "myopia", "hyperopia", "astigmatism", "presbyopia", "keratoconus", "amblyopia", "strabismus",
  "esophoria", "exophoria", "diplopia", "asthenopia", "SPH", "CYL", "AXIS", "BCVA", "PGP", "IPD",
  "IOP", "NPA", "NPC", "NRA", "PRA", "OD", "OS", "OU", "RGP", "scleral lens", "ortho-k", "vault",
  "haptic", "base curve", "axial length", "retinoscopy", "Thorington", "vergence", "cpm",
  "atropine", "moxifloxacin", "carboxymethylcellulose", "Eva",
];
/** The model works best with about this many hints. */
const MAX_HINTS = 100;
const MAX_SPEECH_MS = 10 * 60_000;

export interface LiveSpeechPass {
  token: string;
  model: string;
}

/**
 * A pass for one dictation, good for one connection that opens within a minute. The browser
 * sends the voice straight to the speech model with it, so words come back while the person
 * speaks. The settings are fixed here and the API key never leaves the server.
 */
export async function createLiveSpeechPass(names: string[]): Promise<LiveSpeechPass> {
  if (!env.GEMINI_API_KEY) throw new AiNotConfiguredError();
  const client = new GoogleGenAI({
    apiKey: env.GEMINI_API_KEY,
    httpOptions: { apiVersion: "v1alpha" },
  });
  const now = Date.now();
  const customVocabulary = Array.from(new Set([...names, ...CLINIC_WORDS])).slice(0, MAX_HINTS);
  const pass = await client.authTokens.create({
    config: {
      uses: 1,
      newSessionExpireTime: new Date(now + 60_000).toISOString(),
      expireTime: new Date(now + MAX_SPEECH_MS).toISOString(),
      liveConnectConstraints: {
        model: env.AI_MODEL_LIVE_SPEECH,
        config: {
          responseModalities: [Modality.TEXT],
          inputAudioTranscription: { customVocabulary },
          // The person starts and stops the dictation. Automatic detection lost the first words.
          realtimeInputConfig: { automaticActivityDetection: { disabled: true } },
        },
      },
      abortSignal: AbortSignal.timeout(6000),
    },
  });
  if (!pass.name) throw new Error("The speech service did not answer.");
  return { token: pass.name, model: env.AI_MODEL_LIVE_SPEECH };
}
