-- 0015_patient_documents_and_drafts.sql
-- Patient documents, shared prescription drafts, and indexes for Reports and Audit Logs.
-- Only adds tables and indexes. Safe to run more than once.

CREATE TABLE IF NOT EXISTS patient_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES branches(id) ON DELETE SET NULL,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  appointment_id UUID REFERENCES appointments(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  notes TEXT,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  uploaded_by_user_id UUID REFERENCES "user"(id) ON DELETE SET NULL,
  uploaded_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  removed_at TIMESTAMPTZ,
  removed_by_user_id UUID REFERENCES "user"(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS patient_documents_org_patient_idx
  ON patient_documents (organization_id, patient_id, created_at);

CREATE TABLE IF NOT EXISTS patient_document_files (
  document_id UUID PRIMARY KEY REFERENCES patient_documents(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  content BYTEA NOT NULL
);
-- PDF, JPEG and PNG files are already compressed.
ALTER TABLE patient_document_files ALTER COLUMN content SET STORAGE EXTERNAL;

CREATE TABLE IF NOT EXISTS opd_rx_drafts (
  appointment_id UUID PRIMARY KEY REFERENCES appointments(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  draft_json JSONB NOT NULL,
  updated_by_user_id UUID REFERENCES "user"(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS opd_rx_drafts_org_idx ON opd_rx_drafts (organization_id);

CREATE INDEX IF NOT EXISTS audit_logs_org_time_idx ON audit_logs (organization_id, "timestamp");
CREATE INDEX IF NOT EXISTS invoices_org_created_idx ON invoices (organization_id, created_at);
CREATE INDEX IF NOT EXISTS payments_org_time_idx ON payments (organization_id, payment_timestamp);

-- Only the app's own database connection may read these. This closes them to Supabase's
-- automatic web API, which would otherwise serve any table in the public schema.
ALTER TABLE patient_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE patient_document_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE opd_rx_drafts ENABLE ROW LEVEL SECURITY;
