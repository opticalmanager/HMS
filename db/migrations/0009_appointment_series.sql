-- Phase 5: Recurring Care Plan / Therapy Session Series Support
ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS series_id UUID,
  ADD COLUMN IF NOT EXISTS session_number INTEGER,
  ADD COLUMN IF NOT EXISTS total_sessions INTEGER;

CREATE INDEX IF NOT EXISTS appointments_org_series_idx
  ON appointments (organization_id, series_id);
