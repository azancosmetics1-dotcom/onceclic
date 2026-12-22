import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Navbar } from '../components/Navbar';
import { Footer } from '../components/Footer';
import {
  Globe,
  Layout,
  Sparkles,
  ArrowRight,
  Layers,
  CheckCircle2,
  Clock,
  Sliders,
  Smartphone,
  Mic,
} from 'lucide-react';

export const AIWebsiteBuilder: React.FC = () => {
  useEffect(() => {
    document.title = 'AI Website Builder (Planned) — ONCEClic';
  }, []);

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#080D1B] flex flex-col">
      <Navbar />

      {/* Dark Navy Hero Showcase */}
      <section className="relative bg-[#080D1B] text-white overflow-hidden oc-grid-dark border-b border-white/10">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[560px] h-[280px] bg-[#6657F5]/15 blur-[120px] pointer-events-none" />

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20 lg:py-24 relative">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-6 space-y-6">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/[0.06] border border-white/15 text-xs font-semibold text-[#A5B4FC]">
                <Clock className="w-3.5 h-3.5 text-[#22D3EE]" />
                <span>Planned Capability &bull; In Development</span>
              </div>

              <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight leading-[1.1]">
                Create and manage your business website with ONCEClic.
              </h1>

              <p className="text-base sm:text-lg text-slate-300 leading-relaxed max-w-xl">
                The ONCEClic AI Website Builder is being designed to help service businesses launch structured, modern websites and connect them directly with their ONCEClic AI Receptionist.
              </p>

              <div className="p-4 rounded-xl bg-[#111A2D] border border-white/10 text-xs text-slate-300 leading-relaxed max-w-xl">
                <strong className="text-white">Availability Notice:</strong> The AI Website Builder is currently in development and not yet enabled for self-serve publishing. Today, you can launch the live{' '}
                <Link to="/ai-receptionist" className="text-[#22D3EE] underline hover:text-white">
                  Website AI Receptionist
                </Link>{' '}
                on any existing website using our 1-click embed snippet or hosted link.
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
                <Link to="/signup" className="oc-btn-primary px-6 py-3.5 text-sm">
                  <span>Start with AI Receptionist</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
                <Link to="/ai-receptionist" className="oc-btn-secondary-dark px-6 py-3.5 text-sm">
                  <span>Explore AI Receptionist</span>
                </Link>
              </div>
            </div>

            {/* Concept Builder Preview Card */}
            <div className="lg:col-span-6">
              <div className="rounded-2xl bg-[#111A2D] border border-white/15 shadow-oc-elevated overflow-hidden">
                <div className="px-4 py-3 bg-[#080D1B] border-b border-white/10 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-slate-600" />
                    <span className="w-2.5 h-2.5 rounded-full bg-slate-600" />
                    <span className="w-2.5 h-2.5 rounded-full bg-slate-600" />
                    <span className="ml-2 text-xs font-mono text-slate-400">
                      builder.onceclic.com — Concept Preview
                    </span>
                  </div>
                  <span className="px-2 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider bg-[#6657F5]/20 text-[#A5B4FC] border border-[#6657F5]/30">
                    Roadmap Preview
                  </span>
                </div>

                <div className="p-5 sm:p-6 space-y-5">
                  <div className="grid grid-cols-12 gap-4">
                    {/* Sidebar Mock */}
                    <div className="col-span-4 space-y-2.5 bg-[#080D1B]/80 border border-white/10 rounded-xl p-3">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Site Sections
                      </div>
                      {['Hero & Brand', 'Services Menu', 'Booking Calendar', 'Business Hours', 'AI Receptionist'].map(
                        (item, idx) => (
                          <div
                            key={item}
                            className={`px-2.5 py-2 rounded-lg text-xs font-medium flex items-center justify-between ${
                              idx === 4
                                ? 'bg-[#6657F5]/20 text-[#A5B4FC] border border-[#6657F5]/40'
                                : 'bg-white/[0.03] text-slate-300 border border-white/5'
                            }`}
                          >
                            <span className="truncate">{item}</span>
                            {idx === 4 && <span className="w-1.5 h-1.5 rounded-full bg-[#22D3EE]" />}
                          </div>
                        )
                      )}
                    </div>

                    {/* Canvas Mock */}
                    <div className="col-span-8 bg-[#F8FAFC] text-[#080D1B] rounded-xl p-4 space-y-3 border border-white/10">
                      <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
                        <div className="flex items-center gap-2">
                          <div className="w-5 h-5 rounded bg-[#080D1B]" />
                          <span className="text-xs font-bold">Your Business Studio</span>
                        </div>
                        <span className="px-2 py-0.5 rounded bg-[#6657F5] text-white text-[10px] font-semibold">
                          Book Visit
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        <div className="h-3 w-3/4 rounded bg-[#080D1B]/85" />
                        <div className="h-2.5 w-full rounded bg-slate-300" />
                        <div className="h-2.5 w-2/3 rounded bg-slate-200" />
                      </div>
                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <div className="p-2.5 rounded-lg bg-white border border-slate-200">
                          <div className="h-2 w-14 rounded bg-[#6657F5]/60 mb-1.5" />
                          <div className="h-2 w-20 rounded bg-slate-200" />
                        </div>
                        <div className="p-2.5 rounded-lg bg-white border border-slate-200">
                          <div className="h-2 w-14 rounded bg-[#6657F5]/60 mb-1.5" />
                          <div className="h-2 w-20 rounded bg-slate-200" />
                        </div>
                      </div>
                      <div className="flex items-center justify-end pt-1">
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-[#080D1B] text-white text-[10px] font-semibold shadow">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#22D3EE]" />
                          <span>Ask AI Receptionist</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Light Section: Planned Capabilities */}
      <section className="py-20 bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-14">
            <span className="text-xs font-bold uppercase tracking-widest text-[#6657F5]">
              Designed for Modern Businesses
            </span>
            <h2 className="mt-2 text-3xl sm:text-4xl font-extrabold text-[#080D1B]">
              What the AI Website Builder is built to deliver
            </h2>
            <p className="mt-3 text-base text-[#64748B] leading-relaxed">
              Instead of stitching together separate website builders, contact forms, and booking widgets, ONCEClic unifies your online presence with your business profile.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="oc-card-light p-7 space-y-3">
              <div className="w-11 h-11 rounded-xl bg-[#6657F5]/10 text-[#6657F5] flex items-center justify-center">
                <Layout className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-bold text-[#080D1B]">Structured Business Pages</h3>
              <p className="text-sm text-[#64748B] leading-relaxed">
                Create clean, conversion-focused pages tailored for service businesses, clinics, salons, restaurants, and professional practices.
              </p>
            </div>

            <div className="oc-card-light p-7 space-y-3">
              <div className="w-11 h-11 rounded-xl bg-[#6657F5]/10 text-[#6657F5] flex items-center justify-center">
                <Sliders className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-bold text-[#080D1B]">Shared Service &amp; Hours Data</h3>
              <p className="text-sm text-[#64748B] leading-relaxed">
                Keep services, pricing, and opening hours synchronized between your website pages, booking calendar, and AI receptionist knowledge base.
              </p>
            </div>

            <div className="oc-card-light p-7 space-y-3">
              <div className="w-11 h-11 rounded-xl bg-[#6657F5]/10 text-[#6657F5] flex items-center justify-center">
                <Smartphone className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-bold text-[#080D1B]">Responsive by Default</h3>
              <p className="text-sm text-[#64748B] leading-relaxed">
                Every generated layout is planned to adapt cleanly across desktop, tablet, and mobile screens with clear calls to action.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Light Neutral Section: Connected Future Workflow */}
      <section className="py-20 bg-[#F8FAFC]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="oc-card-light p-8 sm:p-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-8">
            <div className="space-y-3 max-w-xl">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#6657F5]">
                <Layers className="w-4 h-4" />
                <span>Available Today vs. Planned</span>
              </div>
              <h2 className="text-2xl font-extrabold text-[#080D1B]">
                Start engaging visitors on your existing website today
              </h2>
              <p className="text-sm text-[#64748B] leading-relaxed">
                While the native AI Website Builder is in development, your ONCEClic account already gives you a complete website-embedded AI Voice &amp; Chat Receptionist, Knowledge Base, and Appointment Calendar.
              </p>
              <ul className="space-y-2 pt-1 text-sm text-[#080D1B]">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#6657F5] shrink-0" />
                  <span>Works on WordPress, Webflow, Shopify, Squarespace, and custom HTML</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#6657F5] shrink-0" />
                  <span>Permanent Free plan ($0/mo) &bull; Paid plans from $19/mo</span>
                </li>
              </ul>
            </div>

            <div className="flex flex-col gap-3 w-full md:w-auto shrink-0">
              <Link to="/signup" className="oc-btn-primary px-6 py-3.5 text-sm">
                <span>Get Started Free</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link to="/ai-receptionist" className="oc-btn-secondary-light px-6 py-3 text-sm">
                <Mic className="w-4 h-4 text-[#6657F5]" />
                <span>View AI Receptionist</span>
              </Link>
            </div>
          </div>
        </div>
      </section>

      <Footer />
    </div>
  );
};
