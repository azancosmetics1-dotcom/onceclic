-- =========================================================
-- ONCEClic Database Schema Migration 037
-- Business Owner Notification Email & Voice Lead Recovery
-- =========================================================

-- 1. Tenant-scoped dedicated business owner notification email setting
ALTER TABLE business_settings
  ADD COLUMN IF NOT EXISTS notification_email VARCHAR(255);

-- 2. Durable idempotent log of voice session lead-recovery notifications
CREATE TABLE IF NOT EXISTS voice_lead_notifications (
    id VARCHAR(64) PRIMARY KEY,
    organization_id VARCHAR(64) NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    call_id VARCHAR(255) NOT NULL,
    recipient_email VARCHAR(255),
    status VARCHAR(50) NOT NULL DEFAULT 'FAILED',
    customer_name VARCHAR(255),
    customer_phone VARCHAR(50),
    customer_email VARCHAR(255),
    service_id VARCHAR(64),
    service_name VARCHAR(255),
    preferred_date VARCHAR(20),
    preferred_time VARCHAR(50),
    session_timestamp TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    booking_attempted BOOLEAN NOT NULL DEFAULT FALSE,
    booking_status VARCHAR(100),
    failure_reason TEXT,
    provider_message_id VARCHAR(255),
    error_message TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_voice_lead_notif_call_id UNIQUE (call_id)
);

CREATE INDEX IF NOT EXISTS idx_voice_lead_notif_org
  ON voice_lead_notifications(organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_voice_lead_notif_status
  ON voice_lead_notifications(organization_id, status);

-- 3. Update voice_sessions default max_duration_seconds to 300 (5 minutes)
ALTER TABLE voice_sessions
  ALTER COLUMN max_duration_seconds SET DEFAULT 300;
