import React, { useEffect } from 'react';
import { Navbar } from '../components/Navbar';
import { Footer } from '../components/Footer';
import { ShieldCheck, Lock, Database, Server, Mail } from 'lucide-react';

export const Privacy: React.FC = () => {
  useEffect(() => {
    document.title = 'Privacy Policy — ONCEClic';
  }, []);

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#080D1B] flex flex-col">
      <Navbar />

      <section className="bg-[#080D1B] text-white py-14 border-b border-white/10 oc-grid-dark">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#111A2D] border border-white/15 text-xs font-semibold text-[#A5B4FC]">
            <Lock className="w-3.5 h-3.5 text-[#22D3EE]" />
            <span>Data Protection &amp; Privacy</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">Privacy Policy</h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Last Updated: September 2026 &bull; Service: ONCEClic (onceclic.com)
          </p>
        </div>
      </section>

      <main className="flex-1 py-12 px-4 sm:px-6 lg:px-8 max-w-4xl mx-auto w-full">
        <div className="space-y-6 text-sm text-[#334155] leading-relaxed">
          <section className="oc-card-light p-6 sm:p-8 space-y-3">
            <h2 className="text-lg font-bold text-[#080D1B]">1. Introduction</h2>
            <p>
              This Privacy Policy explains how <strong className="text-[#080D1B]">ONCEClic</strong> (&ldquo;ONCEClic&rdquo;, &ldquo;we&rdquo;, &ldquo;us&rdquo;, or &ldquo;our&rdquo;) collects, uses, processes, and protects information when you access our website (
              <a href="https://onceclic.com" className="text-[#6657F5] hover:underline font-medium">
                onceclic.com
              </a>
              ) and use our AI receptionist software services.
            </p>
            <p>
              We are committed to maintaining transparent, responsible data practices and protecting the privacy of your organization and customer interactions.
            </p>
          </section>

          <section className="oc-card-light p-6 sm:p-8 space-y-4">
            <h2 className="text-lg font-bold text-[#080D1B]">2. Information We Collect</h2>
            <p>We collect information necessary to provide, secure, and operate the ONCEClic platform:</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs sm:text-sm">
              <div className="bg-[#F8FAFC] p-4 rounded-xl border border-slate-200 space-y-1.5">
                <h3 className="font-bold text-[#080D1B] flex items-center gap-2">
                  <Database className="w-4 h-4 text-[#6657F5]" />
                  <span>Account &amp; Organization Data</span>
                </h3>
                <p className="text-[#64748B] text-xs">
                  User name, business email address, hashed passwords, organization name, timezone, business hours, and member roles.
                </p>
              </div>

              <div className="bg-[#F8FAFC] p-4 rounded-xl border border-slate-200 space-y-1.5">
                <h3 className="font-bold text-[#080D1B] flex items-center gap-2">
                  <Lock className="w-4 h-4 text-[#6657F5]" />
                  <span>Knowledge Base &amp; Business FAQs</span>
                </h3>
                <p className="text-[#64748B] text-xs">
                  Service descriptions, pricing info, policies, and FAQs uploaded to train and ground your AI receptionist.
                </p>
              </div>

              <div className="bg-[#F8FAFC] p-4 rounded-xl border border-slate-200 space-y-1.5">
                <h3 className="font-bold text-[#080D1B] flex items-center gap-2">
                  <Server className="w-4 h-4 text-[#6657F5]" />
                  <span>Appointments &amp; Inquiries</span>
                </h3>
                <p className="text-[#64748B] text-xs">
                  Customer contact information, appointment booking requests, chat transcripts, and email inquiry threads.
                </p>
              </div>

              <div className="bg-[#F8FAFC] p-4 rounded-xl border border-slate-200 space-y-1.5">
                <h3 className="font-bold text-[#080D1B] flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#6657F5]" />
                  <span>Integration Tokens &amp; Technical Logs</span>
                </h3>
                <p className="text-[#64748B] text-xs">
                  OAuth authorization tokens for connected tools, API request logs, IP addresses, browser user-agents, and diagnostic metrics.
                </p>
              </div>
            </div>
          </section>

          <section className="oc-card-light p-6 sm:p-8 space-y-3">
            <h2 className="text-lg font-bold text-[#080D1B]">3. How We Use Your Information</h2>
            <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm text-[#475569]">
              <li><strong className="text-[#080D1B]">Core Service Operation:</strong> Generating accurate AI receptionist replies, scheduling appointments, and managing email drafts.</li>
              <li><strong className="text-[#080D1B]">Authentication &amp; Security:</strong> Authenticating users, verifying email addresses, and enforcing role-based permissions.</li>
              <li><strong className="text-[#080D1B]">Integration Synchronization:</strong> Connecting with authorized integrations such as Google Calendar when explicitly enabled by your organization.</li>
              <li><strong className="text-[#080D1B]">Abuse Prevention &amp; Rate Limiting:</strong> Detecting prompt injection attempts, preventing automated spam, and ensuring platform integrity.</li>
              <li><strong className="text-[#080D1B]">Customer Support:</strong> Assisting you with technical configuration, troubleshooting, or billing inquiries.</li>
            </ul>
          </section>

          <section className="oc-card-light p-6 sm:p-8 space-y-3">
            <h2 className="text-lg font-bold text-[#080D1B]">4. Third-Party Service Providers</h2>
            <p>We share data with third-party service providers only as strictly necessary to deliver specific application functionality:</p>
            <div className="space-y-2.5 text-xs sm:text-sm pt-1">
              {[
                ['Supabase', 'Provides secure database storage, row-level tenant isolation, and core user authentication.'],
                ['Railway & Netlify', 'Host the secure backend API server and static web frontend client.'],
                ['OpenAI / AI Providers', 'Processes user queries and business knowledge context to generate conversational receptionist responses.'],
                ['Creem', 'Acts as our Merchant of Record, processing payments, invoices, taxes, and subscription management for paid accounts (with legacy support for historical Paddle subscribers).'],
                ['Resend', 'Delivers transactional emails, such as account verification and system notifications.'],
                ['Composio', 'Facilitates secure tool integration connectivity when authorized by your account.'],
              ].map(([name, desc]) => (
                <div key={name} className="bg-[#F8FAFC] p-3.5 rounded-xl border border-slate-200">
                  <span className="font-bold text-[#080D1B]">{name}: </span>
                  <span className="text-[#475569]">{desc}</span>
                </div>
              ))}
            </div>
          </section>

          <section className="oc-card-light p-6 sm:p-8 space-y-3">
            <h2 className="text-lg font-bold text-[#080D1B]">5. Multi-Tenant Data Isolation</h2>
            <p>
              ONCEClic is built with strict multi-tenant architecture. Your business profile, customer inquiries, appointment schedules, and knowledge base documents are segregated by unique organization identifiers. Data from one organization is never visible or accessible to other organizations.
            </p>
          </section>

          <section className="oc-card-light p-6 sm:p-8 space-y-3">
            <h2 className="text-lg font-bold text-[#080D1B]">6. Data Retention &amp; User Rights</h2>
            <p>
              We retain your account data for as long as your organization maintains an active account with ONCEClic. You have the right to access, update, export, or request the deletion of your account and customer data at any time by contacting our support team.
            </p>
          </section>

          <section className="oc-card-light p-6 sm:p-8 space-y-3">
            <h2 className="text-lg font-bold text-[#080D1B] flex items-center gap-2">
              <Mail className="w-5 h-5 text-[#6657F5]" />
              <span>7. Privacy Inquiries &amp; Contact</span>
            </h2>
            <p>If you have any questions about this Privacy Policy or wish to exercise your data protection rights, please contact:</p>
            <div className="bg-[#F8FAFC] border border-slate-200 rounded-xl p-4 text-xs font-mono">
              <span className="text-[#64748B]">Privacy Support: </span>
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
