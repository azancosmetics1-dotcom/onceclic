import React, { useState, useEffect, useCallback } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { api } from '../api/client';
import { Subscription, SubscriptionStatus, PlanTier, PaidPlanTier, SUBSCRIPTION_PLANS } from '@onceclic/shared';
import { Badge } from '../components/Badge';
import {
  CreditCard,
  CheckCircle2,
  AlertTriangle,
  Clock,
  ExternalLink,
  ShieldCheck,
  Zap,
  Sparkles,
  RefreshCw,
  Check,
} from 'lucide-react';

export const BillingPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [billingStatus, setBillingStatus] = useState<any>(null);
  const [billingConfig, setBillingConfig] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [checkoutOpening, setCheckoutOpening] = useState(false);
  const [portalLoading, setPortalLoading] = useState(false);
  const [cancelingLoading, setCancelingLoading] = useState(false);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [actionMessage, setActionMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const checkoutSuccess = searchParams.get('checkout') === 'success';

  const loadBilling = useCallback(async () => {
    try {
      const [status, config] = await Promise.all([
        api.getBillingStatus(),
        api.getBillingConfig().catch(() => null),
      ]);
      setBillingStatus(status);
      setBillingConfig(config);
      return { status, config };
    } catch (err) {
      console.error('[Billing] Failed to load billing status:', err);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBilling();
  }, [loadBilling]);

  useEffect(() => {
    if (checkoutSuccess) {
      setActionMessage({
        type: 'success',
        text: 'Payment received! Your ONCEClic subscription is being synchronized with Creem.',
      });
      loadBilling();
      const newParams = new URLSearchParams(searchParams);
      newParams.delete('checkout');
      setSearchParams(newParams, { replace: true });
    }
  }, [checkoutSuccess, loadBilling, searchParams, setSearchParams]);

  const handleCreemCheckout = async (targetTier: PaidPlanTier = 'PRO') => {
    const planMeta = SUBSCRIPTION_PLANS[targetTier];
    const planConfig = billingConfig?.plans?.[targetTier];
    const isGatewayActive = Boolean(billingConfig?.creemConfigured ?? billingConfig?.isConfigured);

    if (!isGatewayActive) {
      setActionMessage({
        type: 'error',
        text: 'Creem payment gateway is not yet configured on the server. Please configure CREEM_API_KEY in server environment settings.',
      });
      return;
    }

    if (!planConfig?.isConfigured || !planConfig?.productId) {
      setActionMessage({
        type: 'error',
        text: `Checkout for the ${planMeta?.name || targetTier} plan ($${planMeta?.priceUsd || ''}/mo) is not currently available because its Creem Product ID (CREEM_${targetTier}_PRODUCT_ID) is not configured on the server. Please contact support.`,
      });
      return;
    }

    setCheckoutOpening(true);
    setActionMessage(null);

    try {
      const session = await api.createCheckoutSession(targetTier);
      if (!session?.checkoutUrl) {
        throw new Error('No checkout URL returned from server.');
      }
      window.location.href = session.checkoutUrl;
    } catch (err: any) {
      console.error('[Creem Checkout] Error initiating checkout:', err);
      setActionMessage({
        type: 'error',
        text: err?.message || 'Failed to initiate Creem Checkout. Please check your connection and try again.',
      });
      setCheckoutOpening(false);
    }
  };

  const handleOpenCustomerPortal = async () => {
    setPortalLoading(true);
    setActionMessage(null);
    try {
      const res = await api.createCustomerPortalSession();
      if (res.url) {
        window.open(res.url, '_blank', 'noopener,noreferrer');
      } else {
        throw new Error('No portal URL returned.');
      }
    } catch (err: any) {
      console.error('[Billing] Customer portal error:', err);
      setActionMessage({
        type: 'error',
        text: err?.message || 'Unable to open Creem Customer Portal. Please try again later.',
      });
    } finally {
      setPortalLoading(false);
    }
  };

  const handleConfirmCancel = async () => {
    setCancelingLoading(true);
    setActionMessage(null);
    try {
      await api.cancelSubscription();
      setShowCancelModal(false);
      setActionMessage({
        type: 'success',
        text: 'Your subscription cancellation has been scheduled for the end of the current billing period. You will retain full access until then.',
      });
      await loadBilling();
    } catch (err: any) {
      console.error('[Billing] Cancel subscription error:', err);
      setActionMessage({
        type: 'error',
        text: err?.message || 'Failed to schedule subscription cancellation.',
      });
    } finally {
      setCancelingLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-24">
        <div className="w-8 h-8 border-2 border-[#6657F5] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const sub: Subscription | null = billingStatus?.subscription;
  const isTrial = sub?.status === SubscriptionStatus.TRIALING;
  const isActive = sub?.status === SubscriptionStatus.ACTIVE;
  const isPastDue = sub?.status === SubscriptionStatus.PAST_DUE;
  const hasPaidSubscriptionId = !!(sub as any)?.creemSubscriptionId || !!(sub as any)?.paddleSubscriptionId;
  const isExpired =
    sub?.status === SubscriptionStatus.EXPIRED ||
    (isTrial && !hasPaidSubscriptionId && (billingStatus?.daysRemainingInTrial || 0) <= 0);
  const isCanceled = sub?.status === SubscriptionStatus.CANCELED;
  const isCancelScheduled = sub?.cancelAtPeriodEnd && (isActive || isTrial);
  const isTrialEndingSoon = isTrial && !hasPaidSubscriptionId && billingStatus?.daysRemainingInTrial === 1;
  const isPaidActive = isActive && hasPaidSubscriptionId;
  const currentTier: PlanTier =
    (billingStatus?.planTier as PlanTier) || (sub?.planTier as PlanTier) || (isPaidActive ? 'PRO' : 'TRIAL');
  const activePlanMeta = SUBSCRIPTION_PLANS[currentTier] || SUBSCRIPTION_PLANS.STARTER;
  const hasCreemCustomer = !!(sub as any)?.creemCustomerId || !!(sub as any)?.paddleCustomerId;

  return (
    <div className="space-y-8 max-w-5xl w-full min-w-0">
      <div className="min-w-0">
        <h1 className="text-xl sm:text-2xl font-extrabold text-[#080D1B] flex items-center gap-2.5 flex-wrap">
          <CreditCard className="w-6 h-6 text-[#6657F5] shrink-0" />
          <span>Billing &amp; Subscription</span>
        </h1>
        <p className="text-xs sm:text-sm text-[#64748B] mt-1">
          Manage your ONCEClic subscription tier, AI voice minute allowance, and Creem merchant-of-record billing.
        </p>
      </div>

      {actionMessage && (
        <div
          className={`p-4 rounded-2xl border text-xs flex items-start sm:items-center justify-between gap-3 break-words ${
            actionMessage.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-start sm:items-center gap-2 min-w-0 flex-1">
            {actionMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5 sm:mt-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5 sm:mt-0" />
            )}
            <span className="min-w-0">{actionMessage.text}</span>
          </div>
          <button
            onClick={() => setActionMessage(null)}
            className="text-slate-500 hover:text-[#080D1B] shrink-0 text-sm font-bold px-1"
          >
            &times;
          </button>
        </div>
      )}

      {/* Current Subscription Showcase Card (Midnight Navy) */}
      <div className="bg-[#080D1B] text-white border border-white/10 rounded-2xl p-6 sm:p-8 shadow-oc-elevated relative overflow-hidden min-w-0">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 sm:gap-8">
          <div className="space-y-4 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
              <h2 className="text-xl sm:text-2xl font-extrabold text-white">
                {isTrial && !hasPaidSubscriptionId
                  ? '14-Day Free Trial'
                  : currentTier === 'FREE'
                  ? 'Free Plan'
                  : `${activePlanMeta.name} Plan`}
              </h2>
              {isCancelScheduled ? (
                <Badge variant="warning">Canceling at Period End</Badge>
              ) : isPaidActive ? (
                <Badge variant="success">{activePlanMeta.name} Active</Badge>
              ) : isTrialEndingSoon ? (
                <Badge variant="warning">Trial Ending Soon</Badge>
              ) : isTrial ? (
                <Badge variant="info">Trial Active</Badge>
              ) : currentTier === 'FREE' ? (
                <Badge variant="info">Permanent Free ($0/mo)</Badge>
              ) : isExpired ? (
                <Badge variant="info">Free Plan ($0/mo)</Badge>
              ) : isPastDue ? (
                <Badge variant="warning">Past Due</Badge>
              ) : isCanceled ? (
                <Badge variant="info">Free Plan ($0/mo)</Badge>
              ) : (
                <Badge variant="info">Free Plan</Badge>
              )}
            </div>

            <div className="space-y-1">
              <div className="flex items-baseline gap-2">
                <span className="text-3xl sm:text-4xl font-extrabold text-white">
                  {(isTrial && !hasPaidSubscriptionId) || currentTier === 'FREE' ? '$0' : `$${activePlanMeta.priceUsd}`}
                </span>
                <span className="text-xs sm:text-sm font-medium text-slate-400">
                  {isTrial && !hasPaidSubscriptionId ? 'during 14-day trial' : '/ month recurring'}
                </span>
              </div>
              <p className="text-xs font-semibold text-[#22D3EE]">
                {isTrial && !hasPaidSubscriptionId
                  ? `14-Day Free Trial • ${activePlanMeta.voiceMinutes} AI voice minutes • No credit card required`
                  : currentTier === 'FREE'
                  ? 'Permanent Free Plan • AI Website Builder & AI Chat • 0 recurring voice minutes'
                  : `${activePlanMeta.name} • ${activePlanMeta.voiceMinutes} AI voice minutes per month • Cancel anytime`}
              </p>
            </div>

            <div className="bg-[#111A2D] border border-white/10 rounded-xl p-4 max-w-md space-y-2 min-w-0">
              <div className="flex items-center justify-between text-xs gap-2 flex-wrap">
                <span className="text-slate-300 font-medium flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#22D3EE] shrink-0" />
                  <span>Voice AI Allowance</span>
                </span>
                <span className="font-bold">
                  {billingStatus?.aiUsageStatus === 'LIMIT_REACHED' ? (
                    <span className="text-rose-400">Limit Reached</span>
                  ) : billingStatus?.aiUsageStatus === 'LIMITED' ? (
                    <span className="text-amber-300">Trial Allocation</span>
                  ) : (
                    <span className="text-[#22D3EE]">Active ({activePlanMeta.voiceMinutes} voice min)</span>
                  )}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                {billingStatus?.aiUsageStatus === 'LIMIT_REACHED'
                  ? "You've reached your monthly AI voice minute allowance. Upgrade your subscription below to increase your capacity."
                  : isTrial && !hasPaidSubscriptionId
                  ? 'Includes 199 AI voice minutes during your 14-day cardless trial. Upgrade below for 199 to 699 AI voice minutes per month, custom domains, and higher website quotas.'
                  : `Includes ${activePlanMeta.voiceMinutes} AI voice minutes per month subject to reasonable-use limits.`}
              </p>
            </div>

            <div className="text-xs text-slate-300 space-y-1.5 pt-1">
              {isCancelScheduled && (
                <p className="flex items-start sm:items-center gap-2 text-amber-300 font-semibold bg-amber-500/10 border border-amber-500/20 p-2.5 rounded-xl">
                  <Clock className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0" />
                  <span>
                    Cancellation scheduled for{' '}
                    {sub?.currentPeriodEnd ? new Date(sub.currentPeriodEnd).toLocaleDateString() : 'period end'}. Full access remains active until that date.
                  </span>
                </p>
              )}

              {isActive && !isCancelScheduled && hasPaidSubscriptionId && (
                <p className="flex items-center gap-1.5 text-[#22D3EE] font-semibold">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    Subscription active &bull; Renews on{' '}
                    {sub?.currentPeriodEnd ? new Date(sub.currentPeriodEnd).toLocaleDateString() : 'next billing cycle'}
                  </span>
                </p>
              )}

              {isTrialEndingSoon && (
                <p className="flex items-start sm:items-center gap-1.5 text-amber-300 font-semibold bg-amber-500/10 border border-amber-500/20 p-2.5 rounded-xl">
                  <Clock className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0" />
                  <span>Your free trial ends tomorrow. Choose a paid plan below to continue uninterrupted.</span>
                </p>
              )}

              {isTrial && !hasPaidSubscriptionId && !isTrialEndingSoon && (
                <p className="flex items-start sm:items-center gap-1.5 text-[#A5B4FC] font-semibold">
                  <Clock className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0" />
                  <span>
                    Trial active &bull; {billingStatus?.daysRemainingInTrial || 0} days remaining (Ends{' '}
                    {sub?.trialEndsAt ? new Date(sub.trialEndsAt).toLocaleDateString() : 'soon'}). No credit card required.
                  </span>
                </p>
              )}

              {isExpired && (
                <p className="flex items-start sm:items-center gap-1.5 text-rose-300 font-semibold bg-rose-500/10 border border-rose-500/20 p-2.5 rounded-xl">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0" />
                  <span>Your free trial has ended. Select a plan below to reactivate your AI receptionist.</span>
                </p>
              )}

              {isCanceled && !isExpired && (
                <p className="flex items-start sm:items-center gap-1.5 text-rose-300 font-semibold">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0" />
                  <span>Subscription canceled. Select a plan below to reactivate your service.</span>
                </p>
              )}

              {isPastDue && (
                <p className="flex items-start sm:items-center gap-1.5 text-amber-300 font-semibold">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0" />
                  <span>Payment past due. Please update your payment method via the customer portal.</span>
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row lg:flex-col gap-3 shrink-0 w-full lg:w-auto">
            {!isPaidActive && (
              <a href="#plans-section" className="oc-btn-primary w-full px-6 py-3 text-xs sm:text-sm">
                <Zap className="w-4 h-4" />
                <span>Choose a Subscription Plan</span>
              </a>
            )}

            {hasCreemCustomer && (
              <button
                onClick={handleOpenCustomerPortal}
                disabled={portalLoading}
                className="oc-btn-secondary-dark w-full px-5 py-3 text-xs"
              >
                {portalLoading ? (
                  <RefreshCw className="w-4 h-4 animate-spin text-[#22D3EE]" />
                ) : (
                  <ExternalLink className="w-4 h-4 text-[#22D3EE]" />
                )}
                <span>Creem Customer Portal</span>
              </button>
            )}

            {isActive && !isCancelScheduled && hasPaidSubscriptionId && (
              <button
                onClick={() => setShowCancelModal(true)}
                className="w-full px-4 py-2.5 bg-[#111A2D] hover:bg-rose-500/15 text-slate-300 hover:text-rose-300 font-semibold text-xs rounded-xl border border-white/10 transition flex items-center justify-center"
              >
                <span>Cancel Subscription</span>
              </button>
            )}

            <div className="flex items-center gap-1.5 text-[11px] text-slate-400 justify-center pt-1">
              <ShieldCheck className="w-3.5 h-3.5 text-[#22D3EE]" />
              <span>Creem Merchant of Record</span>
            </div>
          </div>
        </div>
      </div>

      {/* Plans Grid */}
      <div id="plans-section" className="space-y-4 pt-2">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-[#080D1B]">Select a Subscription Tier</h2>
          <p className="text-xs text-[#64748B]">Choose the AI voice minute allowance suited for your business.</p>
        </div>

        <div className="oc-card-light p-4 text-xs text-[#64748B] space-y-1.5">
          <div className="flex items-center gap-2 text-[#6657F5] font-semibold">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>Merchant of Record &amp; Billing Notice</span>
          </div>
          <p className="text-[11px] leading-relaxed">
            Payments, checkout security, tax compliance, and recurring subscription billing are securely processed by{' '}
            <strong className="text-[#080D1B]">Creem</strong> as our Merchant of Record. Subscriptions automatically renew monthly until canceled. Review our{' '}
            <Link to="/refund-policy" className="text-[#6657F5] hover:underline font-medium">
              Refund Policy
            </Link>{' '}
            and{' '}
            <Link to="/terms" className="text-[#6657F5] hover:underline font-medium">
              Terms of Service
            </Link>
            .
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {(['STARTER', 'PRO', 'BUSINESS'] as PaidPlanTier[]).map((tier) => {
            const plan = SUBSCRIPTION_PLANS[tier];
            const planConfig = billingConfig?.plans?.[tier];
            const isCurrentPlan = isPaidActive && currentTier === tier;
            const isGatewayActive = Boolean(billingConfig?.creemConfigured ?? billingConfig?.isConfigured);
            const isPlanConfigured = Boolean(planConfig?.isConfigured && planConfig?.productId && isGatewayActive);
            const isPro = tier === 'PRO';

            return (
              <div
                key={tier}
                className={`bg-white border rounded-2xl p-6 flex flex-col justify-between relative transition-all shadow-oc-card ${
                  isCurrentPlan
                    ? 'border-[#6657F5] ring-2 ring-[#6657F5]/20'
                    : isPro
                    ? 'border-[#6657F5]/60'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                {isPro && !isCurrentPlan && (
                  <span className="absolute -top-3 left-1/2 -translate-x-1/2 bg-[#6657F5] text-white text-[10px] font-bold uppercase tracking-wider py-1 px-3 rounded-full shadow-sm">
                    Most Popular
                  </span>
                )}
                {isCurrentPlan && (
                  <span className="absolute -top-3 left-1/2 -translate-x-1/2 bg-[#080D1B] text-[#22D3EE] text-[10px] font-bold uppercase tracking-wider py-1 px-3 rounded-full shadow-sm">
                    Current Active Plan
                  </span>
                )}

                <div className="space-y-4">
                  <div>
                    <h3 className="text-base font-bold text-[#080D1B]">{plan.name}</h3>
                    <div className="mt-2 flex items-baseline gap-1">
                      <span className="text-3xl font-extrabold text-[#080D1B]">${plan.priceUsd}</span>
                      <span className="text-xs text-[#64748B]">/month</span>
                    </div>
                    <div className="mt-2.5 inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#F8FAFC] border border-slate-200 rounded-lg text-xs font-semibold text-[#6657F5]">
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{planConfig?.voiceMinutes ?? plan.voiceMinutes} AI voice minutes per month</span>
                    </div>
                  </div>

                  <div className="border-t border-slate-100 pt-4 space-y-2.5">
                    {plan.features.map((feature, i) => (
                      <div key={i} className="flex items-start gap-2 text-xs text-[#334155]">
                        <Check className="w-3.5 h-3.5 text-[#6657F5] shrink-0 mt-0.5" />
                        <span>{feature}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="mt-6 pt-4 border-t border-slate-100">
                  {isCurrentPlan ? (
                    <button
                      disabled
                      className="w-full py-2.5 px-4 rounded-xl text-xs font-bold bg-[#F8FAFC] text-[#6657F5] border border-[#6657F5]/30 cursor-default"
                    >
                      Current Plan
                    </button>
                  ) : (
                    <button
                      onClick={() => handleCreemCheckout(tier)}
                      disabled={checkoutOpening || !isPlanConfigured}
                      className={`w-full py-2.5 px-4 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 ${
                        !isPlanConfigured
                          ? 'bg-slate-100 text-[#64748B] border border-slate-200 cursor-not-allowed'
                          : isPro
                          ? 'oc-btn-primary'
                          : 'oc-btn-secondary-light'
                      }`}
                    >
                      {checkoutOpening ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      ) : !isPlanConfigured ? (
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                      ) : (
                        <Zap className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {checkoutOpening
                          ? 'Redirecting to Creem...'
                          : !isGatewayActive
                          ? 'Gateway Config Required'
                          : !planConfig?.productId
                          ? 'Product ID Not Configured'
                          : isPaidActive
                          ? `Switch to ${plan.name} ($${plan.priceUsd}/mo)`
                          : `Upgrade to ${plan.name} ($${plan.priceUsd}/mo)`}
                      </span>
                    </button>
                  )}
                  {!isPlanConfigured && !isCurrentPlan && (
                    <p className="mt-2 text-[10px] text-amber-700 text-center font-medium">
                      {!isGatewayActive
                        ? 'Creem API key (CREEM_API_KEY) required on server'
                        : `Creem Product ID (CREEM_${tier}_PRODUCT_ID) not yet configured on server`}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Gateway Status Box */}
      <div className="oc-card-light p-4 sm:p-6 space-y-4 min-w-0">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h3 className="text-sm font-bold text-[#080D1B]">Creem Gateway Status</h3>
          <Badge variant={Boolean(billingConfig?.creemConfigured ?? billingConfig?.isConfigured) ? 'success' : 'warning'}>
            {Boolean(billingConfig?.creemConfigured ?? billingConfig?.isConfigured) ? 'Gateway Active' : 'Config Required'}
          </Badge>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs font-mono">
          <div className="bg-[#F8FAFC] p-3.5 rounded-xl border border-slate-200 min-w-0">
            <p className="text-[#64748B] text-[10px]">Environment</p>
            <p className="text-[#080D1B] font-bold capitalize">{billingConfig?.environment || 'test'}</p>
          </div>
          <div className="bg-[#F8FAFC] p-3.5 rounded-xl border border-slate-200 min-w-0">
            <p className="text-[#64748B] text-[10px]">Starter ($19)</p>
            <p className="text-[#080D1B] truncate font-medium">
              {billingConfig?.plans?.STARTER?.productId || 'Not configured'}
            </p>
          </div>
          <div className="bg-[#F8FAFC] p-3.5 rounded-xl border border-slate-200 min-w-0">
            <p className="text-[#64748B] text-[10px]">Pro ($49)</p>
            <p className="text-[#080D1B] truncate font-medium">
              {billingConfig?.plans?.PRO?.productId || 'Not configured'}
            </p>
          </div>
          <div className="bg-[#F8FAFC] p-3.5 rounded-xl border border-slate-200 min-w-0">
            <p className="text-[#64748B] text-[10px]">Business ($99)</p>
            <p className="text-[#080D1B] truncate font-medium">
              {billingConfig?.plans?.BUSINESS?.productId || 'Not configured'}
            </p>
          </div>
        </div>
      </div>

      {/* Cancel Modal */}
      {showCancelModal && (
        <div className="fixed inset-0 z-50 bg-[#080D1B]/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 max-w-md w-full shadow-oc-elevated space-y-4">
            <div className="flex items-center gap-3 text-amber-600">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h3 className="text-base font-bold text-[#080D1B]">Cancel Subscription?</h3>
            </div>
            <p className="text-xs text-[#64748B] leading-relaxed">
              Your subscription will remain <strong className="text-[#080D1B]">active until the end of your current billing period</strong> (
              {sub?.currentPeriodEnd ? new Date(sub.currentPeriodEnd).toLocaleDateString() : 'next billing date'}). You will not be charged again.
            </p>
            <div className="flex flex-wrap sm:flex-nowrap justify-end gap-2 pt-4 border-t border-slate-100">
              <button
                onClick={() => setShowCancelModal(false)}
                disabled={cancelingLoading}
                className="oc-btn-secondary-light w-full sm:w-auto px-4 py-2.5 text-xs"
              >
                Keep Subscription
              </button>
              <button
                onClick={handleConfirmCancel}
                disabled={cancelingLoading}
                className="w-full sm:w-auto px-4 py-2.5 bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold rounded-xl transition flex items-center justify-center gap-1.5"
              >
                {cancelingLoading && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>Confirm Cancellation</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
