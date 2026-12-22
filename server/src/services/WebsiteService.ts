import { v4 as uuidv4 } from 'uuid';
import { db } from '../db';
import {
  DEFAULT_WEBSITE_THEME,
  GeneratedWebsiteData,
  PublishedWebsiteSnapshot,
  WebsiteBusinessInput,
  WebsitePageRecord,
  WebsiteRecord,
  WebsiteRevisionKind,
  WebsiteRevisionRecord,
  WebsiteSection,
  WebsiteStatus,
  WebsiteTheme,
  isReservedWebsiteSlug,
  normalizeDomainHostname,
  normalizePageSlug,
  normalizeWebsiteSlug,
  sanitizeWebsiteText,
  validateWebsiteBusinessInput,
  validateWebsiteData,
  validateWebsiteSections,
  validateWebsiteTheme,
} from '@onceclic/shared';
import { WebsiteEntitlementService } from './WebsiteEntitlementService';
import { WebsiteDomainService } from './WebsiteDomainService';

function parseJsonSafe<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined || raw === '') return fallback;
  if (typeof raw === 'object') return raw as T;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }
  return fallback;
}

function createConflictError(message: string): Error & { statusCode: number } {
  const err: any = new Error(message);
  err.statusCode = 409;
  return err;
}

function isUniqueSlugViolation(err: any): boolean {
  const code = err?.code;
  const msg = String(err?.message || '');
  return code === '23505' || msg.includes('websites_slug_key') || (msg.includes('duplicate key') && msg.includes('slug'));
}

