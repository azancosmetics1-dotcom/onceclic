-- =========================================================
-- ONCEClic Database Schema Migration 040
-- Website Builder Creem Billing & Entitlement Tracking
-- =========================================================

ALTER TABLE website_entitlements
  ADD COLUMN IF NOT EXISTS creem_customer_id VARCHAR(255),
  ADD COLUMN IF NOT EXISTS creem_subscription_id VARCHAR(255),
  ADD COLUMN IF NOT EXISTS creem_product_id VARCHAR(255),
  ADD COLUMN IF NOT EXISTS billing_status VARCHAR(32) NOT NULL DEFAULT 'FREE',
  ADD COLUMN IF NOT EXISTS cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS current_period_end TIMESTAMP WITH TIME ZONE;

CREATE INDEX IF NOT EXISTS idx_website_entitlements_creem_sub
  ON website_entitlements(creem_subscription_id);

CREATE INDEX IF NOT EXISTS idx_website_entitlements_creem_cust
  ON website_entitlements(creem_customer_id);
