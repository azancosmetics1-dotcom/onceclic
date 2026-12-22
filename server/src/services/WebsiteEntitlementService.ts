import { v4 as uuidv4 } from 'uuid';
import { db } from '../db';
import {
  ProductFamily,
  WEBSITE_PLAN_ENTITLEMENTS,
  WebsitePlanEntitlements,
  WebsitePlanTier,
  WebsiteUsageSummary,
} from '@onceclic/shared';

function createForbiddenOrQuotaError(message: string, statusCode = 403): Error & { statusCode: number } {
  const err: any = new Error(message);
  err.statusCode = statusCode;
  return err;
}

export class WebsiteEntitlementService {
  static async getEntitlements(
    organizationId: string,
    executor: Pick<typeof db, 'getOne'> = db
  ): Promise<WebsitePlanEntitlements> {
    // 1. Check authoritative unified subscription first when active
    try {
      const sub = await executor.getOne<{ status: string; plan_tier: string | null }>(
        'SELECT status, plan_tier FROM subscriptions WHERE organization_id = $1',
        [organizationId]
      );
      const status = String(sub?.status || '').toUpperCase();
      const subTier = String(sub?.plan_tier || '').toUpperCase();
      if (
        (status === 'ACTIVE' || status === 'PAST_DUE') &&
        (subTier === 'STARTER' || subTier === 'PRO' || subTier === 'BUSINESS')
      ) {
        return WEBSITE_PLAN_ENTITLEMENTS[subTier as WebsitePlanTier];
      }
    } catch {
      // Fallback safely if subscriptions table is absent in isolated unit tests
    }

    // 2. Check explicit website_entitlements override (for legacy/admin/billing sync)
    const row = await executor.getOne<{ product_family: string; website_tier: string }>(
      'SELECT product_family, website_tier FROM website_entitlements WHERE organization_id = $1',
      [organizationId]
    );
    const tier = (row?.website_tier as WebsitePlanTier) || 'FREE';
    const base = WEBSITE_PLAN_ENTITLEMENTS[tier] || WEBSITE_PLAN_ENTITLEMENTS.FREE;
    if (row?.product_family) {
      return { ...base, productFamily: row.product_family as ProductFamily };
    }
    return base;
  }

  static async setOrganizationEntitlement(
    organizationId: string,
    websiteTier: WebsitePlanTier,
    productFamily?: ProductFamily
  ): Promise<WebsitePlanEntitlements> {
    const base = WEBSITE_PLAN_ENTITLEMENTS[websiteTier];
    const family = productFamily || base.productFamily;
    const existing = await db.getOne<{ id: string }>(
      'SELECT id FROM website_entitlements WHERE organization_id = $1',
      [organizationId]
    );
    const now = new Date().toISOString();
    if (existing) {
      await db.execute(
        'UPDATE website_entitlements SET product_family = $1, website_tier = $2, updated_at = $3 WHERE organization_id = $4',
        [family, websiteTier, now, organizationId]
      );
    } else {
      await db.execute(
        'INSERT INTO website_entitlements (id, organization_id, product_family, website_tier, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6)',
        [`went_${uuidv4().replace(/-/g, '').slice(0, 18)}`, organizationId, family, websiteTier, now, now]
      );
    }
    return this.getEntitlements(organizationId);
  }

  static async findOrganizationByCreemBilling(params: {
    creemSubscriptionId?: string | null;
    creemCustomerId?: string | null;
  }): Promise<string | null> {
    if (params.creemSubscriptionId) {
      const bySub = await db.getOne<{ organization_id: string }>(
        'SELECT organization_id FROM website_entitlements WHERE creem_subscription_id = $1 LIMIT 1',
        [params.creemSubscriptionId]
      );
      if (bySub?.organization_id) return bySub.organization_id;
    }
    if (params.creemCustomerId) {
      const byCust = await db.getOne<{ organization_id: string }>(
        'SELECT organization_id FROM website_entitlements WHERE creem_customer_id = $1 LIMIT 1',
        [params.creemCustomerId]
      );
      if (byCust?.organization_id) return byCust.organization_id;
    }
    return null;
  }

