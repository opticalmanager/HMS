-- 0013_appointment_session_notes.sql
-- Phase 3: Optional per-session notes for multi-session Therapy / Care Plan appointments.
-- Stored on each appointment row so reception / practitioners can annotate individual sessions
-- (e.g. "focus on convergence exercises") without touching the plan-level care_plans.notes.

ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS session_notes TEXT;
