import "server-only";
import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.string().min(1).default("postgres://postgres:postgres@localhost:5432/hms"),
  DIRECT_DATABASE_URL: z.string().optional(),
  BETTER_AUTH_SECRET: z.string().min(32).default("better-auth-secret-apex-hms-clinic-crm-key-32ch"),
  BETTER_AUTH_URL: z.string().url().optional(),
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  AI_PROVIDER: z.string().default("gemini"),
  GEMINI_API_KEY: z.string().optional(),
  AI_MODEL_FAST: z.string().default("gemini-3.5-flash-lite"),
  AI_MODEL_REASONING: z.string().default("gemini-3.5-flash"),
  /** Answers when the fast model is busy or slow to start. */
  AI_MODEL_BACKUP: z.string().default("gemini-3.1-flash-lite"),
  /** Writes down speech while the person is still speaking. */
  AI_MODEL_LIVE_SPEECH: z.string().default("gemini-transcribe-live-1"),
  AI_REQUEST_TIMEOUT_MS: z.coerce.number().default(45000),
  INTERNAL_CRON_SECRET: z.string().optional(),
});

export const env = envSchema.parse({
  DATABASE_URL: process.env.DATABASE_URL,
  DIRECT_DATABASE_URL: process.env.DIRECT_DATABASE_URL,
  BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
  BETTER_AUTH_URL: process.env.BETTER_AUTH_URL,
  NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
  NODE_ENV: process.env.NODE_ENV,
  AI_PROVIDER: process.env.AI_PROVIDER,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  AI_MODEL_FAST: process.env.AI_MODEL_FAST,
  AI_MODEL_REASONING: process.env.AI_MODEL_REASONING,
  AI_MODEL_BACKUP: process.env.AI_MODEL_BACKUP,
  AI_MODEL_LIVE_SPEECH: process.env.AI_MODEL_LIVE_SPEECH,
  AI_REQUEST_TIMEOUT_MS: process.env.AI_REQUEST_TIMEOUT_MS,
  INTERNAL_CRON_SECRET: process.env.INTERNAL_CRON_SECRET,
});
