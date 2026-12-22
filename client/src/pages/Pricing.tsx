import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Navbar } from '../components/Navbar';
import { Footer } from '../components/Footer';
import { UNIFIED_PLANS, PUBLIC_PLAN_TIERS, UnifiedPlanTier } from '@onceclic/shared';
import {
  Check,
  Clock,
  Mic,
  Globe,
  HelpCircle,
  Info,
  ShieldCheck,
  ArrowRight,
} from 'lucide-react';

export const Pricing: React.FC = () => {
  useEffect(() => {
    document.title = 'ONCEClic Pricing — Free ($0), Starter ($19), Pro ($49) & Business ($99)';
  }, []);

  const planTiers: UnifiedPlanTier[] = [...PUBLIC_PLAN_TIERS];

  const comparisonFeatures = [
    {
      name: 'Monthly Subscription',
      free: '$0 / month',
      starter: '$19 / month',
      pro: '$49 / month',
      business: '$99 / month',
    },
    {
      name: 'AI-Powered Business Websites',
      free: '1 website',
      starter: '2 websites',
      pro: '5 websites',
      business: '15 websites',
    },
    {
      name: 'Pages per Website',
      free: '3 pages',
      starter: '10 pages',
      pro: '20 pages',
      business: '50 pages',
    },
    {
      name: 'Monthly AI Website Generations',
      free: '30 / mo',
      starter: '100 / mo',
      pro: '250 / mo',
      business: '600 / mo',
    },
    {
      name: 'Media Storage',
      free: '25 MB',
      starter: '250 MB',
      pro: '500 MB',
      business: '2 GB',
    },
    {
      name: 'ONCEClic Subdomain (*.onceclic.com)',
      free: true,
      starter: true,
      pro: true,
      business: true,
    },
    {
      name: 'Custom Domain Connections',
      free: '—',
      starter: '1 domain',
      pro: '5 domains',
      business: '15 domains',
    },
    {
      name: 'Remove ONCEClic Branding',
      free: '—',
      starter: true,
      pro: true,
      business: true,
    },
    {
      name: 'Included AI Voice Minutes (Browser)',
      free: 'Chat & Widget',
      starter: '199 minutes / mo',
      pro: '399 minutes / mo',
      business: '699 minutes / mo',
    },
    {
      name: 'Max Voice Session Duration',
      free: '—',
      starter: '420 seconds',
      pro: '420 seconds',
      business: '420 seconds',
    },
    {
      name: 'AI Receptionist Chat & Lead Capture',
      free: true,
      starter: true,
      pro: true,
      business: true,
    },
    {
      name: 'Native Calendar & Appointment Booking',
      free: true,
      starter: true,
      pro: true,
      business: true,
    },
    {
      name: 'Google Calendar Two-Way Sync',
      free: '—',
      starter: true,
      pro: true,
      business: true,
    },
    {
      name: 'SEO & Website Analytics',
      free: 'Basic SEO',
      starter: 'Basic SEO + Analytics',
      pro: 'Advanced SEO + Analytics',
      business: 'Advanced SEO + Analytics',
    },
    {
      name: 'Support Level',
      free: 'Community',
      starter: 'Standard Email',
      pro: 'Priority Email',
      business: 'Dedicated Priority',
    },
    {
      name: 'Business Phone Numbers & PSTN Calls',
      free: 'Coming Soon',
      starter: 'Coming Soon',
      pro: 'Coming Soon',
      business: 'Coming Soon',
    },
  ];

  const faqs = [
    {
      q: 'What is included in one ONCEClic subscription?',
      a: 'Every ONCEClic plan includes both the AI Website Builder and the AI Receptionist under one unified subscription — no separate website or receptionist add-ons required.',
    },
    {
      q: 'Is the Free plan really $0/month permanently?',
      a: 'Yes. The Free plan ($0/month) is a permanent recurring monthly plan with 1 AI-powered website, 3 pages, 30 AI generations/month, free *.onceclic.com subdomain publishing, and AI Receptionist chat & lead capture.',
    },
    {
      q: 'What happens when my included AI voice minutes run out?',
      a: 'Usage is strictly capped at your included monthly voice allowance (Starter: 199 min/mo, Pro: 399 min/mo, Business: 699 min/mo, max 7 minutes / 420 seconds per session) with zero surprise charges or automated overage fees.',
    },
    {
      q: 'Does ONCEClic support appointment booking?',
      a: 'Yes. ONCEClic includes a built-in native calendar with business hours, service durations, and double-booking prevention, plus optional two-way Google Calendar synchronization on Starter, Pro, and Business.',
    },
    {
      q: 'Are PSTN phone calls available?',
      a: 'Telephone calling and phone number purchasing are Coming Soon in a future release. ONCEClic currently powers website-embedded browser voice and chat receptionists.',
    },
    {
      q: 'Can I connect a custom domain?',
      a: 'Yes. Starter includes 1 custom domain, Pro includes up to 5 custom domains, and Business includes up to 15 custom domains. Free plans publish to a free *.onceclic.com subdomain.',
    },
  ];

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#080D1B] flex flex-col">
      <Navbar />

      {/* Midnight Navy Pricing Header */}
      <section className="bg-[#080D1B] text-white py-16 sm:py-20 border-b border-white/10 oc-grid-dark relative overflow-hidden">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[520px] h-[220px] bg-[#6657F5]/20 blur-[120px] pointer-events-none" />
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center relative space-y-4">
          <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[#111A2D] border border-white/15 text-xs font-semibold text-[#22D3EE]">
            <span>One Unified Platform &bull; AI Website Builder + AI Receptionist</span>
          </div>
          <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight">
            Simple, transparent monthly plans.
          </h1>
          <p className="text-base sm:text-lg text-slate-300 max-w-2xl mx-auto">
            Start free forever at $0/month, or choose Starter ($19), Pro ($49), or Business ($99) for custom domains, higher website quotas, and monthly AI voice minutes.
          </p>
        </div>
      </section>

      <main className="flex-1 py-16 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto w-full space-y-16">
        {/* Pricing Cards (4 Unified Monthly Plans) */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 max-w-7xl mx-auto items-stretch">
          {planTiers.map((tier) => {
            const plan = UNIFIED_PLANS[tier];
            const isPro = tier === 'PRO';
            return (
              <div
                key={tier}
                className={`rounded-2xl p-6 sm:p-7 flex flex-col justify-between relative bg-white transition-all ${
                  isPro
                    ? 'border-2 border-[#6657F5] shadow-oc-elevated ring-4 ring-[#6657F5]/10'
                    : 'border border-slate-200 shadow-oc-card hover:border-slate-300'
                }`}
              >
                {isPro && (
                  <div className="absolute -top-3.5 right-6 bg-[#6657F5] text-white text-[11px] font-bold px-3.5 py-1 rounded-full uppercase tracking-wider shadow-sm">
                    {plan.badge || 'Most Popular'}
                  </div>
                )}

                <div className="space-y-5">
                  <div>
                    <h2 className="text-xl font-bold text-[#080D1B]">{plan.name}</h2>
                    <p className="text-xs text-[#64748B] mt-1">
                      {tier === 'FREE'
                        ? 'Permanent Free Website & Chat'
                        : tier === 'STARTER'
                        ? 'Website + 199 Voice Min'
                        : tier === 'PRO'
                        ? 'Multi-Site + 399 Voice Min'
                        : 'Scale + 699 Voice Min'}
                    </p>
                  </div>

                  <div className="flex items-baseline gap-2">
                    <span className="text-4xl font-extrabold text-[#080D1B]">${plan.priceUsd}</span>
                    <span className="text-xs font-medium text-[#64748B]">USD / month</span>
                  </div>

                  <div className="space-y-2">
                    <div className="p-2.5 rounded-xl bg-[#F8FAFC] border border-slate-200 flex items-center gap-2 text-xs">
                      <Globe className="w-4 h-4 text-[#6657F5] shrink-0" />
                      <span className="font-bold text-[#080D1B]">
                        {plan.maxWebsites} {plan.maxWebsites === 1 ? 'Website' : 'Websites'} &bull; {plan.monthlyAiGenerations} AI gen/mo
                      </span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[#F8FAFC] border border-slate-200 flex items-center gap-2 text-xs">
                      <Mic className="w-4 h-4 text-[#6657F5] shrink-0" />
                      <span className="font-bold text-[#080D1B]">
                        {plan.voiceMinutes > 0
                          ? `${plan.voiceMinutes.toLocaleString()} AI voice min / mo`
                          : 'AI Chat & Lead Capture'}
                      </span>
                    </div>
                  </div>

                  <Link
                    to={tier === 'FREE' ? '/signup' : `/signup?plan=${tier.toLowerCase()}`}
                    className={
                      isPro
                        ? 'oc-btn-primary w-full py-3 text-sm'
                        : 'oc-btn-secondary-light w-full py-3 text-sm'
                    }
                  >
                    <span>{tier === 'FREE' ? 'Start Free' : `Choose ${plan.name}`}</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>

                  <div className="border-t border-slate-100 pt-5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] mb-3">
                      Included Capabilities
                    </p>
                    <ul className="space-y-2 text-xs text-[#080D1B]">
                      {plan.features.map((feat) => {
                        const isComingSoon = /coming soon/i.test(feat);
                        return (
                          <li key={feat} className="flex items-start gap-2">
                            {isComingSoon ? (
                              <Clock className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                            ) : (
                              <Check className="w-4 h-4 text-[#6657F5] shrink-0 mt-0.5" />
                            )}
                            <span className={isComingSoon ? 'text-[#64748B]' : ''}>{feat}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </div>

                <p className="text-[11px] text-[#64748B] mt-6 pt-4 border-t border-slate-100 text-center">
                  {plan.voiceMinutes > 0 ? 'Browser voice minutes • Max 7 min / session' : 'No credit card required'}
                </p>
              </div>
            );
          })}
        </div>

        {/* Allowance Policy Banner */}
        <div className="max-w-5xl mx-auto p-6 rounded-2xl bg-[#080D1B] text-white flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-oc-card">
          <div className="flex items-start gap-3.5">
            <Info className="w-5 h-5 text-[#22D3EE] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="text-sm font-bold">Strict Allowance Policy &amp; Merchant of Record</h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                Free: $0/mo (permanent) &bull; Starter: $19/mo (199 voice min/mo) &bull; Pro: $49/mo (399 voice min/mo) &bull; Business: $99/mo (699 voice min/mo). Max 7 minutes (420s) per voice session with zero automated overage fees. Billing is processed securely by Creem.
              </p>
            </div>
          </div>
          <span className="shrink-0 text-xs font-semibold px-3 py-1.5 rounded-full bg-[#111A2D] text-[#A5B4FC] border border-white/15">
            Zero Overage Surprises
          </span>
        </div>

        {/* Comparison Table */}
        <div className="max-w-6xl mx-auto space-y-6">
          <h2 className="text-2xl sm:text-3xl font-extrabold text-[#080D1B] text-center">
            Compare Plan Capabilities
          </h2>

          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-oc-card">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-[#F8FAFC] text-[#080D1B]">
                  <th className="py-4 px-5 font-bold">Feature</th>
                  <th className="py-4 px-4 font-bold text-center">Free ($0)</th>
                  <th className="py-4 px-4 font-bold text-center">Starter ($19)</th>
                  <th className="py-4 px-4 font-bold text-center text-[#6657F5]">Pro ($49)</th>
                  <th className="py-4 px-4 font-bold text-center">Business ($99)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[#080D1B]">
                {comparisonFeatures.map((row) => (
                  <tr key={row.name} className="hover:bg-[#F8FAFC] transition">
                    <td className="py-3.5 px-5 font-medium">{row.name}</td>
                    <td className="py-3.5 px-4 text-center text-[#64748B]">
                      {typeof row.free === 'boolean' ? (
                        <Check className="w-4 h-4 text-[#6657F5] mx-auto" />
                      ) : (
                        <span className={row.free === 'Coming Soon' ? 'text-xs font-medium text-amber-600' : ''}>
                          {row.free}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-center text-[#64748B]">
                      {typeof row.starter === 'boolean' ? (
                        <Check className="w-4 h-4 text-[#6657F5] mx-auto" />
                      ) : (
                        <span className={row.starter === 'Coming Soon' ? 'text-xs font-medium text-amber-600' : ''}>
                          {row.starter}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-center bg-[#6657F5]/[0.03]">
                      {typeof row.pro === 'boolean' ? (
                        <Check className="w-4 h-4 text-[#6657F5] mx-auto" />
                      ) : (
                        <span className={row.pro === 'Coming Soon' ? 'text-xs font-medium text-amber-600' : 'font-semibold text-[#6657F5]'}>
                          {row.pro}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-center text-[#64748B]">
                      {typeof row.business === 'boolean' ? (
                        <Check className="w-4 h-4 text-[#6657F5] mx-auto" />
                      ) : (
                        <span className={row.business === 'Coming Soon' ? 'text-xs font-medium text-amber-600' : ''}>
                          {row.business}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Pricing FAQs */}
        <div className="max-w-3xl mx-auto space-y-6">
          <div className="text-center">
            <h2 className="text-2xl sm:text-3xl font-extrabold text-[#080D1B]">
              Pricing &amp; Billing FAQ
            </h2>
            <p className="text-sm text-[#64748B] mt-2">
              Clear answers on browser voice minutes, calendars, and Creem billing.
            </p>
          </div>
          <div className="space-y-4">
            {faqs.map((faq) => (
              <div key={faq.q} className="oc-card-light p-6 space-y-2">
                <h3 className="text-sm sm:text-base font-bold text-[#080D1B] flex items-center gap-2.5">
                  <HelpCircle className="w-4 h-4 text-[#6657F5] shrink-0" />
                  <span>{faq.q}</span>
                </h3>
                <p className="text-xs sm:text-sm text-[#64748B] leading-relaxed pl-6">{faq.a}</p>
              </div>
            ))}
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
};
