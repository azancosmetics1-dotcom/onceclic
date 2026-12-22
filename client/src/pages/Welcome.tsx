import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { api } from '../api/client';
import { SUBSCRIPTION_PLANS, PaidPlanTier } from '@onceclic/shared';
import { CheckCircle2, ArrowRight, ShieldCheck, Zap, Mic } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';

export const Welcome: React.FC = () => {
  const { user, organization, refreshProfile } = useAuth();
  const [billingInfo, setBillingInfo] = useState<any>(null);

  useEffect(() => {
    let isMounted = true;
    const syncState = async () => {
      try {
        await refreshProfile();
        const status = await api.getBillingStatus().catch(() => null);
        if (isMounted) {
          setBillingInfo(status);
        }
      } catch (err) {
        console.warn('[Welcome] Sync billing status notice:', err);
      }
    };

    syncState();
    return () => {
      isMounted = false;
    };
  }, [refreshProfile]);

  const rawTier = billingInfo?.planTier;
  const tier: PaidPlanTier =
    rawTier && rawTier !== 'TRIAL'
      ? (rawTier as PaidPlanTier)
      : ((typeof window !== 'undefined' ? localStorage.getItem('onceclic_selected_plan') : null) as PaidPlanTier) ||
        'PRO';
  const planMeta = SUBSCRIPTION_PLANS[tier] || SUBSCRIPTION_PLANS.PRO;

  return (
    <div className="min-h-screen bg-[#080D1B] oc-grid-dark text-white flex flex-col justify-center items-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-xl w-full mx-auto text-center space-y-7">
        <div className="flex justify-center">
          <BrandLogo variant="dark" size="lg" />
        </div>

        <div className="bg-white text-[#080D1B] rounded-2xl p-7 sm:p-9 shadow-oc-elevated space-y-6 border border-slate-200">
          <div className="w-16 h-16 rounded-2xl bg-[#6657F5]/10 border border-[#6657F5]/20 text-[#6657F5] flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-8 h-8" />
          </div>

          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 bg-[#6657F5]/10 border border-[#6657F5]/20 px-3 py-1 rounded-full text-xs font-semibold text-[#6657F5]">
              <span>Workspace Activated</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#080D1B]">
              Welcome to {planMeta.name}
            </h1>
            <p className="text-sm text-[#64748B] max-w-md mx-auto">
              Your ONCEClic workspace is active. Build your AI-powered website and connect your AI Receptionist in one place.
            </p>
          </div>

          <div className="bg-[#F8FAFC] border border-slate-200 rounded-xl p-5 text-left space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#080D1B] text-[#22D3EE] flex items-center justify-center">
                  <Mic className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#080D1B]">{planMeta.name}</h3>
                  <p className="text-xs text-[#64748B]">Merchant of Record: Creem</p>
                </div>
              </div>
              <span className="text-xs font-semibold text-[#6657F5] bg-[#6657F5]/10 border border-[#6657F5]/20 px-2.5 py-1 rounded-full">
                Active Plan
              </span>
            </div>

            <div className="space-y-2 text-xs text-[#64748B]">
              <div className="flex justify-between">
                <span>Current Plan:</span>
                <span className="font-semibold text-[#080D1B]">{planMeta.name} (${planMeta.priceUsd}.00 / month)</span>
              </div>
              <div className="flex justify-between">
                <span>Recurring Billing:</span>
                <span className="font-semibold text-[#080D1B]">${planMeta.priceUsd}.00 / month</span>
              </div>
              {user?.email && (
                <div className="flex justify-between">
                  <span>Account Email:</span>
                  <span className="font-semibold text-[#080D1B]">{user.email}</span>
                </div>
              )}
              {organization?.name && (
                <div className="flex justify-between">
                  <span>Organization:</span>
                  <span className="font-semibold text-[#080D1B]">{organization.name}</span>
                </div>
              )}
            </div>

            <div className="pt-2 text-[11px] text-[#64748B] flex items-center justify-center gap-1.5 border-t border-slate-200">
              <ShieldCheck className="w-3.5 h-3.5 text-[#6657F5]" />
              <span>Encrypted &amp; verified via Creem</span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-1">
            <Link to="/app" className="oc-btn-primary w-full sm:w-auto px-7 py-3 text-xs">
              <Zap className="w-4 h-4" />
              <span>Go to Dashboard</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link to="/app/ai-employee" className="oc-btn-secondary-light w-full sm:w-auto px-6 py-3 text-xs">
              <span>Customize AI Receptionist</span>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};
