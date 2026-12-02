-- Enforce atomic non-overlapping appointments for unassigned (staff_id IS NULL) bookings
-- such as clinics, spas, consulting, and service businesses while preserving:
--   1. Staff-assigned appointments (covered by appointments_staff_no_overlap_excl)
--   2. Restaurant table bookings (party_size IS NOT NULL, capacity managed at table/cover level)
--   3. Cancelled / no-show / completed records that do not hold active future slots
--
-- Preflight requirement before applying to staging/production:
--   Audit existing rows matching (staff_id IS NULL AND party_size IS NULL AND status IN ('CONFIRMED', 'REQUESTED'))
--   for any overlapping intervals; ADD CONSTRAINT will cleanly roll back if legacy overlaps exist.

CREATE EXTENSION IF NOT EXISTS btree_gist;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'appointments_org_unassigned_no_overlap_excl'
      AND conrelid = 'appointments'::regclass
  ) THEN
    ALTER TABLE appointments
      ADD CONSTRAINT appointments_org_unassigned_no_overlap_excl
      EXCLUDE USING gist (
        organization_id WITH =,
        tstzrange(start_time, end_time, '[)') WITH &&
      )
      WHERE (staff_id IS NULL AND party_size IS NULL AND status IN ('CONFIRMED', 'REQUESTED'));
  END IF;
END $$;
