import { db } from '../db';
import { config } from '../config';
import { SubscriptionStatus, AuditAction } from '@onceclic/shared';
import { AuditService } from './AuditService';

export interface BudgetStatus {
  allowed: boolean;
  isExpired?: boolean;
  isExceeded?: boolean;
  plan: 'TRIAL' | 'PRO' | 'FREE' | 'INACTIVE';
  budgetUsd: number;
  spentUsd: number;
  remainingUsd: number;
  reason?: string;
}

export class AIBudgetService {
  /**
   * Calculate accumulated estimated AI cost for an organization
   */
  static async getOrganizationSpentUsd(organizationId: string): Promise<number> {
    const res = await db.query(
      `SELECT estimated_cost_usd FROM ai_usage_records WHERE organization_id = $1`,
      [organizationId]
    );

    let total = 0;
    for (const row of res.rows) {
      const cost = parseFloat(row.estimated_cost_usd ?? row.estimatedCostUsd ?? 0);
      if (!isNaN(cost)) {
        total += cost;
      }
    }
    return Math.round(total * 1000000) / 1000000;
  }

  /**
   * Check budget availability and subscription status server-side
   */
  static async checkBudget(organizationId: string, referenceTime: Date = new Date()): Promise<BudgetStatus> {
    let sub = await db.getOne<{
      id: string;
      status: string;
      plan_tier?: string;
      trial_ends_at: string;
      trialEndsAt?: string;
    }>(
      `SELECT id, status, plan_tier, trial_ends_at, trial_ends_at as "trialEndsAt" FROM subscriptions WHERE organization_id = $1`,
      [organizationId]
    );

    if (!sub) {
      const org = await db.getOne('SELECT id FROM organizations WHERE id = $1 AND is_active = TRUE', [organizationId]);
      if (org) {
        try {
          const { CreemBillingService } = await import('./CreemBillingService');
          const createdSub = await CreemBillingService.createFreeSubscription(organizationId);
          sub = {
            id: createdSub.id,
            status: createdSub.status,
            plan_tier: createdSub.planTier,
            trial_ends_at: createdSub.trialEndsAt,
            trialEndsAt: createdSub.trialEndsAt,
          };
        } catch {}
      }
    }

    const spentUsd = await this.getOrganizationSpentUsd(organizationId);

    if (!sub) {
      return {
        allowed: false,
        plan: 'INACTIVE',
        budgetUsd: 0,
        spentUsd,
        remainingUsd: 0,
        reason: 'No subscription found. Please select an ONCEClic plan.',
      };
    }

    const status = (sub.status || '').toUpperCase() as SubscriptionStatus;
    const planTier = (sub.plan_tier || '').toUpperCase();
    const now = referenceTime;

    // 1. Check Active Paid Customers (STARTER, PRO, BUSINESS) and PAST_DUE grace period
    if (
      (status === SubscriptionStatus.ACTIVE || status === SubscriptionStatus.PAST_DUE) &&
      (planTier === 'STARTER' || planTier === 'PRO' || planTier === 'BUSINESS')
    ) {
      const budgetUsd = config.billing.proAiBudgetUsd;
      const remainingUsd = Math.max(0, Math.round((budgetUsd - spentUsd) * 1000000) / 1000000);

      if (spentUsd >= budgetUsd) {
        return {
          allowed: false,
          isExceeded: true,
          plan: 'PRO',
          budgetUsd,
          spentUsd,
          remainingUsd: 0,
          reason: 'Your monthly Pro AI usage limit has been reached. Please contact support to increase your allocation.',
        };
      }

      return {
        allowed: true,
        plan: 'PRO',
        budgetUsd,
        spentUsd,
        remainingUsd,
      };
    }

    // 2. Check 14-Day Free Trial
    if (status === SubscriptionStatus.TRIALING) {
      const trialEnds = new Date(sub.trial_ends_at || sub.trialEndsAt || 0);

      // Check Trial Expiration -> transition legacy expired trial to permanent FREE
      if (now > trialEnds) {
        await db.execute(
          `UPDATE subscriptions
           SET status = $1,
               plan_tier = 'FREE',
               included_voice_minutes = 0,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $2`,
          [SubscriptionStatus.ACTIVE, sub.id]
        );

        const freeBudgetUsd = config.billing.trialAiBudgetUsd;
        const remainingUsd = Math.max(0, Math.round((freeBudgetUsd - spentUsd) * 1000000) / 1000000);
        return {
          allowed: spentUsd < freeBudgetUsd,
          isExpired: false,
          plan: 'FREE',
          budgetUsd: freeBudgetUsd,
          spentUsd,
          remainingUsd,
          ...(spentUsd >= freeBudgetUsd
            ? { reason: 'Free plan AI chat budget reached for the current period. Upgrade to Starter ($19/mo) for expanded limits.' }
            : {}),
        };
      }

      // Check Free Trial AI Cost Budget ($0.50 limit)
      const budgetUsd = config.billing.trialAiBudgetUsd;
      const remainingUsd = Math.max(0, Math.round((budgetUsd - spentUsd) * 1000000) / 1000000);

      if (spentUsd >= budgetUsd) {
        await AuditService.log({
          organizationId,
          action: AuditAction.AI_BUDGET_EXCEEDED,
          entityType: 'ORGANIZATION',
          entityId: organizationId,
          metadata: { spentUsd, budgetUsd, plan: 'TRIAL' },
        });

        return {
          allowed: false,
          isExceeded: true,
          plan: 'TRIAL',
          budgetUsd,
          spentUsd,
          remainingUsd: 0,
          reason: "You've reached the AI usage limit for your free trial. Upgrade to Pro to continue using your AI receptionist.",
        };
      }

      return {
        allowed: true,
        plan: 'TRIAL',
        budgetUsd,
        spentUsd,
        remainingUsd,
      };
    }

    // 3. Permanent FREE Plan (including expired trials & canceled/expired paid subscriptions)
    // Allows Free AI chat & website builder within Free budget; voice remains 0 minutes via VoiceService.
    const freeBudgetUsd = config.billing.trialAiBudgetUsd;
    const freeRemainingUsd = Math.max(0, Math.round((freeBudgetUsd - spentUsd) * 1000000) / 1000000);
    if (planTier === 'FREE' || status === SubscriptionStatus.EXPIRED || status === SubscriptionStatus.CANCELED || status === SubscriptionStatus.ACTIVE) {
      if (spentUsd >= freeBudgetUsd) {
        return {
          allowed: false,
          isExceeded: true,
          plan: 'TRIAL',
          budgetUsd: freeBudgetUsd,
          spentUsd,
          remainingUsd: 0,
          reason: 'You have reached the monthly AI chat usage limit for the Free plan. Upgrade to Starter ($19/month) or higher to increase your allocation.',
        };
      }
      return {
        allowed: true,
        plan: 'TRIAL',
        budgetUsd: freeBudgetUsd,
        spentUsd,
        remainingUsd: freeRemainingUsd,
      };
    }

    // 4. Other inactive states (e.g. PAUSED)
    return {
      allowed: false,
      plan: 'INACTIVE',
      budgetUsd: 0,
      spentUsd,
      remainingUsd: 0,
      reason: `Your subscription is ${status.toLowerCase()}. Upgrade to an ONCEClic paid plan starting from $19/month to continue using AI services.`,
    };
  }

  /**
   * Assert that organization has valid budget and active status, or throw user-friendly error.
   */
  static async assertBudgetAvailable(organizationId: string): Promise<BudgetStatus> {
    const status = await this.checkBudget(organizationId);
    if (!status.allowed) {
      throw new Error(status.reason || 'AI generation limit reached.');
    }
    return status;
  }
}