  static async syncFromBillingWebhook(params: {
    organizationId: string;
    websiteTier: WebsitePlanTier;
    productFamily: ProductFamily;
    billingStatus: 'ACTIVE' | 'SCHEDULED_CANCEL' | 'CANCELED' | 'PAST_DUE' | 'EXPIRED' | 'FREE';
    creemCustomerId?: string | null;
    creemSubscriptionId?: string | null;
    creemProductId?: string | null;
    cancelAtPeriodEnd?: boolean;
    currentPeriodEnd?: string | null;
    occurredAt?: string | null;
  }): Promise<{ applied: boolean; reason?: string; entitlements?: WebsitePlanEntitlements }> {
    const existing = await db.getOne<{
      id: string;
      billing_status: string;
      updated_at: string;
    }>('SELECT id, billing_status, updated_at FROM website_entitlements WHERE organization_id = $1', [
      params.organizationId,
    ]);

    // Out-of-order guard: do not reactivate if already CANCELED/EXPIRED by a newer event
    if (
      existing &&
      (existing.billing_status === 'CANCELED' || existing.billing_status === 'EXPIRED') &&
      params.billingStatus === 'ACTIVE' &&
      params.occurredAt &&
      existing.updated_at
    ) {
      const eventTs = new Date(params.occurredAt).getTime();
      const updatedTs = new Date(existing.updated_at).getTime();
      if (!isNaN(eventTs) && !isNaN(updatedTs) && eventTs < updatedTs) {
        return { applied: false, reason: 'Ignored out-of-order activation after cancellation/expiration' };
      }
    }

    const now = new Date().toISOString();
    if (existing) {
      await db.execute(
        `UPDATE website_entitlements
         SET product_family = $1,
             website_tier = $2,
             billing_status = $3,
             creem_customer_id = COALESCE($4, creem_customer_id),
             creem_subscription_id = COALESCE($5, creem_subscription_id),
             creem_product_id = COALESCE($6, creem_product_id),
             cancel_at_period_end = $7,
             current_period_end = COALESCE($8, current_period_end),
             updated_at = $9
         WHERE organization_id = $10`,
        [
          params.productFamily,
          params.websiteTier,
          params.billingStatus,
          params.creemCustomerId || null,
          params.creemSubscriptionId || null,
          params.creemProductId || null,
          Boolean(params.cancelAtPeriodEnd),
          params.currentPeriodEnd || null,
          now,
          params.organizationId,
        ]
      );
    } else {
      await db.execute(
        `INSERT INTO website_entitlements (
          id, organization_id, product_family, website_tier, billing_status,
          creem_customer_id, creem_subscription_id, creem_product_id,
          cancel_at_period_end, current_period_end, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [
          `went_${uuidv4().replace(/-/g, '').slice(0, 18)}`,
          params.organizationId,
          params.productFamily,
          params.websiteTier,
          params.billingStatus,
          params.creemCustomerId || null,
          params.creemSubscriptionId || null,
          params.creemProductId || null,
          Boolean(params.cancelAtPeriodEnd),
          params.currentPeriodEnd || null,
          now,
          now,
        ]
      );
    }

    return { applied: true, entitlements: await this.getEntitlements(params.organizationId) };
  }

  static async getUsageSummary(
    organizationId: string,
    executor: Pick<typeof db, 'query' | 'getOne'> = db
  ): Promise<WebsiteUsageSummary> {
    const entitlements = await this.getEntitlements(organizationId, executor);
    const [sitesRes, pagesRes, jobsRes, assetsRes, domainsRes] = await Promise.all([
      executor.query('SELECT id FROM websites WHERE organization_id = $1', [organizationId]),
      executor.query('SELECT id FROM website_pages WHERE organization_id = $1', [organizationId]),
      executor.query<{ created_at: string; status: string }>(
        'SELECT created_at, status FROM website_generation_jobs WHERE organization_id = $1',
        [organizationId]
      ),
      executor.query<{ size_bytes: number }>('SELECT size_bytes FROM website_assets WHERE organization_id = $1', [
        organizationId,
      ]),
      executor.query<{ domain_type: string; verification_status: string }>(
        'SELECT domain_type, verification_status FROM website_domains WHERE organization_id = $1',
        [organizationId]
      ),
    ]);

    const now = Date.now();
    const dayCutoff = now - 24 * 60 * 60 * 1000;
    const monthCutoff = now - 30 * 24 * 60 * 60 * 1000;

    const nonFailedJobs = jobsRes.rows.filter((j) => j.status !== 'FAILED');
    const dailyGenerations = nonFailedJobs.filter((j) => new Date(j.created_at).getTime() >= dayCutoff).length;
    const monthlyGenerations = nonFailedJobs.filter((j) => new Date(j.created_at).getTime() >= monthCutoff).length;
    const storageBytes = assetsRes.rows.reduce((sum, a) => sum + Number(a.size_bytes || 0), 0);
    const customDomains = domainsRes.rows.filter(
      (d) => d.domain_type === 'CUSTOM' && d.verification_status !== 'REMOVED'
    ).length;

    return {
      entitlements,
      usage: {
        websites: sitesRes.rows.length,
        totalPages: pagesRes.rows.length,
        dailyGenerations,
        monthlyGenerations,
        storageBytes,
        customDomains,
      },
    };
  }

  static async assertCanCreateWebsite(
    organizationId: string,
    executor: Pick<typeof db, 'query' | 'getOne'> = db
  ): Promise<WebsitePlanEntitlements> {
    const summary = await this.getUsageSummary(organizationId, executor);
    if (summary.usage.websites >= summary.entitlements.maxWebsites) {
      throw createForbiddenOrQuotaError(
        `Your current plan (${summary.entitlements.tier}) allows up to ${summary.entitlements.maxWebsites} website(s). Upgrade to create more.`
      );
    }
    return summary.entitlements;
  }

  static async assertCanCreatePage(
    organizationId: string,
    websiteId: string,
    executor: Pick<typeof db, 'query' | 'getOne'> = db
  ): Promise<WebsitePlanEntitlements> {
    const entitlements = await this.getEntitlements(organizationId, executor);
    const res = await executor.query(
      'SELECT id FROM website_pages WHERE organization_id = $1 AND website_id = $2',
      [organizationId, websiteId]
    );
    if (res.rows.length >= entitlements.maxPagesPerSite) {
      throw createForbiddenOrQuotaError(
        `Your current plan (${entitlements.tier}) allows up to ${entitlements.maxPagesPerSite} pages per website.`
      );
    }
    return entitlements;
  }

  static async assertCanUploadAsset(
    organizationId: string,
    incomingBytes: number,
    executor: Pick<typeof db, 'query' | 'getOne'> = db
  ): Promise<WebsitePlanEntitlements> {
    const summary = await this.getUsageSummary(organizationId, executor);
    if (incomingBytes > summary.entitlements.maxUploadBytes) {
      const mb = Math.round((summary.entitlements.maxUploadBytes / (1024 * 1024)) * 10) / 10;
      throw createForbiddenOrQuotaError(`File exceeds maximum single upload size (${mb} MB) for your plan.`, 400);
    }
    if (summary.usage.storageBytes + incomingBytes > summary.entitlements.maxStorageBytes) {
      throw createForbiddenOrQuotaError(
        `Media storage limit reached for your current plan (${summary.entitlements.tier}). Delete unused assets or upgrade.`,
        403
      );
    }
    return summary.entitlements;
  }

  static async assertCanAddCustomDomain(
    organizationId: string,
    executor: Pick<typeof db, 'query' | 'getOne'> = db
  ): Promise<WebsitePlanEntitlements> {
    const summary = await this.getUsageSummary(organizationId, executor);
    if (!summary.entitlements.customDomainAllowed || summary.entitlements.maxCustomDomains <= 0) {
      throw createForbiddenOrQuotaError(
        'Custom domains require a Starter, Pro, or Business plan. The Free plan includes a free onceclic.com subdomain.'
      );
    }
    if (summary.usage.customDomains >= summary.entitlements.maxCustomDomains) {
      throw createForbiddenOrQuotaError(
        `Your current plan (${summary.entitlements.tier}) allows up to ${summary.entitlements.maxCustomDomains} custom domain(s). Upgrade to connect more.`
      );
    }
    return summary.entitlements;
  }
}
