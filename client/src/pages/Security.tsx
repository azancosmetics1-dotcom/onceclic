import React, { useEffect } from 'react';
import { Navbar } from '../components/Navbar';
import { Footer } from '../components/Footer';
import { ShieldCheck, Lock, Key, Server, EyeOff, FileCode2, Mail } from 'lucide-react';

export const Security: React.FC = () => {
  useEffect(() => {
    document.title = 'Security & Trust — ONCEClic';
  }, []);

  const pillars = [
    {
      icon: Lock,
      title: 'Multi-Tenant Data Isolation',
      desc: 'All customer data, appointment schedules, and business knowledge base entries are segregated by organization IDs at the database layer.',
    },
    {
      icon: ShieldCheck,
      title: 'Role-Based Access Control (RBAC)',
      desc: 'Granular team role permissions (Owner, Manager, Employee) ensure sensitive settings, API tokens, and billing actions remain restricted to authorized members.',
    },
    {
      icon: Key,
      title: 'Server-Side Secret Isolation',
      desc: 'OAuth access tokens, API credentials, and internal provider keys are stored exclusively on backend servers and never exposed to browser clients.',
    },
    {
      icon: FileCode2,
      title: 'Cryptographic Webhook Verification',
      desc: 'Inbound payment and integration webhooks are verified using HMAC-SHA256 signatures and timestamp validation to prevent spoofing and replay attacks.',
    },
    {
      icon: EyeOff,
      title: 'AI Grounding & Anti-Injection',
      desc: 'Prompt injection defense layers and factual grounding constraints restrict AI responses to your verified knowledge base.',
    },
    {
      icon: Server,
      title: 'Merchant of Record (Creem)',
      desc: 'Credit card details and financial credentials are processed directly by Creem. ONCEClic never stores or transmits raw credit card numbers.',
    },
  ];

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#080D1B] flex flex-col">
      <Navbar />

      <section className="bg-[#080D1B] text-white py-16 sm:py-20 border-b border-white/10 oc-grid-dark">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-4">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#111A2D] border border-white/15 text-xs font-semibold text-[#22D3EE]">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Architecture &amp; Trust</span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight">
            Security &amp; Trust
          </h1>
          <p className="text-base text-slate-300 max-w-2xl">
            How ONCEClic protects your business knowledge, customer conversations, and connected calendars.
          </p>
        </div>
      </section>

      <main className="flex-1 py-16 px-4 sm:px-6 lg:px-8 max-w-4xl mx-auto w-full space-y-8">
        <section className="oc-card-light p-6 sm:p-8 space-y-3">
          <h2 className="text-lg font-bold text-[#080D1B]">Our Security Principles</h2>
          <p className="text-sm text-[#64748B] leading-relaxed">
            At <strong className="text-[#080D1B]">ONCEClic</strong>, security is built into our core architecture. We enforce strict tenant isolation, server-side credential management, and AI prompt-grounding defenses to protect your organization and customer interactions.
          </p>
        </section>

        <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {pillars.map((p) => {
            const Icon = p.icon;
            return (
              <div key={p.title} className="oc-card-light p-6 space-y-3">
                <div className="w-10 h-10 rounded-xl bg-[#6657F5]/10 text-[#6657F5] flex items-center justify-center">
                  <Icon className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-[#080D1B]">{p.title}</h3>
                <p className="text-xs sm:text-sm text-[#64748B] leading-relaxed">{p.desc}</p>
              </div>
            );
          })}
        </section>

        <section className="bg-[#080D1B] text-white rounded-2xl p-6 sm:p-8 space-y-4 shadow-oc-card">
          <h2 className="text-lg font-bold flex items-center gap-2">
            <Mail className="w-5 h-5 text-[#22D3EE]" />
            <span>Responsible Security Disclosure</span>
          </h2>
          <p className="text-sm text-slate-300 leading-relaxed">
            If you identify a security vulnerability or have a security-related question, please contact our team directly:
          </p>
          <div className="bg-[#111A2D] border border-white/10 rounded-xl p-4 text-xs font-mono">
            <span className="text-slate-400">Security Contact: </span>
            <a href="mailto:kamiabc007@gmail.com" className="text-[#22D3EE] hover:underline font-bold">
              kamiabc007@gmail.com
            </a>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
};
