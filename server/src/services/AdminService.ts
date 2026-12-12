import { AdminTrialRecord, AdminTrialStatus, SubscriptionStatus } from '@onceclic/shared';
import { db } from '../db';
import { config } from '../config';
import { normalizeEmail } from '../utils/emailNormalizer';

const toIsoOrNull = (value: any): string | null => {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const parsed = new Date(value);
  return isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
};

export interface AdminTrialsSummary {
  total: number;
  active: number;
  consumed: number;
  expired: number;
  converted: number;
}

export class AdminService {
  /**
   * Retrieve persisted customer free-trial registrations and voice-minute consumption
   * for authorized platform administrators. Never exposes password hashes or tokens.
   */
  static async listTrialAccounts(filters?: {
    status?: string;
    search?: string;
  }): Promise<{ trials: AdminTrialRecord[]; summary: AdminTrialsSummary }> {
    const trialAllowanceMinutes = config.voice.planLimits.TRIAL || 199;

    const [usersRes, membershipsRes, orgsRes, subsRes, redemptionsRes, callsRes] = await Promise.all([
      db.query<{
        id: string;
        email: string;
        full_name?: string;
        is_email_verified?: boolean;
        created_at: any;
      }>('SELECT id, email, full_name, is_email_verified, created_at FROM users'),
      db.query<{
        user_id: string;
        organization_id: string;
        role: string;
        created_at: any;
      }>('SELECT user_id, organization_id, role, created_at FROM organization_memberships'),
      db.query<{
        id: string;
        name: string;
        slug: string;
        business_type?: string;
        created_at: any;
      }>('SELECT id, name, slug, business_type, created_at FROM organizations'),
      db.query<{
        organization_id: string;
        status: string;
        trial_started_at?: any;
        trial_ends_at?: any;
        paddle_subscription_id?: string;
      }>('SELECT organization_id, status, trial_started_at, trial_ends_at, paddle_subscription_id FROM subscriptions'),
      db.query<{
        id: string;
        normalized_email: string;
        user_id: string;
        organization_id: string;
        trial_started_at: any;
        trial_ends_at: any;
        created_at: any;
      }>(
        'SELECT id, normalized_email, user_id, organization_id, trial_started_at, trial_ends_at, created_at FROM trial_redemptions'
      ),
      db.query<{
        organization_id: string;
        duration_seconds?: any;
        duration_minutes?: any;
        counted_for_limit?: boolean;
      }>('SELECT organization_id, duration_seconds, duration_minutes, counted_for_limit FROM voice_call_records'),
    ]);

    const userById = new Map<string, any>();
    for (const u of usersRes.rows) {
      userById.set(u.id, u);
    }

    const orgById = new Map<string, any>();
    for (const o of orgsRes.rows) {
      orgById.set(o.id, o);
    }

    const subByOrgId = new Map<string, any>();
    for (const s of subsRes.rows) {
      subByOrgId.set(s.organization_id, s);
    }

    const ownerMembershipByOrgId = new Map<string, any>();
    for (const m of membershipsRes.rows) {
      if (m.role === 'OWNER' || !ownerMembershipByOrgId.has(m.organization_id)) {
        ownerMembershipByOrgId.set(m.organization_id, m);
      }
    }

    const usedMinutesByOrgId = new Map<string, number>();
    for (const c of callsRes.rows) {
      if (c.counted_for_limit === false) continue;
      const minsRaw =
        c.duration_minutes !== undefined && c.duration_minutes !== null
          ? parseFloat(String(c.duration_minutes))
          : (parseFloat(String(c.duration_seconds || 0)) || 0) / 60;
      const validMins = !isNaN(minsRaw) && minsRaw > 0 ? minsRaw : 0;
      usedMinutesByOrgId.set(
        c.organization_id,
        (usedMinutesByOrgId.get(c.organization_id) || 0) + validMins
      );
    }

    const recordsByKey = new Map<string, AdminTrialRecord>();
    const nowMs = Date.now();

    const buildRecord = (params: {
      userId: string;
      organizationId: string;
      email: string;
      orgName: string;
      signupDate: any;
      trialStartedAt: any;
      trialEndsAt: any;
      sub?: any;
    }): AdminTrialRecord => {
      const usedRaw = params.organizationId ? usedMinutesByOrgId.get(params.organizationId) || 0 : 0;
      const trialMinutesUsed = Math.round(usedRaw * 100) / 100;
      const trialMinutesRemaining = Math.max(
        0,
        Math.round((trialAllowanceMinutes - trialMinutesUsed) * 100) / 100
      );

      const startIso = toIsoOrNull(params.trialStartedAt);
      const endIso = toIsoOrNull(params.trialEndsAt);
      const endMs = endIso ? new Date(endIso).getTime() : NaN;
      const subStatusUpper = String(params.sub?.status || '').toUpperCase();

      let trialStatus: AdminTrialStatus = 'ACTIVE';
      if (subStatusUpper === SubscriptionStatus.ACTIVE || Boolean(params.sub?.paddle_subscription_id)) {
        trialStatus = 'CONVERTED';
      } else if (trialMinutesRemaining <= 0) {
        trialStatus = 'CONSUMED';
      } else if (
        subStatusUpper === SubscriptionStatus.EXPIRED ||
        subStatusUpper === SubscriptionStatus.CANCELED ||
        (!isNaN(endMs) && endMs <= nowMs)
      ) {
        trialStatus = 'EXPIRED';
      }

      return {
        userId: params.userId,
        email: params.email,
        organizationId: params.organizationId,
        organizationName: params.orgName,
        signupDate: toIsoOrNull(params.signupDate) || new Date(0).toISOString(),
        trialStartDate: startIso,
        trialExpiryDate: endIso,
        trialStatus,
        trialMinutesUsed,
        trialMinutesRemaining,
        trialAllowanceMinutes,
      };
    };

    // 1. All permanent trial_redemptions (covers active, expired, consumed, converted, and deleted orgs)
    for (const r of redemptionsRes.rows) {
      const user = userById.get(r.user_id);
      const org = orgById.get(r.organization_id);
      const sub = subByOrgId.get(r.organization_id);
      const email = user?.email || r.normalized_email;
      const key = normalizeEmail(email) || r.id;

      recordsByKey.set(
        key,
        buildRecord({
          userId: r.user_id,
          organizationId: r.organization_id || '',
          email,
          orgName: org?.name || 'Organization Removed',
          signupDate: user?.created_at || r.created_at,
          trialStartedAt: r.trial_started_at || sub?.trial_started_at,
          trialEndsAt: r.trial_ends_at || sub?.trial_ends_at,
          sub,
        })
      );
    }

    // 2. Also capture any legacy TRIALING subscriptions not in trial_redemptions
    for (const s of subsRes.rows) {
      if (String(s.status || '').toUpperCase() !== SubscriptionStatus.TRIALING) continue;
      const org = orgById.get(s.organization_id);
      const membership = ownerMembershipByOrgId.get(s.organization_id);
      const user = membership ? userById.get(membership.user_id) : undefined;
      if (!user?.email) continue;

      const key = normalizeEmail(user.email);
      if (recordsByKey.has(key)) continue;

      recordsByKey.set(
        key,
        buildRecord({
          userId: user.id,
          organizationId: s.organization_id,
          email: user.email,
          orgName: org?.name || 'My Business',
          signupDate: user.created_at || org?.created_at,
          trialStartedAt: s.trial_started_at,
          trialEndsAt: s.trial_ends_at,
          sub: s,
        })
      );
    }

    let trials = Array.from(recordsByKey.values());

    if (filters?.status && filters.status !== 'ALL') {
      const wantedStatus = filters.status.toUpperCase();
      trials = trials.filter((r) => r.trialStatus === wantedStatus);
    }

    if (filters?.search && filters.search.trim()) {
      const q = filters.search.trim().toLowerCase();
      trials = trials.filter(
        (r) =>
          r.email.toLowerCase().includes(q) ||
          r.organizationName.toLowerCase().includes(q)
      );
    }

    trials.sort((a, b) => new Date(b.signupDate).getTime() - new Date(a.signupDate).getTime());

    const summary: AdminTrialsSummary = {
      total: trials.length,
      active: trials.filter((t) => t.trialStatus === 'ACTIVE').length,
      consumed: trials.filter((t) => t.trialStatus === 'CONSUMED').length,
      expired: trials.filter((t) => t.trialStatus === 'EXPIRED').length,
      converted: trials.filter((t) => t.trialStatus === 'CONVERTED').length,
    };

    return { trials, summary };
  }
}
