import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Navbar } from '../components/Navbar';
import { Footer } from '../components/Footer';
import { MessageSquare, Calendar, Globe, ArrowRight, ShieldCheck, Mic } from 'lucide-react';

export const About: React.FC = () => {
  useEffect(() => {
    document.title = 'About ONCEClic — Nabila Aslam, Owner';
  }, []);

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#080D1B] flex flex-col">
      <Navbar />

      {/* Midnight Navy Hero */}
      <section className="bg-[#080D1B] text-white py-16 sm:py-20 border-b border-white/10 oc-grid-dark">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-4">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#111A2D] border border-white/15 text-xs font-semibold text-[#A5B4FC]">
            <span>About ONCEClic</span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight">
            Intelligent infrastructure for modern businesses.
          </h1>
          <p className="text-base sm:text-lg text-slate-300 max-w-2xl leading-relaxed">
            ONCEClic is an intelligent business platform that helps businesses build their online presence and engage website visitors through AI.
          </p>
        </div>
      </section>

      <main className="flex-1 py-16 px-4 sm:px-6 lg:px-8 max-w-4xl mx-auto w-full space-y-8">
        {/* Mission */}
        <section className="oc-card-light p-6 sm:p-8 space-y-4">
          <h2 className="text-xl font-bold text-[#080D1B]">What is ONCEClic?</h2>
          <p className="text-sm text-[#64748B] leading-relaxed">
            <strong className="text-[#080D1B]">ONCEClic</strong> equips clinics, salons, restaurants, consultants, and service businesses with an integrated platform for customer communication and appointment scheduling.
          </p>
          <p className="text-sm text-[#64748B] leading-relaxed">
            Service businesses lose enquiries when visitors arrive outside business hours or when staff are focused on in-person clients. ONCEClic answers visitor questions from a verified knowledge base, collects structured enquiries, and schedules real calendar appointments 24/7 through website-embedded AI voice and live chat — alongside a planned AI Website Builder designed to unify site creation with the receptionist.
          </p>
        </section>

        {/* Owner Section */}
        <section className="oc-card-light p-6 sm:p-8 space-y-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-xl sm:text-2xl font-bold text-[#080D1B]">Nabila Aslam</h2>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-[#6657F5]/10 text-[#6657F5] border border-[#6657F5]/20 font-semibold">
              Owner of ONCEClic
            </span>
          </div>
          <p className="text-sm font-medium text-[#080D1B]">
            Nabila Aslam — Owner of ONCEClic
          </p>
          <p className="text-sm text-[#64748B] leading-relaxed">
            Founded with a focus on practical operational clarity, ONCEClic delivers grounded, multi-tenant customer communication and real-time scheduling tools without unnecessary complexity.
          </p>
        </section>

        {/* Platform Capabilities */}
        <section className="space-y-4">
          <h2 className="text-xl font-bold text-[#080D1B]">Platform Capabilities</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
            <div className="oc-card-light p-6 space-y-2.5">
              <div className="w-10 h-10 rounded-xl bg-[#6657F5]/10 text-[#6657F5] flex items-center justify-center">
                <MessageSquare className="w-5 h-5" />
              </div>
              <h3 className="font-bold text-[#080D1B] text-sm">24/7 Grounded Answers</h3>
              <p className="text-xs text-[#64748B] leading-relaxed">
                Grounded on your custom business knowledge base, services, pricing, and operating hours.
              </p>
            </div>

            <div className="oc-card-light p-6 space-y-2.5">
              <div className="w-10 h-10 rounded-xl bg-[#6657F5]/10 text-[#6657F5] flex items-center justify-center">
                <Calendar className="w-5 h-5" />
              </div>
              <h3 className="font-bold text-[#080D1B] text-sm">Real-Time Booking</h3>
              <p className="text-xs text-[#64748B] leading-relaxed">
                Checks live calendar availability, enforces buffers, and prevents double-booking automatically.
              </p>
            </div>

            <div className="oc-card-light p-6 space-y-2.5">
              <div className="w-10 h-10 rounded-xl bg-[#6657F5]/10 text-[#6657F5] flex items-center justify-center">
                <Mic className="w-5 h-5" />
              </div>
              <h3 className="font-bold text-[#080D1B] text-sm">Website AI Voice</h3>
              <p className="text-xs text-[#64748B] leading-relaxed">
                Real-time browser voice right on your website using your live knowledge base and calendar (PSTN phone numbers Coming Soon).
              </p>
            </div>
          </div>

          <div className="oc-card-light p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-slate-100 text-[#080D1B] flex items-center justify-center shrink-0">
                <Globe className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-bold text-[#080D1B] text-sm">AI Website Builder</h3>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-[#64748B] border border-slate-200">
                    Planned
                  </span>
                </div>
                <p className="text-xs text-[#64748B] mt-1">
                  In development to let businesses create and manage websites connected directly with their ONCEClic AI receptionist.
                </p>
              </div>
            </div>
            <Link to="/ai-website-builder" className="text-xs font-semibold text-[#6657F5] hover:underline shrink-0">
              Preview Roadmap &rarr;
            </Link>
          </div>
        </section>

        {/* Transparency & Trial Box */}
        <section className="bg-[#080D1B] text-white rounded-2xl p-6 sm:p-8 space-y-4 shadow-oc-elevated">
          <h2 className="text-lg font-bold flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#22D3EE]" />
            <span>Transparent Access &amp; Pricing</span>
          </h2>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            We offer three transparent monthly plans — <strong className="text-white">Starter ($19/mo)</strong>, <strong className="text-white">ONCEClic Pro ($49/mo)</strong>, and <strong className="text-white">Business ($99/mo)</strong> — with a <strong className="text-white">14-day free trial ($0, no credit card required)</strong>. Billing is handled securely through <strong className="text-white">Creem</strong> as our Merchant of Record.
          </p>
          <div className="pt-1">
            <Link to="/signup" className="oc-btn-primary px-6 py-3 text-xs">
              <span>Start 14-Day Free Trial</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
};
