-- 0003_phase2_scheduling_calendars_holidays.sql
-- Phase 2: Branch-Aware Scheduling Engine, Monthly Visit Calendars & Holiday Closures

-- 1. Monthly Visit Calendars (Dr. Rajeev Noida/Lajpat scheduled visits & Patna/Jamshedpur 2x/month outstation visits)
CREATE TABLE IF NOT EXISTS "monthly_visit_calendars" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "doctor_id" uuid NOT NULL REFERENCES "doctors"("id") ON DELETE CASCADE,
  "branch_id" uuid NOT NULL REFERENCES "branches"("id") ON DELETE CASCADE,
  "calendar_month" text NOT NULL,
  "visit_type" text NOT NULL,
  "visit_dates_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "status" text DEFAULT 'DRAFT' NOT NULL,
  "published_at" timestamp with time zone,
  "published_by_user_id" uuid REFERENCES "user"("id") ON DELETE SET NULL,
  "cancelled_at" timestamp with time zone,
  "cancelled_by_user_id" uuid REFERENCES "user"("id") ON DELETE SET NULL,
  "cancellation_reason" text,
  "notes" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "monthly_visit_calendars_org_id_idx"
  ON "monthly_visit_calendars"("organization_id");
CREATE INDEX IF NOT EXISTS "monthly_visit_calendars_org_month_idx"
  ON "monthly_visit_calendars"("organization_id", "calendar_month");
CREATE UNIQUE INDEX IF NOT EXISTS "monthly_visit_calendars_org_doc_branch_month_uidx"
  ON "monthly_visit_calendars"("organization_id", "doctor_id", "branch_id", "calendar_month");

-- 2. Clinic Holidays & Branch Closures
CREATE TABLE IF NOT EXISTS "clinic_holidays" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "branch_id" uuid REFERENCES "branches"("id") ON DELETE CASCADE,
  "holiday_date" text NOT NULL,
  "name" text NOT NULL,
  "holiday_type" text DEFAULT 'BRANCH_CLOSURE' NOT NULL,
  "is_emergency" boolean DEFAULT false NOT NULL,
  "reason" text,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_by_user_id" uuid REFERENCES "user"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "clinic_holidays_org_id_idx"
  ON "clinic_holidays"("organization_id");
CREATE INDEX IF NOT EXISTS "clinic_holidays_org_date_idx"
  ON "clinic_holidays"("organization_id", "holiday_date");
CREATE UNIQUE INDEX IF NOT EXISTS "clinic_holidays_org_global_date_uidx"
  ON "clinic_holidays"("organization_id", "holiday_date")
  WHERE branch_id IS NULL AND is_active = true;
CREATE UNIQUE INDEX IF NOT EXISTS "clinic_holidays_org_branch_date_uidx"
  ON "clinic_holidays"("organization_id", "branch_id", "holiday_date")
  WHERE branch_id IS NOT NULL AND is_active = true;

-- 3. Extend appointments with buffer occupancy, doctor approval & duration override audit columns
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "buffer_minutes" integer DEFAULT 0 NOT NULL;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "approval_status" text DEFAULT 'NOT_REQUIRED' NOT NULL;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "approved_by_user_id" uuid REFERENCES "user"("id") ON DELETE SET NULL;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "approved_at" timestamp with time zone;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "approval_notes" text;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "cancellation_reason" text;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "duration_override_minutes" integer;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "duration_override_by_user_id" uuid REFERENCES "user"("id") ON DELETE SET NULL;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "duration_override_reason" text;

-- Recreate partial unique slot concurrency index to also lock pending_approval slots
DROP INDEX IF EXISTS "appointments_doctor_slot_concurrency_idx";
CREATE UNIQUE INDEX "appointments_doctor_slot_concurrency_idx"
  ON "appointments"("organization_id", "doctor_id", "slot_start")
  WHERE status IN ('pending_approval', 'scheduled', 'arrived', 'in_consultation') AND slot_start IS NOT NULL;

-- 4. Add Better Auth actor_user_id to audit_logs for safe immutable audit logging
ALTER TABLE "audit_logs" ADD COLUMN IF NOT EXISTS "actor_user_id" uuid REFERENCES "user"("id") ON DELETE SET NULL;
