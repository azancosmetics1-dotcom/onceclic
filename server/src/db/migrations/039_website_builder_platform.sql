-- =========================================================
-- ONCEClic Database Schema Migration 039
-- AI Website Builder Platform (Phases 3, 4, 5A, 7, 5B)
-- =========================================================

-- 1. Extend websites with optimistic locking, receptionist toggle & publishing state
ALTER TABLE websites
  ADD COLUMN IF NOT EXISTS version INT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS receptionist_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS published_revision_id VARCHAR(64),
  ADD COLUMN IF NOT EXISTS published_at TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS published_url VARCHAR(255);

-- 2. Multi-Page Website Pages
CREATE TABLE IF NOT EXISTS website_pages (
    id VARCHAR(64) PRIMARY KEY,
    website_id VARCHAR(64) NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
    organization_id VARCHAR(64) NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    title VARCHAR(140) NOT NULL,
    slug VARCHAR(120) NOT NULL,
    is_home BOOLEAN NOT NULL DEFAULT FALSE,
    show_in_nav BOOLEAN NOT NULL DEFAULT TRUE,
    page_order INT NOT NULL DEFAULT 0,
    seo_title VARCHAR(140),
    seo_description VARCHAR(320),
    og_image_url TEXT,
    sections_json TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_website_page_slug UNIQUE (website_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_website_pages_site_order
  ON website_pages(website_id, page_order ASC);

CREATE INDEX IF NOT EXISTS idx_website_pages_org
  ON website_pages(organization_id);

-- 3. Immutable Website Revisions & Published Snapshots
CREATE TABLE IF NOT EXISTS website_revisions (
    id VARCHAR(64) PRIMARY KEY,
    website_id VARCHAR(64) NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
    organization_id VARCHAR(64) NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    revision_number INT NOT NULL,
    kind VARCHAR(32) NOT NULL DEFAULT 'MANUAL',
    snapshot_json TEXT NOT NULL,
    created_by VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_website_revisions_site
  ON website_revisions(website_id, revision_number DESC);

-- 4. Tenant-Scoped Website Media Assets
CREATE TABLE IF NOT EXISTS website_assets (
    id VARCHAR(64) PRIMARY KEY,
    organization_id VARCHAR(64) NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    website_id VARCHAR(64) REFERENCES websites(id) ON DELETE SET NULL,
    storage_bucket VARCHAR(100) NOT NULL,
    storage_path VARCHAR(500) NOT NULL,
    public_url TEXT NOT NULL,
    original_filename VARCHAR(255) NOT NULL,
    mime_type VARCHAR(100) NOT NULL,
    size_bytes INT NOT NULL,
    width INT,
    height INT,
    alt_text VARCHAR(255),
    created_by VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_website_assets_org
  ON website_assets(organization_id, created_at DESC);

-- 5. Subdomain & Custom Domain Connectivity
CREATE TABLE IF NOT EXISTS website_domains (
    id VARCHAR(64) PRIMARY KEY,
    website_id VARCHAR(64) NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
    organization_id VARCHAR(64) NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    domain VARCHAR(255) NOT NULL UNIQUE,
    domain_type VARCHAR(32) NOT NULL DEFAULT 'CUSTOM',
    is_primary BOOLEAN NOT NULL DEFAULT FALSE,
    verification_status VARCHAR(32) NOT NULL DEFAULT 'PENDING_VERIFICATION',
    tls_status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
    verification_token VARCHAR(128) NOT NULL,
    provider VARCHAR(64) NOT NULL DEFAULT 'manual',
    provider_hostname_id VARCHAR(255),
    last_error TEXT,
    verified_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_website_domains_site
  ON website_domains(website_id);

CREATE INDEX IF NOT EXISTS idx_website_domains_org
  ON website_domains(organization_id);

-- 6. Orthogonal Website Entitlements (preserves existing Creem receptionist subscriptions)
CREATE TABLE IF NOT EXISTS website_entitlements (
    id VARCHAR(64) PRIMARY KEY,
    organization_id VARCHAR(64) NOT NULL UNIQUE REFERENCES organizations(id) ON DELETE CASCADE,
    product_family VARCHAR(32) NOT NULL DEFAULT 'COMBINED',
    website_tier VARCHAR(32) NOT NULL DEFAULT 'WEBSITE_FREE',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_website_entitlements_org
  ON website_entitlements(organization_id);
