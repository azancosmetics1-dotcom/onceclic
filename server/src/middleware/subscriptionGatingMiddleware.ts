import { Request, Response, NextFunction } from 'express';
import { db } from '../db';
import { SubscriptionStatus } from '@onceclic/shared';

export async function requireActiveSubscription(req: Request, res: Response, next: NextFunction) {
  try {
    const orgId = req.organizationId;
    if (!orgId) {
      return res.status(400).json({ success: false, error: 'Organization context required.' });
    }

    const sub = await db.getOne<{ id: string; status: string; plan_tier?: string; trial_ends_at?: string }>(
      'SELECT id, status, plan_tier, trial_ends_at FROM subscriptions WHERE organization_id = $1',
      [orgId]
    );

    if (!sub) {
      // Allow permanent Free plan access via CreemBillingService.createFreeSubscription when missing
      return next();
    }

    const now = new Date();
    const status = sub.status as SubscriptionStatus;
    const planTier = String(sub.plan_tier || '').toUpperCase();

    if (status === SubscriptionStatus.ACTIVE || planTier === 'FREE') {
      // Active paying customer or permanent Free plan
      return next();
    }

    if (status === SubscriptionStatus.TRIALING) {
      const trialEnds = new Date(sub.trial_ends_at || 0);
      if (now <= trialEnds) {
        return next();
      }
      // Expired legacy trial converts safely to permanent FREE
      await db.execute(
        `UPDATE subscriptions SET status = $1, plan_tier = 'FREE', updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
        [SubscriptionStatus.EXPIRED, sub.id]
      );
      return next();
    }

    if (status === SubscriptionStatus.CANCELED || status === SubscriptionStatus.EXPIRED) {
      // Canceled/expired paid plans retain permanent Free access
      return next();
    }

    return res.status(402).json({
      success: false,
      error: `Your subscription is currently ${status.toLowerCase()}. Please update your billing to activate AI services.`,
      code: 'SUBSCRIPTION_INACTIVE',
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: 'Failed to verify subscription status.' });
  }
}
