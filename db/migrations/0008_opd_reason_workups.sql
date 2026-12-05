-- Phase 4: OPD Reason-Driven Specialty Clinical Workups
-- Adds workup_reason, structured workup_data_json, draft/finalized status, and doctor_record_id

ALTER TABLE opd_consultations
  ALTER COLUMN branch_id DROP NOT NULL,
  ALTER COLUMN doctor_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS doctor_record_id UUID REFERENCES doctors(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS workup_reason TEXT NOT NULL DEFAULT 'GENERAL_OPD',
  ADD COLUMN IF NOT EXISTS workup_data_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'DRAFT',
  ADD COLUMN IF NOT EXISTS finalized_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS opd_consultations_org_appt_idx
  ON opd_consultations (organization_id, appointment_id);

CREATE INDEX IF NOT EXISTS opd_consultations_org_patient_idx
  ON opd_consultations (organization_id, patient_id);
