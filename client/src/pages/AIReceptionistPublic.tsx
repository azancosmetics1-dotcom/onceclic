import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Navbar } from '../components/Navbar';
import { Footer } from '../components/Footer';
import {
  Mic,
  MessageSquare,
  Calendar,
  ShieldCheck,
  Clock,
  Mail,
  Code,
  ArrowRight,
  CheckCircle2,
  UserCheck,
  BookOpen,
} from 'lucide-react';

export const AIReceptionistPublic: React.FC = () => {
  useEffect(() => {
    document.title = 'AI Voice & Chat Receptionist — ONCEClic';
  }, []);

  const capabilities = [
    {
      icon: Mic,
      title: 'Browser-Based AI Voice Receptionist',
      desc: 'Visitors speak directly through their browser microphone and speakers right on your website — powered by Deepgram speech recognition and natural speech synthesis.',
    },
    {
      icon: MessageSquare,
      title: '24/7 Website Live Chat',
      desc: 'Respond instantly to website visitors at any hour, including evenings, weekends, and holidays when your team is away.',
    },
    {
      icon: BookOpen,
      title: 'Verified Business Knowledge Grounding',
      desc: 'Answers strictly from the FAQs, services, pricing, and policies stored in your ONCEClic Knowledge Base with anti-injection guardrails.',
    },
    {
      icon: Calendar,
      title: 'Real-Time Appointment Workflows',
      desc: 'Checks live slot availability against your ONCEClic Native Calendar (plus optional two-way Google Calendar sync) to prevent double-bookings.',
    },
    {
      icon: Mail,
      title: 'Pre-Call Intake & Lead Recovery',
      desc: 'Captures visitor contact details and desired service before voice sessions begin, and emails unbooked visitor enquiries to your notification inbox.',
    },
    {
      icon: UserCheck,
      title: 'Seamless Human Handoff',
      desc: 'Pauses automated replies and highlights conversations in your Unified Inbox whenever a visitor requires personal attention from your staff.',
    },
  ];

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#080D1B] flex flex-col">
      <Navbar />

      {/* Midnight Navy Hero */}
      <section className="relative bg-[#080D1B] text-white overflow-hidden oc-grid-dark border-b border-white/10">
        <div className="absolute top-0 right-1/4 w-[480px] h-[280px] bg-[#22D3EE]/10 blur-[120px] pointer-events-none" />

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20 lg:py-24 relative">
          <div className="max-w-3xl space-y-6">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#22D3EE]/10 border border-[#22D3EE]/30 text-xs font-semibold text-[#22D3EE]">
              <span className="w-2 h-2 rounded-full bg-[#22D3EE]" />
              <span>Available Now &bull; Website-Embedded AI Receptionist</span>
            </div>

            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight leading-[1.08]">
              Welcome every website visitor, day and night.
            </h1>

            <p className="text-base sm:text-lg text-slate-300 leading-relaxed max-w-2xl">
              ONCEClic embeds an intelligent voice and chat receptionist directly onto your website. It answers visitor questions from your knowledge base, collects structured enquiries, and books appointments automatically beyond normal business hours.
            </p>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
              <Link to="/signup" className="oc-btn-primary px-7 py-3.5 text-sm">
                <span>Start 14-Day Free Trial</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link to="/pricing" className="oc-btn-secondary-dark px-7 py-3.5 text-sm">
                <span>View Pricing</span>
              </Link>
            </div>

            <div className="pt-2 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-[#22D3EE]" />
                No phone number required
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-[#A5B4FC]" />
                PSTN telephone calls: Coming Soon
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Capabilities Grid */}
      <section className="py-20 bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-14">
            <span className="text-xs font-bold uppercase tracking-widest text-[#6657F5]">
              Core Capabilities
            </span>
            <h2 className="mt-2 text-3xl sm:text-4xl font-extrabold text-[#080D1B]">
              Built for accurate customer communication
            </h2>
            <p className="mt-3 text-base text-[#64748B]">
              Every capability is designed around multi-tenant isolation, predictable voice minute allowances, and real calendar availability.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {capabilities.map((cap) => {
              const Icon = cap.icon;
              return (
                <div key={cap.title} className="oc-card-light p-7 space-y-3 hover:border-[#6657F5]/40">
                  <div className="w-11 h-11 rounded-xl bg-[#6657F5]/10 text-[#6657F5] flex items-center justify-center">
                    <Icon className="w-5 h-5" />
                  </div>
                  <h3 className="text-lg font-bold text-[#080D1B]">{cap.title}</h3>
                  <p className="text-sm text-[#64748B] leading-relaxed">{cap.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Embed & Telephony Clarity Section */}
      <section className="py-20 bg-[#F8FAFC]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-2 gap-8 items-stretch">
          <div className="oc-card-light p-8 flex flex-col justify-between space-y-6">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#6657F5]">
                <Code className="w-4 h-4" />
                <span>1-Click Website Installation</span>
              </div>
              <h3 className="text-2xl font-extrabold text-[#080D1B]">
                Add to any website in minutes
              </h3>
              <p className="text-sm text-[#64748B] leading-relaxed">
                Copy your organization&apos;s embed snippet from the ONCEClic dashboard or share your hosted public chat and booking links directly with customers.
              </p>
            </div>

            <pre className="p-4 rounded-xl bg-[#080D1B] text-[#A5B4FC] font-mono text-xs overflow-x-auto border border-white/10">
{`<script>
  window.ONCECLIC_CONFIG = { orgSlug: "your-business" };
</script>
<script src="https://onceclic.com/widget.js" async></script>`}
            </pre>
          </div>

          <div className="oc-card-dark p-8 text-white flex flex-col justify-between space-y-6">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#22D3EE]">
                <ShieldCheck className="w-4 h-4" />
                <span>Transparent Channel Scope</span>
              </div>
              <h3 className="text-2xl font-extrabold">
                Browser-native voice today, PSTN on the roadmap
              </h3>
              <p className="text-sm text-slate-300 leading-relaxed">
                ONCEClic currently delivers AI voice and chat conversations directly inside your website visitor&apos;s browser. Ordinary telephone network (PSTN) calling and business phone number provisioning are currently marked Coming Soon and are not part of the active release.
              </p>
            </div>

            <div className="flex flex-wrap gap-3 pt-2">
              <Link to="/signup" className="oc-btn-primary px-6 py-3 text-sm">
                <span>Start 14-Day Free Trial</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link to="/pricing" className="oc-btn-secondary-dark px-6 py-3 text-sm">
                <span>Compare Plans</span>
              </Link>
            </div>
          </div>
        </div>
      </section>

      <Footer />
    </div>
  );
};
