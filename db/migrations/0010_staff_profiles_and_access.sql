CREATE TABLE IF NOT EXISTS "staff_profiles" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "member_id" uuid NOT NULL REFERENCES "member"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "employee_code" text,
  "full_name" text NOT NULL,
  "designation" text,
  "department" text,
  "phone" text,
  "alternate_phone" text,
  "gender" text,
  "date_of_birth" text,
  "joining_date" text,
  "address" text,
  "city" text,
  "state" text,
  "pincode" text,
  "emergency_contact_name" text,
  "emergency_contact_phone" text,
  "qualification" text,
  "registration_number" text,
  "notes" text,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "staff_profiles_org_id_idx" ON "staff_profiles" ("organization_id");
CREATE UNIQUE INDEX IF NOT EXISTS "staff_profiles_member_uidx" ON "staff_profiles" ("member_id");
CREATE INDEX IF NOT EXISTS "staff_profiles_org_user_idx" ON "staff_profiles" ("organization_id", "user_id");

CREATE TABLE IF NOT EXISTS "staff_access_controls" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "member_id" uuid NOT NULL REFERENCES "member"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "allowed_pages" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "data_scope_mode" text DEFAULT 'ALL_BRANCHES' NOT NULL,
  "allowed_branch_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "can_access_all_clinic_patients" boolean DEFAULT true NOT NULL,
  "controls" jsonb NOT NULL,
  "login_enabled" boolean DEFAULT true NOT NULL,
  "updated_by" uuid REFERENCES "user"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "staff_access_controls_org_id_idx" ON "staff_access_controls" ("organization_id");
CREATE UNIQUE INDEX IF NOT EXISTS "staff_access_controls_member_uidx" ON "staff_access_controls" ("member_id");
CREATE INDEX IF NOT EXISTS "staff_access_controls_org_user_idx" ON "staff_access_controls" ("organization_id", "user_id");
