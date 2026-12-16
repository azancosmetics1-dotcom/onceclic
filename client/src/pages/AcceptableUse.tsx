import React, { useEffect } from 'react';
import { Navbar } from '../components/Navbar';
import { Footer } from '../components/Footer';
import { ShieldAlert, Ban, Mail } from 'lucide-react';

export const AcceptableUse: React.FC = () => {
  useEffect(() => {
    document.title = 'Acceptable Use Policy — ONCEClic';
  }, []);

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#080D1B] flex flex-col">
      <Navbar />

      <section className="bg-[#080D1B] text-white py-14 border-b border-white/10 oc-grid-dark">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#111A2D] border border-white/15 text-xs font-semibold text-[#A5B4FC]">
            <ShieldAlert className="w-3.5 h-3.5 text-[#22D3EE]" />
            <span>Platform Guidelines</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">Acceptable Use Policy</h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Last Updated: September 2026 &bull; Service: ONCEClic (onceclic.com)
          </p>
        </div>
      </section>

      <main className="flex-1 py-12 px-4 sm:px-6 lg:px-8 max-w-4xl mx-auto w-full">
        <div className="space-y-6 text-sm text-[#334155] leading-relaxed">
          <section className="oc-card-light p-6 sm:p-8 space-y-3">
            <h2 className="text-lg font-bold text-[#080D1B]">1. Purpose &amp; Applicability</h2>
            <p>
              This Acceptable Use Policy (&ldquo;AUP&rdquo;) defines acceptable practices when utilizing <strong className="text-[#080D1B]">ONCEClic</strong> (&ldquo;ONCEClic&rdquo;, &ldquo;we&rdquo;, &ldquo;us&rdquo;, or &ldquo;our&rdquo;) services, APIs, AI receptionist bots, and dashboard tools. This policy ensures the security, reliability, and lawful operation of the platform for all tenants and their customers.
            </p>
          </section>

          <section className="oc-card-light p-6 sm:p-8 space-y-4">
            <h2 className="text-lg font-bold text-[#080D1B] flex items-center gap-2">
              <Ban className="w-5 h-5 text-rose-600" />
              <span>2. Strictly Prohibited Uses</span>
            </h2>
            <p>You agree not to use ONCEClic to engage in, foster, or promote any of the following activities:</p>
            <div className="space-y-2.5 text-xs sm:text-sm">
              {[
                ['Illegal or Fraudulent Activity', 'Violating any applicable local, national, or international laws, perpetrating financial fraud, identity theft, or deceptive business practices.'],
                ['Spam, Phishing & Unsolicited Communications', 'Using the AI email or messaging features to send unsolicited commercial emails, mass spam, credential harvesting schemes, or phishing attacks.'],
                ['Impersonation & Deception', 'Misrepresenting your business identity, falsely claiming affiliations with other entities or government bodies, or attempting to mislead consumers.'],
                ['Malicious Content & Exploits', 'Uploading viruses, malware, trojans, ransomware, or scripts intended to disrupt or damage systems.'],
                ['AI Abuse & Guardrail Bypass', 'Conducting adversarial prompt injection attacks, jailbreaking attempts, automated scraping loops, or attempting to bypass AI usage and token limits.'],
                ['Subscription & Access Control Evasion', 'Attempting to bypass authentication mechanisms, multi-tenant isolation boundaries, or subscription billing gates.'],
              ].map(([title, desc]) => (
                <div key={title} className="bg-[#F8FAFC] p-3.5 rounded-xl border border-slate-200">
                  <span className="font-bold text-rose-600">{title}: </span>
                  <span className="text-[#475569]">{desc}</span>
                </div>
              ))}
            </div>
          </section>

          <section className="oc-card-light p-6 sm:p-8 space-y-3">
            <h2 className="text-lg font-bold text-[#080D1B]">3. Business Content &amp; Knowledge Responsibility</h2>
            <p>
              You are responsible for ensuring that all knowledge base documents, business FAQs, and service descriptions uploaded to your ONCEClic receptionist are accurate, lawful, and do not infringe on third-party intellectual property or privacy rights.
            </p>
          </section>

          <section className="oc-card-light p-6 sm:p-8 space-y-3">
            <h2 className="text-lg font-bold text-[#080D1B]">4. Enforcement &amp; Account Actions</h2>
            <p>
              ONCEClic reserves the right to investigate potential violations of this policy. If a violation is identified, we may issue a warning, temporarily suspend access, or terminate the offending organization&apos;s account immediately without prior notice.
            </p>
          </section>

          <section className="oc-card-light p-6 sm:p-8 space-y-3">
            <h2 className="text-lg font-bold text-[#080D1B] flex items-center gap-2">
              <Mail className="w-5 h-5 text-[#6657F5]" />
              <span>5. Reporting Violations</span>
            </h2>
            <p>If you suspect that an ONCEClic account or hosted bot is being used in violation of this Acceptable Use Policy, please notify us immediately:</p>
            <div className="bg-[#F8FAFC] border border-slate-200 rounded-xl p-4 text-xs font-mono">
              <span className="text-[#64748B]">Abuse Reporting: </span>
              <a href="mailto:kamiabc007@gmail.com" className="text-[#6657F5] hover:underline font-bold">
                kamiabc007@gmail.com
              </a>
            </div>
          </section>
        </div>
      </main>

      <Footer />
    </div>
  );
};
