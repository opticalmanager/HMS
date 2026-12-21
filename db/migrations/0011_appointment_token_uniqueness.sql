-- 0011_appointment_token_uniqueness.sql
-- Enforce unique daily token numbers per clinic organization.
-- Only dates that currently contain duplicate token numbers are renumbered (deterministically
-- ordered by created_at, id) so existing data is preserved before the unique index is created.

DO $$
DECLARE
  dup RECORD;
  r RECORD;
  next_token INTEGER;
BEGIN
  FOR dup IN
    SELECT organization_id, appointment_date
    FROM appointments
    GROUP BY organization_id, appointment_date
    HAVING COUNT(*) > COUNT(DISTINCT token_number)
  LOOP
    next_token := 0;
    FOR r IN
      SELECT id
      FROM appointments
      WHERE organization_id = dup.organization_id
        AND appointment_date = dup.appointment_date
      ORDER BY created_at ASC, id ASC
    LOOP
      next_token := next_token + 1;
      UPDATE appointments
      SET token_number = next_token
      WHERE id = r.id;
    END LOOP;
  END LOOP;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "appointments_org_date_token_uidx"
  ON "appointments"("organization_id", "appointment_date", "token_number");
