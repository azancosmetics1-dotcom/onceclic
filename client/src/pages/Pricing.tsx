import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Navbar } from '../components/Navbar';
import { Footer } from '../components/Footer';
import { SUBSCRIPTION_PLANS, PaidPlanTier } from '@onceclic/shared';
import {
  Check,
  Clock,
  Mic,
  HelpCircle,
  Info,
  ShieldCheck,
  ArrowRight,
} from 'lucide-react';

export const Pricing: React.FC = () => {
  useEffect(() => {
    document.title = 'ONCEClic Pricing — Starter ($19/mo), Pro ($49/mo) & Business ($99/mo)';
  }, []);

  const paidTiers: PaidPlanTier[] = ['STARTER', 'PRO', 'BUSINESS'];

  const comparisonFeatures = [
    {
      name: 'Monthly Subscription',
      starter: '$19 / month',
      pro: '$49 / month',
      business: '$99 / month',
    },
    {
      name: 'Included AI Voice Minutes',
      starter: '249 minutes / mo',
      pro: '699 minutes / mo',
      business: '1,199 minutes / mo',
    },
    {
      name: 'Max Session Duration (Up to 7 min)',
      starter: '420 seconds',
      pro: '420 seconds',
      business: '420 seconds',
    },
    {
      name: 'Website AI Voice Receptionist (Browser)',
      starter: true,
      pro: true,
      business: true,
    },
    {
      name: 'Deepgram Flux STT + Aura TTS Pipeline',
      starter: true,
      pro: true,
      business: true,
    },
    {
      name: 'Website Live Chat & Pre-Call Intake',
      starter: true,
      pro: true,
      business: true,
    },
    {
      name: '1-Click Website Embed & Hosted Link',
      starter: true,
      pro: true,
      business: true,
    },
    {
      name: 'Verified Business Knowledge Base',
      starter: true,
      pro: true,
      business: true,
    },
    {
      name: 'Native Calendar & Google Calendar Sync',
      starter: true,
      pro: true,
      business: true,
    },
    {
      name: 'Unbooked Lead Recovery & Owner Alerts',
      starter: true,
      pro: true,
      business: true,
    },
    {
      name: 'Dashboard, Conversations & Usage Analytics',
      starter: true,
      pro: true,
      business: true,
    },
    {
      name: 'Support Level',
      starter: 'Standard Email',
      pro: 'Priority Email',
      business: 'Dedicated Priority',
    },
    {
      name: 'Business Phone Numbers & PSTN Calls',
      starter: 'Coming Soon',
      pro: 'Coming Soon',
      business: 'Coming Soon',
    },
  ];

  const faqs = [
    {
      q: 'Does ONCEClic require a phone number?',
      a: 'No phone number is required. Your AI receptionist communicates directly through the visitor’s browser microphone and speakers on your website.',
    },
    {
      q: 'How does the website AI voice agent work?',
      a: 'Visitors submit their service selection and contact details in a quick pre-call intake, then speak naturally through their browser microphone and speakers. Powered by Deepgram speech recognition, ONCEClic server-side orchestration, and Deepgram Aura speech synthesis, the assistant answers from your knowledge base and books real calendar slots (up to 7 minutes / 420 seconds per session).',
    },
    {
      q: 'What happens when my included minutes run out?',
      a: 'Usage is strictly capped at your included voice allowance (14-Day Free Trial: 199 min, Starter: 249 min/mo, Pro: 699 min/mo, Business: 1,199 min/mo) with zero surprise charges or automated overage fees. When your allowance is reached, voice sessions pause safely until your next billing cycle or until you upgrade.',
    },
    {
      q: 'Does ONCEClic support appointment booking?',
      a: 'Yes. ONCEClic includes a built-in native calendar with business hours, service durations, and double-booking prevention, plus optional two-way Google Calendar synchronization.',
    },
    {
      q: 'Are PSTN phone calls available?',
      a: 'Telephone calling and phone number purchasing are Coming Soon in a future release. ONCEClic is currently dedicated to website-embedded browser voice and chat receptionists.',
    },
    {
      q: 'Can I embed the agent on my own website?',
      a: 'Yes. Once configured in your dashboard, copy the 1-click embed snippet and paste it onto WordPress, Webflow, Shopify, Squarespace, React, or plain HTML.',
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
            <span>14-Day Free Trial &bull; No Credit Card Required</span>
          </div>
          <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight">
            Simple, transparent pricing.
          </h1>
          <p className="text-base sm:text-lg text-slate-300 max-w-2xl mx-auto">
            Start with 199 AI voice minutes free for 14 days, then choose the monthly allowance that fits your website traffic.
          </p>
        </div>
      </section>

      <main className="flex-1 py-16 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto w-full space-y-16">
        {/* Pricing Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-7 max-w-6xl mx-auto items-stretch">
          {paidTiers.map((tier) => {
            const plan = SUBSCRIPTION_PLANS[tier];
            const isPro = tier === 'PRO';
            return (
              <div
                key={tier}
                className={`rounded-2xl p-8 flex flex-col justify-between relative bg-white transition-all ${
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
                      {tier === 'STARTER'
                        ? 'Essential Website AI Receptionist'
                        : tier === 'PRO'
                        ? 'Complete AI Voice & Scheduling'
                        : 'High-Volume Organizations'}
                    </p>
                  </div>

                  <div className="flex items-baseline gap-2">
                    <span className="text-4xl font-extrabold text-[#080D1B]">${plan.priceUsd}</span>
                    <span className="text-xs font-medium text-[#64748B]">USD / month</span>
                  </div>

                  <div className="p-3 rounded-xl bg-[#F8FAFC] border border-slate-200 flex items-center gap-2 text-xs">
                    <Mic className="w-4 h-4 text-[#6657F5] shrink-0" />
                    <span className="font-bold text-[#080D1B]">
                      {plan.voiceMinutes.toLocaleString()} AI voice minutes / month
                    </span>
                  </div>

                  <Link
                    to={`/signup?plan=${tier.toLowerCase()}`}
                    className={
                      isPro
                        ? 'oc-btn-primary w-full py-3.5 text-sm'
                        : 'oc-btn-secondary-light w-full py-3.5 text-sm'
                    }
                  >
                    <span>Start 14-Day Free Trial</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>

                  <div className="border-t border-slate-100 pt-5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] mb-3">
                      Included Capabilities
                    </p>
                    <ul className="space-y-2.5 text-xs text-[#080D1B]">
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
                  Browser voice minutes &bull; Max 7 min per session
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
                14-day cardless Free Trial: 199 min &bull; Starter: 249 min/mo &bull; Pro: 699 min/mo &bull; Business: 1,199 min/mo (max 7 minutes per session). Usage is strictly capped with zero automated overage charges. Billing is processed securely by Creem.
              </p>
            </div>
          </div>
          <span className="shrink-0 text-xs font-semibold px-3 py-1.5 rounded-full bg-[#111A2D] text-[#A5B4FC] border border-white/15">
            Zero Overage Surprises
          </span>
        </div>

        {/* Comparison Table */}
        <div className="max-w-5xl mx-auto space-y-6">
          <h2 className="text-2xl sm:text-3xl font-extrabold text-[#080D1B] text-center">
            Compare Plan Capabilities
          </h2>

          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-oc-card">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-[#F8FAFC] text-[#080D1B]">
                  <th className="py-4 px-6 font-bold">Feature</th>
                  <th className="py-4 px-6 font-bold text-center">Starter ($19)</th>
                  <th className="py-4 px-6 font-bold text-center text-[#6657F5]">Pro ($49)</th>
                  <th className="py-4 px-6 font-bold text-center">Business ($99)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[#080D1B]">
                {comparisonFeatures.map((row) => (
                  <tr key={row.name} className="hover:bg-[#F8FAFC] transition">
                    <td className="py-3.5 px-6 font-medium">{row.name}</td>
                    <td className="py-3.5 px-6 text-center text-[#64748B]">
                      {typeof row.starter === 'boolean' ? (
                        <Check className="w-4 h-4 text-[#6657F5] mx-auto" />
                      ) : (
                        <span className={row.starter === 'Coming Soon' ? 'text-xs font-medium text-amber-600' : ''}>
                          {row.starter}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-6 text-center bg-[#6657F5]/[0.03]">
                      {typeof row.pro === 'boolean' ? (
                        <Check className="w-4 h-4 text-[#6657F5] mx-auto" />
                      ) : (
                        <span className={row.pro === 'Coming Soon' ? 'text-xs font-medium text-amber-600' : 'font-semibold text-[#6657F5]'}>
                          {row.pro}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-6 text-center text-[#64748B]">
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
