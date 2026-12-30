-- 0016_eva_conversations.sql
-- Eva conversations with the forms they filled. Each person sees only their own.
-- Only adds a table and an index. Safe to run more than once.

CREATE TABLE IF NOT EXISTS eva_conversations (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  patient_id UUID REFERENCES patients(id) ON DELETE CASCADE,
  appointment_id UUID REFERENCES appointments(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  content_json JSONB NOT NULL,
  message_count INTEGER NOT NULL DEFAULT 0,
  has_unsaved_bill BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS eva_conversations_owner_idx
  ON eva_conversations (organization_id, user_id, updated_at);

-- Only the app's own database connection may read this. It closes the table to Supabase's
-- automatic web API, which would otherwise serve any table in the public schema.
ALTER TABLE eva_conversations ENABLE ROW LEVEL SECURITY;
