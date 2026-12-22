import { v4 as uuidv4 } from 'uuid';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import { db } from '../db';
import {
  DomainVerificationStatus,
  WebsiteDomainRecord,
  isValidCustomDomain,
  normalizeDomainHostname,
} from '@onceclic/shared';
import { WebsiteEntitlementService } from './WebsiteEntitlementService';

export interface DomainTlsProvider {
  readonly providerName: string;
  registerHostname(domain: string): Promise<{
    providerHostnameId: string | null;
    tlsStatus: 'PENDING' | 'PROVISIONING' | 'ACTIVE';
    verificationStatus: DomainVerificationStatus;
  }>;
  removeHostname(providerHostnameId: string): Promise<void>;
}

class ManualTlsProvider implements DomainTlsProvider {
  readonly providerName = 'manual';
  async registerHostname(_domain: string) {
    // External DNS/TLS provider not configured; never fabricate ACTIVE HTTPS
    return {
      providerHostnameId: null,
      tlsStatus: 'PROVISIONING' as const,
      verificationStatus: 'TLS_PROVISIONING' as const,
    };
  }
  async removeHostname() {}
}

class CloudflareForSaaSProvider implements DomainTlsProvider {
  readonly providerName = 'cloudflare_for_saas';
  constructor(private zoneId: string, private apiToken: string) {}

  async registerHostname(domain: string) {
    const res = await fetch(`https://api.cloudflare.com/client/v4/zones/${this.zoneId}/custom_hostnames`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        hostname: domain,
        ssl: { method: 'txt', type: 'dv' },
      }),
    });
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok || !json?.success) {
      throw new Error(json?.errors?.[0]?.message || `Cloudflare custom hostname error (${res.status})`);
    }
    const status = String(json?.result?.ssl?.status || '').toLowerCase();
    const isActive = status === 'active';
    return {
      providerHostnameId: json?.result?.id || null,
      tlsStatus: (isActive ? 'ACTIVE' : 'PROVISIONING') as 'ACTIVE' | 'PROVISIONING',
      verificationStatus: (isActive ? 'ACTIVE' : 'TLS_PROVISIONING') as DomainVerificationStatus,
    };
  }

  async removeHostname(providerHostnameId: string) {
    if (!providerHostnameId) return;
    await fetch(
      `https://api.cloudflare.com/client/v4/zones/${this.zoneId}/custom_hostnames/${providerHostnameId}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${this.apiToken}` },
      }
    ).catch(() => {});
  }
}

export function getDomainTlsProvider(): DomainTlsProvider {
  const zoneId = process.env.CLOUDFLARE_ZONE_ID?.trim();
  const apiToken = process.env.CLOUDFLARE_API_TOKEN?.trim();
  if (zoneId && apiToken) {
    return new CloudflareForSaaSProvider(zoneId, apiToken);
  }
  return new ManualTlsProvider();
}