function mapWebsiteRow(row: any): WebsiteRecord {
  return {
    id: row.id,
    organizationId: row.organization_id,
    name: row.name,
    slug: row.slug,
    status: (row.status || 'DRAFT') as WebsiteStatus,
    version: Number(row.version ?? 1),
    receptionistEnabled: row.receptionist_enabled === false ? false : true,
    publishedRevisionId: row.published_revision_id || null,
    publishedAt: row.published_at || null,
    publishedUrl: row.published_url || null,
    businessInput: parseJsonSafe<WebsiteBusinessInput | null>(row.business_input_json, null),
    generatedSiteData: parseJsonSafe<GeneratedWebsiteData | null>(row.generated_site_data, null),
    themeConfig: validateWebsiteTheme(parseJsonSafe<Partial<WebsiteTheme>>(row.theme_config, {}), DEFAULT_WEBSITE_THEME),
    lastGeneratedAt: row.last_generated_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapPageRow(row: any): WebsitePageRecord {
  return {
    id: row.id,
    websiteId: row.website_id,
    organizationId: row.organization_id,
    title: row.title,
    slug: row.slug,
    isHome: Boolean(row.is_home),
    showInNav: row.show_in_nav === false ? false : true,
    pageOrder: Number(row.page_order ?? 0),
    seoTitle: row.seo_title || null,
    seoDescription: row.seo_description || null,
    ogImageUrl: row.og_image_url || null,
    sections: parseJsonSafe<WebsiteSection[]>(row.sections_json, []),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapRevisionRow(row: any): WebsiteRevisionRecord {
  return {
    id: row.id,
    websiteId: row.website_id,
    organizationId: row.organization_id,
    revisionNumber: Number(row.revision_number ?? 1),
    kind: (row.kind || 'MANUAL') as WebsiteRevisionKind,
    snapshot: parseJsonSafe<PublishedWebsiteSnapshot>(row.snapshot_json, {} as PublishedWebsiteSnapshot),
    createdBy: row.created_by || null,
    createdAt: row.created_at,
  };
}

export class WebsiteService {
  /**
   * Prefill website business input using verified organization & business settings data.
   * Never invents missing fields.
   */
  static async getPrefillFromOrganization(organizationId: string): Promise<Partial<WebsiteBusinessInput>> {
    const org = await db.getOne<{
      id: string;
      name: string;
      business_type: string;
      phone: string | null;
      email: string | null;
      website: string | null;
      address: string | null;
    }>(
      'SELECT id, name, business_type, phone, email, website, address FROM organizations WHERE id = $1 AND is_active = TRUE',
      [organizationId]
    );

    const settings = await db.getOne<{
      business_hours: string | null;
      services: string | null;
      contact_instructions: string | null;
    }>(
      'SELECT business_hours, services, contact_instructions FROM business_settings WHERE organization_id = $1',
      [organizationId]
    );

    const parsedServices = parseJsonSafe<Array<any>>(settings?.services, [])
      .filter((s) => s && s.name && s.isActive !== false)
      .slice(0, 15)
      .map((s) => ({
        name: String(s.name),
        description: s.description ? String(s.description) : undefined,
        price: s.price !== undefined && s.price !== null ? `$${s.price}` : undefined,
      }));

    const parsedHours = parseJsonSafe<Array<any>>(settings?.business_hours, []);
    const hoursSummary = parsedHours
      .filter((h) => h && h.day)
      .map((h) => (h.isOpen === false ? `${h.day}: Closed` : `${h.day}: ${h.openTime || ''} - ${h.closeTime || ''}`))
      .join(' | ');

    return {
      businessName: org?.name || '',
      businessCategory: org?.business_type || '',
      shortDescription: settings?.contact_instructions || '',
      locationAndServiceArea: org?.address || '',
      services: parsedServices,
      contact: {
        phone: org?.phone || undefined,
        email: org?.email || undefined,
        address: org?.address || undefined,
        website: org?.website || undefined,
      },
      businessHoursSummary: hoursSummary,
      preferredStyle: 'modern_minimal',
    };
  }

  static async listWebsites(organizationId: string): Promise<WebsiteRecord[]> {
    const res = await db.query(
      'SELECT * FROM websites WHERE organization_id = $1 ORDER BY updated_at DESC',
      [organizationId]
    );
    return res.rows.map(mapWebsiteRow);
  }

  static async getWebsiteById(organizationId: string, websiteId: string): Promise<WebsiteRecord | null> {
    const row = await db.getOne(
      'SELECT * FROM websites WHERE id = $1 AND organization_id = $2',
      [websiteId, organizationId]
    );
    return row ? mapWebsiteRow(row) : null;
  }

  static async createWebsite(
    organizationId: string,
    input: {
      name: string;
      slug?: string;
      businessInput?: unknown;
      themeConfig?: unknown;
      generatedSiteData?: unknown;
    }
  ): Promise<WebsiteRecord> {
    const name = sanitizeWebsiteText(input?.name, 140);
    if (name.length < 2) {
      throw new Error('Website name is required (minimum 2 characters).');
    }

    const validatedBusinessInput =
      input?.businessInput !== undefined && input?.businessInput !== null
        ? validateWebsiteBusinessInput(input.businessInput)
        : null;
    const validatedTheme = validateWebsiteTheme(input?.themeConfig, DEFAULT_WEBSITE_THEME);
    const validatedSiteData =
      input?.generatedSiteData !== undefined && input?.generatedSiteData !== null
        ? validateWebsiteData(input.generatedSiteData)
        : null;

    const id = `web_${uuidv4().replace(/-/g, '').slice(0, 20)}`;
    const now = new Date().toISOString();

    try {
      await db.withTransaction(async (tx) => {
        await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`website_entitlement:${organizationId}`]);
        await WebsiteEntitlementService.assertCanCreateWebsite(organizationId, tx);

        let slug = normalizeWebsiteSlug(input?.slug || name);
        if (isReservedWebsiteSlug(slug)) {
          if (input?.slug) {
            throw new Error(`The slug "${slug}" is reserved. Please choose a different site slug.`);
          }
          slug = `${slug}-site`;
        }

        const existingSlug = await tx.getOne<{ id: string }>('SELECT id FROM websites WHERE slug = $1', [slug]);
        if (existingSlug) {
          if (input?.slug) {
            throw createConflictError('A website with this slug already exists.');
          }
          slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
        }

        await tx.execute(
          `INSERT INTO websites (
            id, organization_id, name, slug, status, version, receptionist_enabled,
            business_input_json, generated_site_data, theme_config,
            last_generated_at, created_at, updated_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
          [
            id,
            organizationId,
            name,
            slug,
            'DRAFT',
            1,
            true,
            validatedBusinessInput ? JSON.stringify(validatedBusinessInput) : null,
            validatedSiteData ? JSON.stringify(validatedSiteData) : null,
            JSON.stringify(validatedTheme),
            validatedSiteData ? now : null,
            now,
            now,
          ]
        );
      });
    } catch (err: any) {
      if (isUniqueSlugViolation(err)) {
        throw createConflictError('A website with this slug already exists.');
      }
      throw err;
    }

    if (validatedSiteData) {
      await this.ensureHomePageFromSiteData(organizationId, id, validatedSiteData);
    }

    const created = await this.getWebsiteById(organizationId, id);
    if (!created) {
      throw new Error('Failed to load created website draft.');
    }
    return created;
  }

  static async updateWebsite(
    organizationId: string,
    websiteId: string,
    patch: {
      name?: unknown;
      slug?: unknown;
      businessInput?: unknown;
      themeConfig?: unknown;
      generatedSiteData?: unknown;
      receptionistEnabled?: unknown;
      expectedVersion?: unknown;
    }
  ): Promise<WebsiteRecord | null> {
    const existing = await this.getWebsiteById(organizationId, websiteId);
    if (!existing) {
      return null;
    }

    if (
      patch.expectedVersion !== undefined &&
      patch.expectedVersion !== null &&
      Number(patch.expectedVersion) !== existing.version
    ) {
      throw createConflictError(
        'This website was updated in another tab or session. Reload the latest version before saving.'
      );
    }

    let nextName = existing.name;
    if (patch.name !== undefined) {
      const cleaned = sanitizeWebsiteText(patch.name, 140);
      if (cleaned.length < 2) {
        throw new Error('Website name must be at least 2 characters.');
      }
      nextName = cleaned;
    }

    let nextSlug = existing.slug;
    if (patch.slug !== undefined) {
      const candidate = normalizeWebsiteSlug(String(patch.slug));
      if (isReservedWebsiteSlug(candidate)) {
        throw new Error(`The slug "${candidate}" is reserved. Please choose a different site slug.`);
      }
      if (candidate !== existing.slug) {
        const conflict = await db.getOne<{ id: string }>('SELECT id FROM websites WHERE slug = $1', [candidate]);
        if (conflict && conflict.id !== existing.id) {
          throw createConflictError('A website with this slug already exists.');
        }
        nextSlug = candidate;
      }
    }

    const nextBusinessInput =
      patch.businessInput !== undefined
        ? patch.businessInput === null
          ? null
          : validateWebsiteBusinessInput(patch.businessInput)
        : existing.businessInput;

    const nextTheme =
      patch.themeConfig !== undefined
        ? validateWebsiteTheme(patch.themeConfig, existing.themeConfig)
        : existing.themeConfig;

    const nextSiteData =
      patch.generatedSiteData !== undefined
        ? patch.generatedSiteData === null
          ? null
          : validateWebsiteData(patch.generatedSiteData)
        : existing.generatedSiteData;

    const nextReceptionistEnabled =
      patch.receptionistEnabled !== undefined ? Boolean(patch.receptionistEnabled) : existing.receptionistEnabled;

    const now = new Date().toISOString();
    const nextVersion = existing.version + 1;

    try {
      await db.execute(
        `UPDATE websites
         SET name = $1,
             slug = $2,
             business_input_json = $3,
             generated_site_data = $4,
             theme_config = $5,
             receptionist_enabled = $6,
             version = $7,
             updated_at = $8
         WHERE id = $9 AND organization_id = $10`,
        [
          nextName,
          nextSlug,
          nextBusinessInput ? JSON.stringify(nextBusinessInput) : null,
          nextSiteData ? JSON.stringify(nextSiteData) : null,
          JSON.stringify(nextTheme),
          nextReceptionistEnabled,
          nextVersion,
          now,
          websiteId,
          organizationId,
        ]
      );
    } catch (err: any) {
      if (isUniqueSlugViolation(err)) {
        throw createConflictError('A website with this slug already exists.');
      }
      throw err;
    }

    return this.getWebsiteById(organizationId, websiteId);
  }

  static async deleteWebsite(organizationId: string, websiteId: string): Promise<{ deleted: boolean; reason?: string }> {
    const existing = await this.getWebsiteById(organizationId, websiteId);
    if (!existing) {
      return { deleted: false, reason: 'NOT_FOUND' };
    }
    if (existing.status !== 'DRAFT') {
      return { deleted: false, reason: 'ONLY_DRAFTS_DELETABLE' };
    }

    const count = await db.execute('DELETE FROM websites WHERE id = $1 AND organization_id = $2', [
      websiteId,
      organizationId,
    ]);
    return { deleted: count > 0 };
  }

  // ─── Receptionist Integration (Preserves Existing Receptionist) ───────────

  static async getReceptionistIntegrationStatus(organizationId: string) {
    const org = await db.getOne<{ id: string; slug: string; name: string }>(
      'SELECT id, slug, name FROM organizations WHERE id = $1',
      [organizationId]
    );
    const aiEmployee = await db.getOne<{ id: string; name: string; role_title: string; status: string }>(
      "SELECT id, name, role_title, status FROM ai_employees WHERE organization_id = $1 AND status = 'ACTIVE' LIMIT 1",
      [organizationId]
    );
    const settings = await db.getOne<{ website_chat_enabled: boolean }>(
      'SELECT website_chat_enabled FROM business_settings WHERE organization_id = $1',
      [organizationId]
    );

    const slug = org?.slug || organizationId;
    return {
      configured: Boolean(aiEmployee),
      aiEmployee: aiEmployee
        ? { id: aiEmployee.id, name: aiEmployee.name, roleTitle: aiEmployee.role_title, status: aiEmployee.status }
        : null,
      standaloneChatEnabled: settings?.website_chat_enabled !== false,
      hostedChatPath: `/chat/${slug}`,
      publicBookingPath: `/book/${slug}`,
      setupPath: '/app/ai-receptionist',
    };
  }

  // ─── Multi-Page Management (Phase 4) ──────────────────────────────────────

  static async listPages(organizationId: string, websiteId: string): Promise<WebsitePageRecord[]> {
    const res = await db.query(
      'SELECT * FROM website_pages WHERE organization_id = $1 AND website_id = $2 ORDER BY page_order ASC',
      [organizationId, websiteId]
    );
    return res.rows.map(mapPageRow);
  }

  static async ensureHomePageFromSiteData(
    organizationId: string,
    websiteId: string,
    siteData: GeneratedWebsiteData
  ): Promise<WebsitePageRecord> {
    const existing = await db.getOne(
      'SELECT * FROM website_pages WHERE organization_id = $1 AND website_id = $2 AND is_home = TRUE',
      [organizationId, websiteId]
    );
    const now = new Date().toISOString();
    const sections = validateWebsiteSections(siteData.sections);
    if (existing) {
      await db.execute(
        'UPDATE website_pages SET sections_json = $1, seo_title = $2, seo_description = $3, updated_at = $4 WHERE id = $5',
        [JSON.stringify(sections), siteData.seo.title, siteData.seo.description, now, existing.id]
      );
      const refreshed = await db.getOne('SELECT * FROM website_pages WHERE id = $1', [existing.id]);
      return mapPageRow(refreshed);
    }

    const pageId = `wpg_${uuidv4().replace(/-/g, '').slice(0, 20)}`;
    await db.execute(
      `INSERT INTO website_pages (
        id, website_id, organization_id, title, slug, is_home, show_in_nav, page_order,
        seo_title, seo_description, og_image_url, sections_json, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [
        pageId,
        websiteId,
        organizationId,
        'Home',
        '/',
        true,
        true,
        0,
        siteData.seo.title,
        siteData.seo.description,
        siteData.seo.ogImageUrl || null,
        JSON.stringify(sections),
        now,
        now,
      ]
    );
    const row = await db.getOne('SELECT * FROM website_pages WHERE id = $1', [pageId]);
    return mapPageRow(row);
  }

  static async createPage(
    organizationId: string,
    websiteId: string,
    input: {
      title: string;
      slug?: string;
      showInNav?: boolean;
      seoTitle?: string;
      seoDescription?: string;
      ogImageUrl?: string;
      sections?: WebsiteSection[];
    }
  ): Promise<WebsitePageRecord> {
    const title = sanitizeWebsiteText(input?.title, 120);
    if (title.length < 1) {
      throw new Error('Page title is required.');
    }

    const slug = normalizePageSlug(input?.slug || title, false);
    if (!slug) {
      throw new Error('Valid page slug is required.');
    }

    const pageId = `wpg_${uuidv4().replace(/-/g, '').slice(0, 20)}`;
    const now = new Date().toISOString();

    await db.withTransaction(async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`website_entitlement:${organizationId}`]);

      const websiteRow = await tx.getOne('SELECT * FROM websites WHERE id = $1 AND organization_id = $2', [
        websiteId,
        organizationId,
      ]);
      if (!websiteRow) {
        const err: any = new Error('Website not found.');
        err.statusCode = 404;
        throw err;
      }
      const website = mapWebsiteRow(websiteRow);

      await WebsiteEntitlementService.assertCanCreatePage(organizationId, websiteId, tx);

      const existingSlug = await tx.getOne(
        'SELECT id FROM website_pages WHERE website_id = $1 AND slug = $2',
        [websiteId, slug]
      );
      if (existingSlug) {
        throw createConflictError('A page with this slug already exists on this website.');
      }

      const pagesRes = await tx.query(
        'SELECT id FROM website_pages WHERE organization_id = $1 AND website_id = $2',
        [organizationId, websiteId]
      );
      const nextOrder = pagesRes.rows.length;
      const defaultSections: WebsiteSection[] =
        input?.sections && input.sections.length > 0
          ? validateWebsiteSections(input.sections)
          : [
              {
                id: `${slug}-hero`,
                type: 'hero',
                visible: true,
                title,
                subtitle: `Learn more about ${website.name}.`,
              },
              {
                id: `${slug}-about`,
                type: 'about',
                visible: true,
                title: `${title} Overview`,
                body: 'Edit this section to add details for your visitors.',
              },
            ];

      await tx.execute(
        `INSERT INTO website_pages (
          id, website_id, organization_id, title, slug, is_home, show_in_nav, page_order,
          seo_title, seo_description, og_image_url, sections_json, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
        [
          pageId,
          websiteId,
          organizationId,
          title,
          slug,
          false,
          input?.showInNav !== false,
          nextOrder,
          sanitizeWebsiteText(input?.seoTitle || `${title} — ${website.name}`, 140),
          sanitizeWebsiteText(input?.seoDescription || '', 320) || null,
          input?.ogImageUrl || null,
          JSON.stringify(defaultSections),
          now,
          now,
        ]
      );
    });

    const row = await db.getOne('SELECT * FROM website_pages WHERE id = $1', [pageId]);
    return mapPageRow(row);
  }

  static async updatePage(
    organizationId: string,
    websiteId: string,
    pageId: string,
    patch: {
      title?: string;
      slug?: string;
      showInNav?: boolean;
      pageOrder?: number;
      seoTitle?: string;
      seoDescription?: string;
      ogImageUrl?: string | null;
      sections?: WebsiteSection[];
    }
  ): Promise<WebsitePageRecord | null> {
    const existing = await db.getOne(
      'SELECT * FROM website_pages WHERE id = $1 AND website_id = $2 AND organization_id = $3',
      [pageId, websiteId, organizationId]
    );
    if (!existing) return null;

    const current = mapPageRow(existing);
    const nextTitle = patch.title !== undefined ? sanitizeWebsiteText(patch.title, 120) || current.title : current.title;
    let nextSlug = current.slug;
    if (patch.slug !== undefined && !current.isHome) {
      const cand = normalizePageSlug(patch.slug, false);
      if (!cand) throw new Error('Invalid page slug.');
      if (cand !== current.slug) {
        const dup = await db.getOne(
          'SELECT id FROM website_pages WHERE website_id = $1 AND slug = $2',
          [websiteId, cand]
        );
        if (dup && dup.id !== pageId) {
          throw createConflictError('A page with this slug already exists on this website.');
        }
        nextSlug = cand;
      }
    }

    const nextSections = patch.sections !== undefined ? validateWebsiteSections(patch.sections) : current.sections;
    const now = new Date().toISOString();

    await db.execute(
      `UPDATE website_pages
       SET title = $1,
           slug = $2,
           show_in_nav = $3,
           page_order = $4,
           seo_title = $5,
           seo_description = $6,
           og_image_url = $7,
           sections_json = $8,
           updated_at = $9
       WHERE id = $10 AND organization_id = $11`,
      [
        nextTitle,
        nextSlug,
        patch.showInNav !== undefined ? Boolean(patch.showInNav) : current.showInNav,
        patch.pageOrder !== undefined ? Number(patch.pageOrder) : current.pageOrder,
        patch.seoTitle !== undefined ? sanitizeWebsiteText(patch.seoTitle, 140) || null : current.seoTitle,
        patch.seoDescription !== undefined
          ? sanitizeWebsiteText(patch.seoDescription, 320) || null
          : current.seoDescription,
        patch.ogImageUrl !== undefined ? patch.ogImageUrl : current.ogImageUrl,
        JSON.stringify(nextSections),
        now,
        pageId,
        organizationId,
      ]
    );

    if (current.isHome) {
      const site = await this.getWebsiteById(organizationId, websiteId);
      if (site?.generatedSiteData) {
        const nextSiteData: GeneratedWebsiteData = {
          ...site.generatedSiteData,
          sections: nextSections,
          seo: {
            ...site.generatedSiteData.seo,
            title:
              (patch.seoTitle !== undefined ? sanitizeWebsiteText(patch.seoTitle, 140) : current.seoTitle) ||
              site.generatedSiteData.seo.title,
            description:
              (patch.seoDescription !== undefined
                ? sanitizeWebsiteText(patch.seoDescription, 320)
                : current.seoDescription) || site.generatedSiteData.seo.description,
          },
        };
        await db.execute(
          'UPDATE websites SET generated_site_data = $1, version = COALESCE(version, 1) + 1, updated_at = $2 WHERE id = $3 AND organization_id = $4',
          [JSON.stringify(nextSiteData), now, websiteId, organizationId]
        );
      }
    }

    const updated = await db.getOne('SELECT * FROM website_pages WHERE id = $1', [pageId]);
    return updated ? mapPageRow(updated) : null;
  }

  static async deletePage(organizationId: string, websiteId: string, pageId: string): Promise<boolean> {
    const existing = await db.getOne(
      'SELECT id, is_home FROM website_pages WHERE id = $1 AND website_id = $2 AND organization_id = $3',
      [pageId, websiteId, organizationId]
    );
    if (!existing) return false;
    if (existing.is_home) {
      throw new Error('Cannot delete the homepage. Set another page as home first.');
    }
    const count = await db.execute(
      'DELETE FROM website_pages WHERE id = $1 AND website_id = $2 AND organization_id = $3',
      [pageId, websiteId, organizationId]
    );
    return count > 0;
  }

  static async setHomePage(organizationId: string, websiteId: string, pageId: string): Promise<WebsitePageRecord[]> {
    const target = await db.getOne(
      'SELECT * FROM website_pages WHERE id = $1 AND website_id = $2 AND organization_id = $3',
      [pageId, websiteId, organizationId]
    );
    if (!target) {
      const err: any = new Error('Page not found.');
      err.statusCode = 404;
      throw err;
    }

    const now = new Date().toISOString();
    const pages = await this.listPages(organizationId, websiteId);
    for (const p of pages) {
      if (p.id === pageId) {
        await db.execute('UPDATE website_pages SET is_home = TRUE, slug = $1, updated_at = $2 WHERE id = $3', [
          '/',
          now,
          p.id,
        ]);
      } else if (p.isHome) {
        const demotedSlug = normalizePageSlug(p.title || `page-${p.pageOrder}`, false) || `page-${p.pageOrder}`;
        await db.execute('UPDATE website_pages SET is_home = FALSE, slug = $1, updated_at = $2 WHERE id = $3', [
          demotedSlug,
          now,
          p.id,
        ]);
      }
    }
    return this.listPages(organizationId, websiteId);
  }

  // ─── Revision History & Immutable Snapshots (Phase 3 + 5A) ───────────────

  private static async buildSnapshot(organizationId: string, websiteId: string): Promise<PublishedWebsiteSnapshot> {
    const website = await this.getWebsiteById(organizationId, websiteId);
    if (!website || !website.generatedSiteData) {
      throw new Error('Website must have generated content before creating a revision or publishing.');
    }
    const org = await db.getOne<{ slug: string }>('SELECT slug FROM organizations WHERE id = $1', [organizationId]);
    const entitlements = await WebsiteEntitlementService.getEntitlements(organizationId);
    let pages = await this.listPages(organizationId, websiteId);
    if (pages.length === 0) {
      const home = await this.ensureHomePageFromSiteData(organizationId, websiteId, website.generatedSiteData);
      pages = [home];
    }

    const domains = await WebsiteDomainService.listDomains(organizationId, websiteId);
    const verifiedCustomDomains = domains.filter(
      (d) =>
        d.domainType === 'CUSTOM' &&
        (d.verificationStatus === 'VERIFIED' ||
          d.verificationStatus === 'TLS_PROVISIONING' ||
          d.verificationStatus === 'ACTIVE')
    );
    const primaryCustom =
      verifiedCustomDomains.find((d) => d.isPrimary) || verifiedCustomDomains[0] || null;
    const primaryDomain = primaryCustom ? primaryCustom.domain : null;
    const canonicalBaseUrl = primaryDomain
      ? `https://${primaryDomain}`
      : `https://${website.slug}.onceclic.com`;

    return {
      websiteId: website.id,
      organizationId: website.organizationId,
      organizationSlug: org?.slug,
      name: website.name,
      slug: website.slug,
      primaryDomain,
      canonicalBaseUrl,
      receptionistEnabled: website.receptionistEnabled,
      showBranding: !entitlements.removeBrandingAllowed,
      themeConfig: website.themeConfig,
      siteData: website.generatedSiteData,
      pages: pages.map((p) => ({
        id: p.id,
        title: p.title,
        slug: p.slug,
        isHome: p.isHome,
        showInNav: p.showInNav,
        pageOrder: p.pageOrder,
        seoTitle: p.seoTitle,
        seoDescription: p.seoDescription,
        ogImageUrl: p.ogImageUrl,
        sections: p.sections,
      })),
      publishedAt: new Date().toISOString(),
    };
  }

  static async listRevisions(organizationId: string, websiteId: string): Promise<WebsiteRevisionRecord[]> {
    const res = await db.query(
      'SELECT * FROM website_revisions WHERE organization_id = $1 AND website_id = $2 ORDER BY revision_number DESC LIMIT 30',
      [organizationId, websiteId]
    );
    return res.rows.map(mapRevisionRow);
  }

  static async createRevision(
    organizationId: string,
    websiteId: string,
    kind: WebsiteRevisionKind = 'MANUAL',
    userId?: string
  ): Promise<WebsiteRevisionRecord> {
    const snapshot = await this.buildSnapshot(organizationId, websiteId);
    const existing = await this.listRevisions(organizationId, websiteId);
    const nextNum = existing.length > 0 ? Math.max(...existing.map((r) => r.revisionNumber)) + 1 : 1;
    const revId = `wrev_${uuidv4().replace(/-/g, '').slice(0, 20)}`;
    const now = new Date().toISOString();

    await db.execute(
      `INSERT INTO website_revisions (
        id, website_id, organization_id, revision_number, kind, snapshot_json, created_by, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [revId, websiteId, organizationId, nextNum, kind, JSON.stringify(snapshot), userId || null, now]
    );

    const row = await db.getOne('SELECT * FROM website_revisions WHERE id = $1', [revId]);
    return mapRevisionRow(row);
  }

  static async restoreRevision(
    organizationId: string,
    websiteId: string,
    revisionId: string,
    userId?: string
  ): Promise<WebsiteRecord> {
    const revRow = await db.getOne(
      'SELECT * FROM website_revisions WHERE id = $1 AND website_id = $2 AND organization_id = $3',
      [revisionId, websiteId, organizationId]
    );
    if (!revRow) {
      const err: any = new Error('Revision not found.');
      err.statusCode = 404;
      throw err;
    }

    const rev = mapRevisionRow(revRow);
    const snap = rev.snapshot;
    const now = new Date().toISOString();
    const current = await this.getWebsiteById(organizationId, websiteId);
    const nextVersion = (current?.version || 1) + 1;

    await db.execute(
      `UPDATE websites
       SET name = $1,
           theme_config = $2,
           generated_site_data = $3,
           receptionist_enabled = $4,
           version = $5,
           updated_at = $6
       WHERE id = $7 AND organization_id = $8`,
      [
        snap.name,
        JSON.stringify(snap.themeConfig),
        JSON.stringify(snap.siteData),
        snap.receptionistEnabled,
        nextVersion,
        now,
        websiteId,
        organizationId,
      ]
    );

    if (snap.pages && snap.pages.length > 0) {
      await db.execute('DELETE FROM website_pages WHERE website_id = $1 AND organization_id = $2', [
        websiteId,
        organizationId,
      ]);
      for (const p of snap.pages) {
        const pid = `wpg_${uuidv4().replace(/-/g, '').slice(0, 20)}`;
        await db.execute(
          `INSERT INTO website_pages (
            id, website_id, organization_id, title, slug, is_home, show_in_nav, page_order,
            seo_title, seo_description, og_image_url, sections_json, created_at, updated_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
          [
            pid,
            websiteId,
            organizationId,
            p.title,
            p.slug,
            p.isHome,
            p.showInNav,
            p.pageOrder,
            p.seoTitle,
            p.seoDescription,
            p.ogImageUrl,
            JSON.stringify(p.sections),
            now,
            now,
          ]
        );
      }
    }

    // Restoration creates a new revision instead of destroying history
    await this.createRevision(organizationId, websiteId, 'RESTORED', userId);
    const updated = await this.getWebsiteById(organizationId, websiteId);
    if (!updated) throw new Error('Website not found after restore.');
    return updated;
  }

  // ─── Subdomain Publishing & Unpublishing (Phase 5A) ───────────────────────

  static async publishWebsite(
    organizationId: string,
    websiteId: string,
    userId?: string
  ): Promise<{ website: WebsiteRecord; revision: WebsiteRevisionRecord }> {
    const existing = await this.getWebsiteById(organizationId, websiteId);
    if (!existing) {
      const err: any = new Error('Website not found.');
      err.statusCode = 404;
      throw err;
    }
    if (isReservedWebsiteSlug(existing.slug)) {
      throw new Error(`Cannot publish reserved subdomain "${existing.slug}".`);
    }

    const revision = await this.createRevision(organizationId, websiteId, 'PUBLISHED', userId);
    const subdomain = await WebsiteDomainService.upsertSubdomain(organizationId, websiteId, existing.slug);
    const publishedUrl = `https://${subdomain.domain}`;
    const now = new Date().toISOString();

    await db.execute(
      `UPDATE websites
       SET status = $1,
           published_revision_id = $2,
           published_at = $3,
           published_url = $4,
           updated_at = $5
       WHERE id = $6 AND organization_id = $7`,
      ['PUBLISHED', revision.id, now, publishedUrl, now, websiteId, organizationId]
    );

    const updated = await this.getWebsiteById(organizationId, websiteId);
    if (!updated) throw new Error('Failed to load published website.');
    return { website: updated, revision };
  }

  static async unpublishWebsite(organizationId: string, websiteId: string): Promise<WebsiteRecord | null> {
    const existing = await this.getWebsiteById(organizationId, websiteId);
    if (!existing) return null;
    const now = new Date().toISOString();
    await db.execute(
      `UPDATE websites
       SET status = $1,
           published_revision_id = NULL,
           updated_at = $2
       WHERE id = $3 AND organization_id = $4`,
      ['DRAFT', now, websiteId, organizationId]
    );
    return this.getWebsiteById(organizationId, websiteId);
  }

  /**
   * Public server-side resolution for published sites ONLY.
   * Resolves requested hostname or subdomain slug -> published snapshot.
   * Never exposes draft data or trusts browser-supplied organizationId.
   */
  static async getPublishedSnapshot(params: { slug?: string; host?: string }): Promise<PublishedWebsiteSnapshot | null> {
    let websiteRow: any = null;

    if (params.host) {
      const normalizedHost = normalizeDomainHostname(params.host);
      if (normalizedHost) {
        if (normalizedHost.endsWith('.onceclic.com')) {
          const sub = normalizedHost.replace(/\.onceclic\.com$/, '');
          if (sub && !isReservedWebsiteSlug(sub)) {
            websiteRow = await db.getOne(
              'SELECT * FROM websites WHERE slug = $1 AND status = $2',
              [sub, 'PUBLISHED']
            );
          }
        } else {
          const dom = await db.getOne<{ website_id: string; verification_status: string }>(
            'SELECT website_id, verification_status FROM website_domains WHERE domain = $1',
            [normalizedHost]
          );
          if (
            dom &&
            (dom.verification_status === 'VERIFIED' ||
              dom.verification_status === 'TLS_PROVISIONING' ||
              dom.verification_status === 'ACTIVE')
          ) {
            websiteRow = await db.getOne('SELECT * FROM websites WHERE id = $1 AND status = $2', [
              dom.website_id,
              'PUBLISHED',
            ]);
          }
        }
      }
    } else if (params.slug) {
      const cleanSlug = normalizeWebsiteSlug(params.slug);
      if (cleanSlug && !isReservedWebsiteSlug(cleanSlug)) {
        websiteRow = await db.getOne('SELECT * FROM websites WHERE slug = $1 AND status = $2', [
          cleanSlug,
          'PUBLISHED',
        ]);
      }
    }

    if (!websiteRow || !websiteRow.published_revision_id) {
      return null;
    }

    const revRow = await db.getOne(
      'SELECT * FROM website_revisions WHERE id = $1 AND website_id = $2',
      [websiteRow.published_revision_id, websiteRow.id]
    );
    if (!revRow) return null;

    const snapshot = mapRevisionRow(revRow).snapshot;
    const domains = await WebsiteDomainService.listDomains(websiteRow.organization_id, websiteRow.id);
    const verifiedCustomDomains = domains.filter(
      (d) =>
        d.domainType === 'CUSTOM' &&
        (d.verificationStatus === 'VERIFIED' ||
          d.verificationStatus === 'TLS_PROVISIONING' ||
          d.verificationStatus === 'ACTIVE')
    );
    const primaryCustom =
      verifiedCustomDomains.find((d) => d.isPrimary) || verifiedCustomDomains[0] || null;
    const primaryDomain = primaryCustom ? primaryCustom.domain : null;
    const canonicalBaseUrl = primaryDomain
      ? `https://${primaryDomain}`
      : `https://${snapshot.slug}.onceclic.com`;

    return {
      ...snapshot,
      primaryDomain,
      canonicalBaseUrl,
    };
  }
}
