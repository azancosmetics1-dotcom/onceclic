-- ONCEClic V1 Customer Readiness Migration 035
-- Safe, idempotent additive columns for:
--   1. Per-organization website widget customization settings (`business_settings.widget_settings`)
--   2. Explicit booking source tracking (`appointments.source`: 'AI' | 'MANUAL')
--   3. Verified platform administrator flag (`users.is_platform_admin`)

ALTER TABLE business_settings
  ADD COLUMN IF NOT EXISTS widget_settings TEXT;

ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS source VARCHAR(30);

CREATE INDEX IF NOT EXISTS idx_appointments_org_source
  ON appointments (organization_id, source);

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS is_platform_admin BOOLEAN DEFAULT FALSE;
