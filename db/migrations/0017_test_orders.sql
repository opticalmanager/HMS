-- 0017_test_orders.sql
-- Tests ordered on the OPD form, so that reception can bill each of them once.
-- Only adds a table and indexes. Safe to run more than once.

CREATE TABLE IF NOT EXISTS test_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES branches(id) ON DELETE SET NULL,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  appointment_id UUID NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  consultation_id UUID REFERENCES opd_consultations(id) ON DELETE SET NULL,
  doctor_id UUID REFERENCES doctors(id) ON DELETE SET NULL,
  test_name TEXT NOT NULL,
  test_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ORDERED' CHECK (status IN ('ORDERED', 'BILLED', 'CANCELLED')),
  invoice_id UUID REFERENCES invoices(id) ON DELETE SET NULL,
  ordered_by_user_id UUID REFERENCES "user"(id) ON DELETE SET NULL,
  ordered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  billed_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS test_orders_org_appt_test_uidx
  ON test_orders (organization_id, appointment_id, test_key);
CREATE INDEX IF NOT EXISTS test_orders_org_branch_status_idx
  ON test_orders (organization_id, branch_id, status, ordered_at);
CREATE INDEX IF NOT EXISTS test_orders_org_patient_idx
  ON test_orders (organization_id, patient_id);
CREATE INDEX IF NOT EXISTS test_orders_org_invoice_idx
  ON test_orders (organization_id, invoice_id);

-- Only the app's own database connection may read this. It closes the table to Supabase's
-- automatic web API, which would otherwise serve any table in the public schema.
ALTER TABLE test_orders ENABLE ROW LEVEL SECURITY;
