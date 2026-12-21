-- 0012_care_plans.sql
-- Phase 2: First-class Care Plans (multi-session therapy / rehabilitation / follow-up plans)
-- with package billing and OPD prescription linkage.
-- Existing appointment series (appointments.series_id) are backfilled into care_plans so every
-- scheduled series has a plan row whose id equals appointments.series_id.

CREATE TABLE IF NOT EXISTS care_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES branches(id) ON DELETE SET NULL,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  doctor_id UUID NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
  appointment_type_id UUID REFERENCES appointment_types(id) ON DELETE SET NULL,
  department TEXT NOT NULL,
  plan_name TEXT NOT NULL,
  diagnosis TEXT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'DRAFT',
  total_sessions INTEGER NOT NULL DEFAULT 0,
  completed_sessions INTEGER NOT NULL DEFAULT 0,
  cancelled_sessions INTEGER NOT NULL DEFAULT 0,
  start_date TEXT,
  end_date TEXT,
  recurrence_pattern TEXT,
  package_price NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  amount_paid NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  billing_status TEXT NOT NULL DEFAULT 'NOT_BILLED',
  invoice_id UUID REFERENCES invoices(id) ON DELETE SET NULL,
  source TEXT NOT NULL DEFAULT 'DIRECT',
  prescription_id UUID REFERENCES prescriptions(id) ON DELETE SET NULL,
  opd_consultation_id UUID REFERENCES opd_consultations(id) ON DELETE SET NULL,
  enquiry_ticket_id UUID REFERENCES enquiry_tickets(id) ON DELETE SET NULL,
  therapies_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by_user_id UUID REFERENCES "user"(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS care_plans_org_idx ON care_plans (organization_id);
CREATE INDEX IF NOT EXISTS care_plans_org_branch_idx ON care_plans (organization_id, branch_id);
CREATE INDEX IF NOT EXISTS care_plans_org_patient_idx ON care_plans (organization_id, patient_id);
CREATE INDEX IF NOT EXISTS care_plans_org_doctor_idx ON care_plans (organization_id, doctor_id);
CREATE INDEX IF NOT EXISTS care_plans_org_status_idx ON care_plans (organization_id, status);
CREATE INDEX IF NOT EXISTS care_plans_org_invoice_idx ON care_plans (organization_id, invoice_id);

-- Backfill existing recurring series into care_plans (id = appointments.series_id)
INSERT INTO care_plans (
  id,
  organization_id,
  branch_id,
  patient_id,
  doctor_id,
  appointment_type_id,
  department,
  plan_name,
  status,
  total_sessions,
  completed_sessions,
  cancelled_sessions,
  start_date,
  end_date,
  source,
  created_at,
  updated_at
)
SELECT
  a.series_id,
  a.organization_id,
  (array_agg(a.branch_id ORDER BY a.session_number NULLS LAST, a.appointment_date))[1],
  a.patient_id,
  (array_agg(a.doctor_id ORDER BY a.session_number NULLS LAST, a.appointment_date))[1],
  (array_agg(a.appointment_type_id ORDER BY a.session_number NULLS LAST, a.appointment_date))[1],
  (array_agg(a.department ORDER BY a.session_number NULLS LAST, a.appointment_date))[1],
  COALESCE(
    (array_agg(at.name ORDER BY a.session_number NULLS LAST, a.appointment_date))[1],
    (array_agg(a.department ORDER BY a.session_number NULLS LAST, a.appointment_date))[1]
  ),
  CASE
    WHEN COUNT(*) FILTER (
      WHERE a.status IN ('pending_approval', 'scheduled', 'arrived', 'in_consultation')
    ) > 0 THEN 'ACTIVE'
    WHEN COUNT(*) FILTER (WHERE a.status = 'completed') > 0 THEN 'COMPLETED'
    ELSE 'CANCELLED'
  END,
  GREATEST(
    COUNT(*),
    COALESCE(MAX(a.total_sessions), 0),
    COALESCE(MAX(a.session_number), 0)
  ),
  COUNT(*) FILTER (WHERE a.status = 'completed'),
  COUNT(*) FILTER (WHERE a.status = 'cancelled'),
  MIN(a.appointment_date),
  MAX(a.appointment_date),
  'DIRECT',
  MIN(a.created_at),
  MAX(a.updated_at)
FROM appointments a
LEFT JOIN appointment_types at ON at.id = a.appointment_type_id
WHERE a.series_id IS NOT NULL
GROUP BY a.series_id, a.organization_id, a.patient_id
ON CONFLICT (id) DO NOTHING;

-- Link appointments.series_id to care_plans.id (idempotent).
-- DEFERRABLE INITIALLY DEFERRED allows createRecurringAppointments to insert session rows
-- before the care_plans row inside the same transaction; the FK is verified at COMMIT.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'appointments_series_id_care_plans_fk'
  ) THEN
    ALTER TABLE appointments
      ADD CONSTRAINT appointments_series_id_care_plans_fk
      FOREIGN KEY (series_id) REFERENCES care_plans(id) ON DELETE SET NULL
      DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $$;
