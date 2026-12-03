-- 0004_phase3_intake_waitlist_lifecycle.sql
-- Phase 3: Patient Intake, Referral Governance, Waitlist Auto-Cascade & 14-Step Lifecycle

-- 1. Extend patients with age group, referral governance, consent, reschedule tagging & merge tombstone
ALTER TABLE "patients" ADD COLUMN IF NOT EXISTS "age_group" text;
ALTER TABLE "patients" ADD COLUMN IF NOT EXISTS "referral_source" text;
ALTER TABLE "patients" ADD COLUMN IF NOT EXISTS "referring_doctor_name" text;
ALTER TABLE "patients" ADD COLUMN IF NOT EXISTS "referring_clinic_name" text;
ALTER TABLE "patients" ADD COLUMN IF NOT EXISTS "special_requirements" text;
ALTER TABLE "patients" ADD COLUMN IF NOT EXISTS "communication_consent" boolean;
ALTER TABLE "patients" ADD COLUMN IF NOT EXISTS "communication_consent_at" timestamp with time zone;
ALTER TABLE "patients" ADD COLUMN IF NOT EXISTS "is_frequent_rescheduler" boolean DEFAULT false NOT NULL;
ALTER TABLE "patients" ADD COLUMN IF NOT EXISTS "reschedule_count_90d" integer DEFAULT 0 NOT NULL;
ALTER TABLE "patients" ADD COLUMN IF NOT EXISTS "frequent_reschedule_flagged_at" timestamp with time zone;
ALTER TABLE "patients" ADD COLUMN IF NOT EXISTS "merged_into_patient_id" uuid;

CREATE INDEX IF NOT EXISTS "patients_org_merged_idx"
  ON "patients"("organization_id", "merged_into_patient_id");

-- 2. Enquiry Tickets (Step 1: Every enquiry must have a CRM ticket)
CREATE TABLE IF NOT EXISTS "enquiry_tickets" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "branch_id" uuid REFERENCES "branches"("id") ON DELETE SET NULL,
  "ticket_number" text NOT NULL,
  "channel" text DEFAULT 'WALK_IN' NOT NULL,
  "patient_id" uuid REFERENCES "patients"("id") ON DELETE SET NULL,
  "patient_name" text NOT NULL,
  "phone" text NOT NULL,
  "phone_e164" text,
  "preferred_appointment_type_id" uuid REFERENCES "appointment_types"("id") ON DELETE SET NULL,
  "preferred_doctor_id" uuid REFERENCES "doctors"("id") ON DELETE SET NULL,
  "preferred_date" text,
  "chief_complaint" text,
  "referral_source" text,
  "referring_doctor_name" text,
  "status" text DEFAULT 'OPEN' NOT NULL,
  "is_after_hours" boolean DEFAULT false NOT NULL,
  "is_missed_call" boolean DEFAULT false NOT NULL,
  "sla_callback_due_at" timestamp with time zone,
  "callback_completed_at" timestamp with time zone,
  "appointment_id" uuid,
  "waitlist_entry_id" uuid,
  "assigned_to_user_id" uuid REFERENCES "user"("id") ON DELETE SET NULL,
  "created_by_user_id" uuid REFERENCES "user"("id") ON DELETE SET NULL,
  "notes" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "enquiry_tickets_org_id_idx"
  ON "enquiry_tickets"("organization_id");
CREATE INDEX IF NOT EXISTS "enquiry_tickets_org_status_idx"
  ON "enquiry_tickets"("organization_id", "status");
CREATE INDEX IF NOT EXISTS "enquiry_tickets_org_phone_idx"
  ON "enquiry_tickets"("organization_id", "phone_e164");
CREATE UNIQUE INDEX IF NOT EXISTS "enquiry_tickets_org_number_uidx"
  ON "enquiry_tickets"("organization_id", "ticket_number");

-- 3. Waitlist Entries & 2-Hour Auto-Cascade Offer Tracking
CREATE TABLE IF NOT EXISTS "waitlist_entries" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "branch_id" uuid NOT NULL REFERENCES "branches"("id") ON DELETE CASCADE,
  "patient_id" uuid NOT NULL REFERENCES "patients"("id") ON DELETE CASCADE,
  "appointment_type_id" uuid REFERENCES "appointment_types"("id") ON DELETE SET NULL,
  "preferred_doctor_id" uuid REFERENCES "doctors"("id") ON DELETE SET NULL,
  "preferred_date_start" text NOT NULL,
  "preferred_date_end" text NOT NULL,
  "preferred_time_window" text DEFAULT 'ANY' NOT NULL,
  "priority" text DEFAULT 'normal' NOT NULL,
  "channel" text DEFAULT 'WEB' NOT NULL,
  "enquiry_ticket_id" uuid,
  "has_referral" boolean DEFAULT false NOT NULL,
  "referral_source" text,
  "referring_doctor_name" text,
  "chief_complaints" text,
  "notes" text,
  "status" text DEFAULT 'WAITING' NOT NULL,
  "offered_appointment_date" text,
  "offered_time_slot" text,
  "offered_slot_start" timestamp with time zone,
  "offered_slot_end" timestamp with time zone,
  "offered_doctor_id" uuid REFERENCES "doctors"("id") ON DELETE SET NULL,
  "offered_from_appointment_id" uuid,
  "offer_sent_at" timestamp with time zone,
  "offer_expires_at" timestamp with time zone,
  "offer_reply_code" text,
  "confirmed_appointment_id" uuid,
  "confirmed_at" timestamp with time zone,
  "cascade_attempt_count" integer DEFAULT 0 NOT NULL,
  "created_by_user_id" uuid REFERENCES "user"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "waitlist_entries_org_id_idx"
  ON "waitlist_entries"("organization_id");
