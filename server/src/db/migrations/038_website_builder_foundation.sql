-- =========================================================
-- ONCEClic Database Schema Migration 038
-- AI Website Builder Foundation (Phase 1 + Phase 2)
-- =========================================================

-- 1. Organization Websites (Draft / Published Structured Sites)
CREATE TABLE IF NOT EXISTS websites (
    id VARCHAR(64) PRIMARY KEY,
    organization_id VARCHAR(64) NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    slug VARCHAR(120) NOT NULL UNIQUE,
    status VARCHAR(32) NOT NULL DEFAULT 'DRAFT',
    business_input_json TEXT,
    generated_site_data TEXT,
    theme_config TEXT NOT NULL,
    last_generated_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_websites_org_updated
  ON websites(organization_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_websites_slug
  ON websites(slug);

-- 2. AI Website Generation Jobs & Cost Audit Trail
CREATE TABLE IF NOT EXISTS website_generation_jobs (
    id VARCHAR(64) PRIMARY KEY,
    website_id VARCHAR(64) NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
    organization_id VARCHAR(64) NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
    provider VARCHAR(64) NOT NULL,
    model VARCHAR(128) NOT NULL,
    prompt_tokens INT NOT NULL DEFAULT 0,
    completion_tokens INT NOT NULL DEFAULT 0,
    estimated_cost_usd DOUBLE PRECISION NOT NULL DEFAULT 0,
    generation_metadata TEXT,
    error_message TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    completed_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX IF NOT EXISTS idx_website_gen_jobs_org
  ON website_generation_jobs(organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_website_gen_jobs_site
  ON website_generation_jobs(website_id, created_at DESC);
