-- 0002_multibranch_practitioners_appointment_types.sql
-- Phase 1: Multi-Branch Infrastructure, Practitioner Matrix & Appointment Types

-- 1. Extend branches table with multi-branch SOP metadata, WABA routing phones, operating hours & advance booking windows
ALTER TABLE "branches" ADD COLUMN IF NOT EXISTS "branch_type" text DEFAULT 'PRIMARY' NOT NULL;
ALTER TABLE "branches" ADD COLUMN IF NOT EXISTS "is_primary" boolean DEFAULT false NOT NULL;
ALTER TABLE "branches" ADD COLUMN IF NOT EXISTS "waba_phone_number" text;
ALTER TABLE "branches" ADD COLUMN IF NOT EXISTS "waba_phone_number_id" text;
ALTER TABLE "branches" ADD COLUMN IF NOT EXISTS "timezone" text DEFAULT 'Asia/Kolkata' NOT NULL;
ALTER TABLE "branches" ADD COLUMN IF NOT EXISTS "operating_hours_json" jsonb;
ALTER TABLE "branches" ADD COLUMN IF NOT EXISTS "advance_booking_window_days" integer DEFAULT 30 NOT NULL;
ALTER TABLE "branches" ADD COLUMN IF NOT EXISTS "visits_per_month" integer;

CREATE UNIQUE INDEX IF NOT EXISTS "branches_org_code_unique_idx" ON "branches"("organization_id", "branch_code");
CREATE INDEX IF NOT EXISTS "branches_org_waba_phone_idx" ON "branches"("organization_id", "waba_phone_number");

-- 2. Extend doctors table with role title, primary branch, advance notice hours & appointment type capability controls
ALTER TABLE "doctors" ADD COLUMN IF NOT EXISTS "primary_branch_id" uuid REFERENCES "branches"("id") ON DELETE SET NULL;
ALTER TABLE "doctors" ADD COLUMN IF NOT EXISTS "role_title" text;
ALTER TABLE "doctors" ADD COLUMN IF NOT EXISTS "min_advance_notice_hours" integer DEFAULT 0 NOT NULL;
ALTER TABLE "doctors" ADD COLUMN IF NOT EXISTS "is_visiting_consultant" boolean DEFAULT false NOT NULL;
ALTER TABLE "doctors" ADD COLUMN IF NOT EXISTS "covered_appointment_type_codes" jsonb DEFAULT '[]'::jsonb NOT NULL;
ALTER TABLE "doctors" ADD COLUMN IF NOT EXISTS "blocked_appointment_type_codes" jsonb DEFAULT '[]'::jsonb NOT NULL;
ALTER TABLE "doctors" ADD COLUMN IF NOT EXISTS "notes" text;

CREATE INDEX IF NOT EXISTS "doctors_org_primary_branch_idx" ON "doctors"("organization_id", "primary_branch_id");

-- 3. Doctor Branch Assignments Matrix (doctor x branch mode & allowed appointment type codes)
CREATE TABLE IF NOT EXISTS "doctor_branch_assignments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "doctor_id" uuid NOT NULL REFERENCES "doctors"("id") ON DELETE CASCADE,
  "branch_id" uuid NOT NULL REFERENCES "branches"("id") ON DELETE CASCADE,
  "assignment_mode" text DEFAULT 'PRIMARY' NOT NULL,
  "allowed_appointment_type_codes" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "min_notice_hours" integer DEFAULT 0 NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "notes" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "doctor_branch_assignments_org_id_idx" ON "doctor_branch_assignments"("organization_id");
CREATE INDEX IF NOT EXISTS "doctor_branch_assignments_org_branch_idx" ON "doctor_branch_assignments"("organization_id", "branch_id");
CREATE UNIQUE INDEX IF NOT EXISTS "doctor_branch_assignments_org_doc_branch_uidx"
  ON "doctor_branch_assignments"("organization_id", "doctor_id", "branch_id");

-- 4. Appointment Types Catalog Table
CREATE TABLE IF NOT EXISTS "appointment_types" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "code" text NOT NULL,
  "name" text NOT NULL,
  "category" text DEFAULT 'CONSULTATION' NOT NULL,
  "duration_minutes" integer DEFAULT 30 NOT NULL,
  "duration_max_minutes" integer,
  "buffer_after_minutes" integer DEFAULT 0 NOT NULL,
  "allowed_branch_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "practitioner_rule" text DEFAULT 'ANY_AVAILABLE' NOT NULL,
  "allowed_doctor_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "preferred_doctor_id" uuid REFERENCES "doctors"("id") ON DELETE SET NULL,
  "pre_reg_mode" text DEFAULT 'NONE' NOT NULL,
  "requires_referral" boolean DEFAULT false NOT NULL,
  "requires_existing_patient" boolean DEFAULT false NOT NULL,
  "allow_existing_or_referral" boolean DEFAULT false NOT NULL,
  "requires_doctor_approval" boolean DEFAULT false NOT NULL,
  "default_tariff_id" uuid REFERENCES "service_tariffs"("id") ON DELETE SET NULL,
  "notes" text,
  "display_order" integer DEFAULT 0 NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "appointment_types_org_id_idx" ON "appointment_types"("organization_id");
CREATE UNIQUE INDEX IF NOT EXISTS "appointment_types_org_code_uidx" ON "appointment_types"("organization_id", "code");

-- 5. Add branch_id scoping to doctor_schedules & doctor_slot_blocks
ALTER TABLE "doctor_schedules" ADD COLUMN IF NOT EXISTS "branch_id" uuid REFERENCES "branches"("id") ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS "doctor_schedules_org_doc_branch_idx" ON "doctor_schedules"("organization_id", "doctor_id", "branch_id");

ALTER TABLE "doctor_slot_blocks" ADD COLUMN IF NOT EXISTS "branch_id" uuid REFERENCES "branches"("id") ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS "doctor_slot_blocks_org_doc_branch_idx" ON "doctor_slot_blocks"("organization_id", "doctor_id", "branch_id");

-- 6. Forward-compatible appointment type & duration columns on appointments
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "appointment_type_id" uuid REFERENCES "appointment_types"("id") ON DELETE SET NULL;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "duration_minutes" integer;