CREATE INDEX IF NOT EXISTS "waitlist_entries_org_branch_status_idx"
  ON "waitlist_entries"("organization_id", "branch_id", "status");
CREATE INDEX IF NOT EXISTS "waitlist_entries_offer_expiry_idx"
  ON "waitlist_entries"("status", "offer_expires_at")
  WHERE status = 'OFFERED';

-- 4. Extend appointments with 14-Step Lifecycle, Referral Snapshot & Reschedule Governance
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "booking_channel" text DEFAULT 'WEB' NOT NULL;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "enquiry_ticket_id" uuid;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "waitlist_entry_id" uuid;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "is_late_cancellation" boolean DEFAULT false NOT NULL;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "has_referral" boolean DEFAULT false NOT NULL;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "referral_source" text;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "referring_doctor_name" text;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "referring_clinic_name" text;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "referral_notes" text;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "communication_consent" boolean DEFAULT true NOT NULL;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "confirmed_at" timestamp with time zone;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "confirmation_sent_at" timestamp with time zone;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "confirmation_channels_json" jsonb DEFAULT '[]'::jsonb NOT NULL;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "pre_visit_form_status" text DEFAULT 'NOT_REQUIRED' NOT NULL;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "pre_visit_form_token" text;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "pre_visit_form_sent_at" timestamp with time zone;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "pre_visit_form_submitted_at" timestamp with time zone;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "pre_visit_form_data_json" jsonb;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "reminder_48h_sent_at" timestamp with time zone;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "reminder_2h_sent_at" timestamp with time zone;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "arrival_recorded_at" timestamp with time zone;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "check_in_completed_at" timestamp with time zone;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "check_in_wait_minutes" integer;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "consultation_notes" text;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "diagnosis_summary" text;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "treatment_plan" text;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "recommended_follow_up_date" text;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "recommended_follow_up_type_code" text;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "follow_up_appointment_id" uuid;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "thank_you_sent_at" timestamp with time zone;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "feedback_survey_due_at" timestamp with time zone;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "feedback_survey_sent_at" timestamp with time zone;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "no_show_flagged_at" timestamp with time zone;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "no_show_outreach_sent_at" timestamp with time zone;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "reschedule_count" integer DEFAULT 0 NOT NULL;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "reschedule_approval_status" text DEFAULT 'NOT_REQUIRED' NOT NULL;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "pending_reschedule_json" jsonb;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "reschedule_approved_by_user_id" uuid REFERENCES "user"("id") ON DELETE SET NULL;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "reschedule_approved_at" timestamp with time zone;

CREATE INDEX IF NOT EXISTS "appointments_org_status_slot_idx"
  ON "appointments"("organization_id", "status", "slot_start");

-- 5. Appointment Reschedules Audit History (90-day Frequent Reschedule tracking)
CREATE TABLE IF NOT EXISTS "appointment_reschedules" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "appointment_id" uuid NOT NULL REFERENCES "appointments"("id") ON DELETE CASCADE,
  "patient_id" uuid NOT NULL REFERENCES "patients"("id") ON DELETE CASCADE,
  "old_date" text NOT NULL,
  "old_time_slot" text NOT NULL,
  "new_date" text NOT NULL,
  "new_time_slot" text NOT NULL,
  "is_late_reschedule" boolean DEFAULT false NOT NULL,
  "requires_practitioner_approval" boolean DEFAULT false NOT NULL,
  "approved_by_user_id" uuid REFERENCES "user"("id") ON DELETE SET NULL,
  "initiated_by_user_id" uuid REFERENCES "user"("id") ON DELETE SET NULL,
  "reason" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "appointment_reschedules_org_patient_idx"
  ON "appointment_reschedules"("organization_id", "patient_id", "created_at");
CREATE INDEX IF NOT EXISTS "appointment_reschedules_appt_idx"
  ON "appointment_reschedules"("appointment_id");
