-- 0014_patient_agent_beta.sql
-- Adds patient-facing WhatsApp AI beta access mode and allowlisted phone numbers per clinic.

ALTER TABLE clinic_profiles
  ADD COLUMN IF NOT EXISTS patient_agent_mode TEXT NOT NULL DEFAULT 'BETA_ALLOWLIST';

ALTER TABLE clinic_profiles
  ADD COLUMN IF NOT EXISTS patient_beta_phones JSONB NOT NULL DEFAULT '[]'::jsonb;
