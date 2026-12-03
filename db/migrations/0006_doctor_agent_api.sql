-- 0006_doctor_agent_api.sql
-- Doctor-facing WhatsApp Agent API: Per-doctor bearer credentials, WhatsApp phone mapping, rate-limited audit log, and patient intake source

ALTER TABLE "doctors" ADD COLUMN IF NOT EXISTS "agent_token" text;
ALTER TABLE "doctors" ADD COLUMN IF NOT EXISTS "agent_token_created_at" timestamp with time zone;
ALTER TABLE "doctors" ADD COLUMN IF NOT EXISTS "agent_enabled" boolean DEFAULT false NOT NULL;
ALTER TABLE "doctors" ADD COLUMN IF NOT EXISTS "whatsapp_phone" text;

CREATE UNIQUE INDEX IF NOT EXISTS "doctors_agent_token_uidx"
  ON "doctors"("agent_token")
  WHERE "agent_token" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "doctors_org_whatsapp_phone_idx"
  ON "doctors"("organization_id", "whatsapp_phone");

ALTER TABLE "patients" ADD COLUMN IF NOT EXISTS "source" text DEFAULT 'web' NOT NULL;

CREATE TABLE IF NOT EXISTS "agent_audit_log" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "doctor_id" uuid NOT NULL REFERENCES "doctors"("id") ON DELETE CASCADE,
  "action" text NOT NULL,
  "payload_json" jsonb,
  "ip_address" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "agent_audit_log_doctor_created_idx"
  ON "agent_audit_log"("doctor_id", "created_at");

CREATE INDEX IF NOT EXISTS "agent_audit_log_org_created_idx"
  ON "agent_audit_log"("organization_id", "created_at");
