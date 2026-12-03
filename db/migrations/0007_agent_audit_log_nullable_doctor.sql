-- 0007_agent_audit_log_nullable_doctor.sql
-- Allow system-level agent_token_sync audit rows with doctor_id = NULL (and optional organization_id)

ALTER TABLE "agent_audit_log" ALTER COLUMN "doctor_id" DROP NOT NULL;
ALTER TABLE "agent_audit_log" ALTER COLUMN "organization_id" DROP NOT NULL;