function mapDomainRow(r: any): WebsiteDomainRecord {
  return {
    id: r.id,
    websiteId: r.website_id,
    organizationId: r.organization_id,
    domain: r.domain,
    domainType: r.domain_type,
    isPrimary: Boolean(r.is_primary),
    verificationStatus: r.verification_status as DomainVerificationStatus,
    tlsStatus: r.tls_status,
    verificationToken: r.verification_token,
    provider: r.provider,
    providerHostnameId: r.provider_hostname_id || null,
    lastError: r.last_error || null,
    verifiedAt: r.verified_at || null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export type TxtDnsResolver = (hostname: string) => Promise<string[][]>;

export class WebsiteDomainService {
  static async listDomains(organizationId: string, websiteId: string): Promise<WebsiteDomainRecord[]> {
    const res = await db.query(
      'SELECT * FROM website_domains WHERE organization_id = $1 AND website_id = $2 ORDER BY created_at ASC',
      [organizationId, websiteId]
    );
    return res.rows.map(mapDomainRow);
  }

  static async upsertSubdomain(organizationId: string, websiteId: string, slug: string): Promise<WebsiteDomainRecord> {
    const domain = `${slug.toLowerCase()}.onceclic.com`;
    const existing = await db.getOne(
      'SELECT * FROM website_domains WHERE website_id = $1 AND organization_id = $2 AND domain_type = $3',
      [websiteId, organizationId, 'SUBDOMAIN']
    );
    const now = new Date().toISOString();
    if (existing) {
      if (existing.domain !== domain) {
        await db.execute('UPDATE website_domains SET domain = $1, updated_at = $2 WHERE id = $3', [
          domain,
          now,
          existing.id,
        ]);
      }
      const refreshed = await db.getOne('SELECT * FROM website_domains WHERE id = $1', [existing.id]);
      return mapDomainRow(refreshed);
    }

    const id = `wdom_${uuidv4().replace(/-/g, '').slice(0, 20)}`;
    await db.execute(
      `INSERT INTO website_domains (
        id, website_id, organization_id, domain, domain_type, is_primary,
        verification_status, tls_status, verification_token, provider,
        provider_hostname_id, last_error, verified_at, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
      [
        id,
        websiteId,
        organizationId,
        domain,
        'SUBDOMAIN',
        true,
        'PENDING_VERIFICATION',
        'PENDING',
        `onceclic-subdomain=${slug}`,
        'onceclic_dns',
        null,
        null,
        null,
        now,
        now,
      ]
    );
    const created = await db.getOne('SELECT * FROM website_domains WHERE id = $1', [id]);
    return mapDomainRow(created);
  }

  static async addCustomDomain(
    organizationId: string,
    websiteId: string,
    rawDomain: string
  ): Promise<WebsiteDomainRecord> {
    const domain = normalizeDomainHostname(rawDomain);
    if (!isValidCustomDomain(domain)) {
      const err: any = new Error('Invalid custom domain hostname (e.g. www.yourbusiness.com).');
      err.statusCode = 400;
      throw err;
    }

    const id = `wdom_${uuidv4().replace(/-/g, '').slice(0, 20)}`;
    const verificationToken = `onceclic-verify=${crypto.randomBytes(16).toString('hex')}`;
    const now = new Date().toISOString();
    const providerName = getDomainTlsProvider().providerName;

    try {
      await db.withTransaction(async (tx) => {
        await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`website_entitlement:${organizationId}`]);
        await WebsiteEntitlementService.assertCanAddCustomDomain(organizationId, tx);

        const website = await tx.getOne('SELECT id FROM websites WHERE id = $1 AND organization_id = $2', [
          websiteId,
          organizationId,
        ]);
        if (!website) {
          const err: any = new Error('Website not found.');
          err.statusCode = 404;
          throw err;
        }

        const existingGlobal = await tx.getOne<{ id: string; organization_id: string }>(
          'SELECT id, organization_id FROM website_domains WHERE domain = $1',
          [domain]
        );
        if (existingGlobal) {
          const err: any = new Error('This domain is already connected to a website.');
          err.statusCode = 409;
          throw err;
        }

        await tx.execute(
          `INSERT INTO website_domains (
            id, website_id, organization_id, domain, domain_type, is_primary,
            verification_status, tls_status, verification_token, provider,
            provider_hostname_id, last_error, verified_at, created_at, updated_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
          [
            id,
            websiteId,
            organizationId,
            domain,
            'CUSTOM',
            false,
            'PENDING_VERIFICATION',
            'PENDING',
            verificationToken,
            providerName,
            null,
            null,
            null,
            now,
            now,
          ]
        );
      });
    } catch (err: any) {
      const code = err?.code;
      const msg = String(err?.message || '');
      if (
        code === '23505' ||
        msg.includes('website_domains_domain_key') ||
        (msg.includes('duplicate key') && msg.includes('domain'))
      ) {
        const conflict: any = new Error('This domain is already connected to a website.');
        conflict.statusCode = 409;
        throw conflict;
      }
      throw err;
    }

    const row = await db.getOne('SELECT * FROM website_domains WHERE id = $1 AND organization_id = $2', [
      id,
      organizationId,
    ]);
    return mapDomainRow(row);
  }

  static async verifyCustomDomain(
    organizationId: string,
    websiteId: string,
    domainId: string,
    txtResolver: TxtDnsResolver = (host) => dns.resolveTxt(host),
    tlsProvider: DomainTlsProvider = getDomainTlsProvider()
  ): Promise<WebsiteDomainRecord> {
    const row = await db.getOne(
      'SELECT * FROM website_domains WHERE id = $1 AND website_id = $2 AND organization_id = $3',
      [domainId, websiteId, organizationId]
    );
    if (!row) {
      const err: any = new Error('Domain record not found.');
      err.statusCode = 404;
      throw err;
    }

    // Anti-spoofing/replay check: ensure no other website currently holds verified/active status for this domain
    const conflictingActive = await db.getOne<{ id: string; website_id: string }>(
      `SELECT id, website_id FROM website_domains
       WHERE domain = $1 AND id != $2 AND verification_status IN ('VERIFIED', 'TLS_PROVISIONING', 'ACTIVE')
       LIMIT 1`,
      [row.domain, domainId]
    );
    if (conflictingActive) {
      const err: any = new Error('This domain is already verified on another website.');
      err.statusCode = 409;
      throw err;
    }

    const expectedToken = row.verification_token;
    const candidates = [`_onceclic-verify.${row.domain}`, row.domain];
    let matched = false;
    for (const host of candidates) {
      try {
        const records = await txtResolver(host);
        const flat = records.map((chunks) => chunks.join('').trim());
        if (flat.includes(expectedToken)) {
          matched = true;
          break;
        }
      } catch {
        // Continue trying fallback TXT host
      }
    }

    const now = new Date().toISOString();
    if (!matched) {
      await db.execute(
        'UPDATE website_domains SET verification_status = $1, last_error = $2, updated_at = $3 WHERE id = $4',
        [
          'PENDING_VERIFICATION',
          `TXT record "${expectedToken}" not found at _onceclic-verify.${row.domain}.`,
          now,
          domainId,
        ]
      );
      const updated = await db.getOne('SELECT * FROM website_domains WHERE id = $1', [domainId]);
      return mapDomainRow(updated);
    }

    try {
      const reg = await tlsProvider.registerHostname(row.domain);
      await db.execute(
        `UPDATE website_domains
         SET verification_status = $1,
             tls_status = $2,
             provider = $3,
             provider_hostname_id = $4,
             last_error = NULL,
             verified_at = $5,
             updated_at = $6
         WHERE id = $7`,
        [
          reg.verificationStatus,
          reg.tlsStatus,
          tlsProvider.providerName,
          reg.providerHostnameId,
          now,
          now,
          domainId,
        ]
      );
    } catch (err: any) {
      await db.execute(
        'UPDATE website_domains SET verification_status = $1, tls_status = $2, last_error = $3, verified_at = $4, updated_at = $5 WHERE id = $6',
        ['FAILED', 'FAILED', String(err?.message || 'TLS provisioning failed.').slice(0, 300), now, now, domainId]
      );
    }

    const finalRow = await db.getOne('SELECT * FROM website_domains WHERE id = $1', [domainId]);
    return mapDomainRow(finalRow);
  }

  static async setPrimaryDomain(
    organizationId: string,
    websiteId: string,
    domainId: string
  ): Promise<WebsiteDomainRecord[]> {
    const target = await db.getOne(
      'SELECT * FROM website_domains WHERE id = $1 AND website_id = $2 AND organization_id = $3',
      [domainId, websiteId, organizationId]
    );
    if (!target) {
      const err: any = new Error('Domain record not found.');
      err.statusCode = 404;
      throw err;
    }
    if (
      target.domain_type === 'CUSTOM' &&
      target.verification_status !== 'VERIFIED' &&
      target.verification_status !== 'TLS_PROVISIONING' &&
      target.verification_status !== 'ACTIVE'
    ) {
      const err: any = new Error('Verify domain ownership before setting it as primary.');
      err.statusCode = 400;
      throw err;
    }

    const now = new Date().toISOString();
    await db.execute(
      'UPDATE website_domains SET is_primary = FALSE, updated_at = $1 WHERE website_id = $2 AND organization_id = $3',
      [now, websiteId, organizationId]
    );
    await db.execute('UPDATE website_domains SET is_primary = TRUE, updated_at = $1 WHERE id = $2', [now, domainId]);
    return this.listDomains(organizationId, websiteId);
  }

  static async removeDomain(
    organizationId: string,
    websiteId: string,
    domainId: string,
    tlsProvider: DomainTlsProvider = getDomainTlsProvider()
  ): Promise<boolean> {
    const row = await db.getOne(
      'SELECT * FROM website_domains WHERE id = $1 AND website_id = $2 AND organization_id = $3',
      [domainId, websiteId, organizationId]
    );
    if (!row) return false;
    if (row.provider_hostname_id) {
      await tlsProvider.removeHostname(row.provider_hostname_id);
    }
    const count = await db.execute(
      'DELETE FROM website_domains WHERE id = $1 AND website_id = $2 AND organization_id = $3',
      [domainId, websiteId, organizationId]
    );
    return count > 0;
  }
}
