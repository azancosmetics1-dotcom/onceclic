import React, { useEffect, useState } from 'react';
import { Outlet, Link, Navigate, useLocation } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { useAuth } from '../context/AuthContext';
import { api } from '../api/client';
import { AlertTriangle, Clock, CreditCard, Menu, ExternalLink, Settings } from 'lucide-react';
import { BrandMark } from './BrandLogo';

const ROUTE_TITLES: Record<string, string> = {
  '/app': 'Overview',
  '/app/analytics': 'Analytics',
  '/app/ai-receptionist': 'AI Voice Receptionist',
  '/app/ai-employee': 'AI Employee',
  '/app/knowledge': 'Knowledge Base',
  '/app/integrations': 'Integrations',
  '/app/appointments': 'Appointments & Calendar',
  '/app/conversations': 'Unified Inbox',
  '/app/email': 'Email Answering',
  '/app/billing': 'Billing & Subscription',
  '/app/settings': 'Business Settings',
  '/app/salon': 'Salon Management',
  '/app/admin/trials': 'Trial Accounts Directory',
};

export const AppLayout: React.FC = () => {
  const { organization, loading } = useAuth();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [billingInfo, setBillingInfo] = useState<{
    isPro: boolean;
    daysRemainingInTrial: number;
    subscription: any;
  } | null>(null);

  useEffect(() => {
    if (organization?.id) {
      api
        .getBillingStatus()
        .then((res) => setBillingInfo(res))
        .catch((err) => console.warn('[AppLayout] Billing status fetch failed:', err));
    }
  }, [organization?.id]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-[#6657F5] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  // Redirect to onboarding if business industry & knowledge have not been configured
  if (organization && (organization.businessType === 'ONBOARDING_REQUIRED' || !organization.businessType)) {
    return <Navigate to="/onboarding" replace />;
  }

  const showTrialBanner = billingInfo && !billingInfo.isPro;
  const isTrialActive =
    billingInfo?.subscription?.status === 'TRIALING' && (billingInfo?.daysRemainingInTrial || 0) > 0;

  const pageTitle = ROUTE_TITLES[location.pathname] || 'Workspace';

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#080D1B] flex flex-col lg:flex-row">
      {/* Midnight Navy Sidebar */}
      <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-h-screen min-w-0 lg:ml-64 w-full">
        {/* Top Navigation Bar (Desktop & Mobile) */}
        <header className="h-16 px-4 sm:px-6 lg:px-8 bg-white border-b border-slate-200 flex items-center justify-between sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-xl bg-[#F8FAFC] border border-slate-200 text-[#080D1B] hover:bg-slate-100 transition focus:outline-none"
              aria-label="Open Navigation Menu"
            >
              <Menu className="w-5 h-5" />
            </button>

            <Link to="/app" className="lg:hidden flex items-center gap-2 shrink-0">
              <BrandMark size="xs" variant="light" />
            </Link>

            <div className="hidden lg:flex items-center gap-2 text-sm min-w-0">
              <span className="text-[#64748B] font-medium">Workspace</span>
              <span className="text-slate-300">/</span>
              <span className="font-bold text-[#080D1B] truncate">{pageTitle}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <Link
              to="/app/settings"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#F8FAFC] border border-slate-200 text-[#64748B] hover:text-[#080D1B] hover:border-slate-300 transition"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>Settings</span>
            </Link>
            {organization?.slug && (
              <a
                href={`/chat/${organization.slug}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#6657F5]/10 border border-[#6657F5]/20 text-[#6657F5] hover:bg-[#6657F5]/15 transition"
              >
                <span>Live Chat</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        </header>

        {/* Trial & Subscription Notification Banner */}
        {showTrialBanner && (
          <div className="bg-[#111A2D] text-white border-b border-white/10 px-4 sm:px-6 lg:px-8 py-2.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5">
            <div className="flex items-start sm:items-center gap-2 text-xs font-medium min-w-0">
              {isTrialActive ? (
                billingInfo?.daysRemainingInTrial === 1 ? (
                  <>
                    <Clock className="w-4 h-4 text-[#22D3EE] shrink-0 mt-0.5 sm:mt-0" />
                    <span className="text-slate-200">
                      <strong className="text-white">Your free trial ends tomorrow.</strong> Upgrade to a paid plan starting from $19/month to keep your AI receptionist running.
                    </span>
                  </>
                ) : (
                  <>
                    <Clock className="w-4 h-4 text-[#22D3EE] shrink-0 mt-0.5 sm:mt-0" />
                    <span className="text-slate-200">
                      You are on your <strong className="text-white">14-Day Free Trial</strong> ({billingInfo?.daysRemainingInTrial} days remaining &bull; No credit card required).
                    </span>
                  </>
                )
              ) : (
                <>
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5 sm:mt-0" />
                  <span className="text-rose-200">
                    <strong className="text-white">Your free trial has ended.</strong> Upgrade to a paid plan starting from $19/month to continue using your AI receptionist.
                  </span>
                </>
              )}
            </div>
            <Link
              to="/app/billing"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-[#6657F5] hover:bg-[#5546E8] text-white transition shrink-0 shadow-sm"
            >
              <CreditCard className="w-3.5 h-3.5" />
              <span>Upgrade Plan ($19/mo)</span>
            </Link>
          </div>
        )}

        {/* Main Workspace Container */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto min-w-0">
          <Outlet />
        </main>
      </div>
    </div>
  );
};
