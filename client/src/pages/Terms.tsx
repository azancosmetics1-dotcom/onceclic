import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Navbar } from '../components/Navbar';
import { Footer } from '../components/Footer';
import { FileText, ShieldAlert } from 'lucide-react';

export const Terms: React.FC = () => {
  useEffect(() => {
    document.title = 'Terms of Service — ONCEClic';
  }, []);

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#080D1B] flex flex-col">
      <Navbar />

      <section className="bg-[#080D1B] text-white py-14 border-b border-white/10 oc-grid-dark">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#111A2D] border border-white/15 text-xs font-semibold text-[#A5B4FC]">
            <FileText className="w-3.5 h-3.5 text-[#22D3EE]" />
            <span>Legal Agreement</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">Terms of Service</h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Last Updated: September 2026 &bull; Service: ONCEClic (onceclic.com)
          </p>
        </div>
      </section>

      <main className="flex-1 py-12 px-4 sm:px-6 lg:px-8 max-w-4xl mx-auto w-full">
        <div className="space-y-6 text-sm text-[#334155] leading-relaxed">
          <section className="oc-card-light p-6 sm:p-8 space-y-3">
            <h2 className="text-lg font-bold text-[#080D1B]">1. Acceptance of Terms</h2>
            <p>
              These Terms of Service (&ldquo;Terms&rdquo;) constitute a binding legal agreement between you (&ldquo;User&rdquo;, &ldquo;Customer&rdquo;, or &ldquo;You&rdquo;) and <strong className="text-[#080D1B]">ONCEClic</strong> (&ldquo;ONCEClic&rdquo;, &ldquo;we&rdquo;, &ldquo;us&rdquo;, or &ldquo;our&rdquo;), governing your access to and use of the ONCEClic website at{' '}
              <a href="https://onceclic.com" className="text-[#6657F5] hover:underline font-medium">
                onceclic.com
              </a>
              , the hosted dashboard, APIs, and AI receptionist automation software (collectively, the &ldquo;Service&rdquo;).
            </p>
            <p>
              By creating an account, initiating a trial, connecting integrations, or accessing the Service, you signify your agreement to these Terms. If you do not agree to these Terms, you must not use the Service.
            </p>
          </section>

          <section className="oc-card-light p-6 sm:p-8 space-y-3">
            <h2 className="text-lg font-bold text-[#080D1B]">2. Description of ONCEClic Service</h2>
            <p>
              ONCEClic is a multi-tenant, cloud-based software platform designed to provide automated AI receptionist services for businesses. Key capabilities include:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm text-[#475569]">
              <li>24/7 interactive website chat assistant powered by large language models.</li>
              <li>Automated appointment scheduling synchronized with your connected calendar.</li>
              <li>24/7 website AI voice and live chat receptionist powered by your configured knowledge base.</li>
              <li>Custom business knowledge base retrieval and FAQ grounding.</li>
              <li>Seamless human handoff triggers when complex or sensitive inquiries arise.</li>
            </ul>
          </section>

          <section className="oc-card-light p-6 sm:p-8 space-y-3">
            <h2 className="text-lg font-bold text-[#080D1B]">3. Account Registration &amp; Security</h2>
            <p>
              To access the Service, you must register for an account using a valid email address. You are solely responsible for maintaining the confidentiality of your login credentials and for all activities that occur under your account. You agree to notify ONCEClic immediately at{' '}
              <a href="mailto:kamiabc007@gmail.com" className="text-[#6657F5] hover:underline font-medium">
                kamiabc007@gmail.com
              </a>{' '}
              of any unauthorized use or security breach.
            </p>
          </section>

          <section className="oc-card-light p-6 sm:p-8 space-y-3">
            <h2 className="text-lg font-bold text-[#080D1B]">4. Free Plan, Subscriptions &amp; Billing</h2>
            <div className="space-y-2.5 text-xs sm:text-sm">
              <p>
                <strong className="text-[#080D1B]">Permanent Free Plan ($0.00/month):</strong> All new users receive access to our permanent Free plan ($0.00/month, no credit card required), including AI Website Builder and AI chat/lead capture within Free limits (0 recurring voice minutes). Legacy 14-day trial accounts retain their original trial terms. Free accounts never automatically charge you.
              </p>
              <p>
                <strong className="text-[#080D1B]">Paid Subscription Tiers:</strong> You may choose to upgrade at any time to one of our monthly subscription tiers with included voice minutes: <strong className="text-[#080D1B]">Starter ($19 USD/month)</strong>, <strong className="text-[#080D1B]">Pro ($49 USD/month)</strong>, or <strong className="text-[#080D1B]">Business ($99 USD/month)</strong>.
              </p>
              <p>
                <strong className="text-[#080D1B]">Merchant of Record:</strong> Payments, invoicing, and recurring billing for ONCEClic subscriptions are securely processed by <strong className="text-[#080D1B]">Creem</strong>, acting as our Merchant of Record. By upgrading to a paid subscription, you agree to Creem&apos;s checkout terms and policies.
              </p>
              <p>
                <strong className="text-[#080D1B]">Renewal &amp; Cancellation:</strong> Paid subscriptions automatically renew on a monthly basis until canceled. You can cancel your subscription at any time via your dashboard billing settings. Cancellation takes effect at the end of the then-current billing period.
              </p>
              <p>
                <strong className="text-[#080D1B]">Refunds:</strong> Refund requests are handled in accordance with our{' '}
                <Link to="/refund-policy" className="text-[#6657F5] hover:underline font-medium">
                  Refund Policy
                </Link>{' '}
                and Creem&apos;s applicable Merchant of Record policies.
              </p>
            </div>
          </section>

          <section className="bg-white border border-amber-200 rounded-2xl p-6 sm:p-8 space-y-3 shadow-oc-card">
            <h2 className="text-lg font-bold text-[#080D1B] flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0" />
              <span>5. AI-Generated Output &amp; User Responsibility</span>
            </h2>
            <p>
              ONCEClic utilizes artificial intelligence and automated language processing to generate conversational responses, draft emails, and schedule bookings. You acknowledge and agree that:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm text-[#475569]">
              <li><strong className="text-[#080D1B]">Review Responsibility:</strong> You and your organization remain solely responsible for reviewing and verifying all AI-generated outputs, automated communications, appointments, and business decisions.</li>
              <li><strong className="text-[#080D1B]">No Guarantee of Accuracy:</strong> While ONCEClic enforces strict prompt-grounding and knowledge retrieval guardrails, AI systems may occasionally produce incomplete, inaccurate, or outdated information. ONCEClic does not warrant that AI output will be 100% error-free.</li>
              <li><strong className="text-[#080D1B]">Professional Advice Disclaimer:</strong> ONCEClic does not provide legal, financial, medical, or certified professional advice. The Service must not be used as a replacement for licensed human professional judgment.</li>
            </ul>
          </section>

          <section className="oc-card-light p-6 sm:p-8 space-y-3">
            <h2 className="text-lg font-bold text-[#080D1B]">6. Third-Party Integrations &amp; Permissions</h2>
            <p>
              ONCEClic allows you to connect supported third-party platforms (such as Google Calendar, when authorized by you) to facilitate appointment synchronization and configured automation. By authorizing an integration:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm text-[#475569]">
              <li>You grant ONCEClic permission to access, read, and write data within your connected accounts strictly as required to perform the requested automation.</li>
              <li>You represent that you hold all necessary authorizations from your organization and third-party service providers.</li>
              <li>You agree to comply with all applicable terms of service and developer policies of connected third-party platforms.</li>
            </ul>
          </section>

          <section className="oc-card-light p-6 sm:p-8 space-y-3">
            <h2 className="text-lg font-bold text-[#080D1B]">7. User Content &amp; Intellectual Property</h2>
            <p>
              You retain all ownership rights in the data, FAQs, business information, and customer data (&ldquo;User Content&rdquo;) you upload to ONCEClic. You grant ONCEClic a limited license to process and store your User Content solely to provide and maintain the Service.
            </p>
            <p>
              All software, source code, visual interfaces, documentation, logos, and trademarks comprising ONCEClic are the intellectual property of ONCEClic. You may not copy, reverse engineer, decompile, or create derivative works from the Service.
            </p>
          </section>

          <section className="oc-card-light p-6 sm:p-8 space-y-3">
            <h2 className="text-lg font-bold text-[#080D1B]">8. Service Availability &amp; Modifications</h2>
            <p>
              We strive to maintain continuous availability of ONCEClic. However, the Service is provided on an &ldquo;AS IS&rdquo; and &ldquo;AS AVAILABLE&rdquo; basis without warranties of uninterrupted operation. We reserve the right to modify, update, or discontinue features of the Service with reasonable notice when feasible.
            </p>
          </section>

          <section className="oc-card-light p-6 sm:p-8 space-y-3">
            <h2 className="text-lg font-bold text-[#080D1B]">9. Limitation of Liability</h2>
            <p>
              To the maximum extent permitted by applicable law, ONCEClic and its operators shall not be liable for any indirect, incidental, special, consequential, or punitive damages, or any loss of profits, revenue, data, or business opportunities arising out of or related to your use of or inability to use the Service, even if advised of the possibility of such damages.
            </p>
          </section>

          <section className="oc-card-light p-6 sm:p-8 space-y-3">
            <h2 className="text-lg font-bold text-[#080D1B]">10. Termination &amp; Contact</h2>
            <p>
              We may suspend or terminate your access to the Service if you violate these Terms or engage in abusive or illegal activities. You may terminate your account at any time by contacting support.
            </p>
            <div className="bg-[#F8FAFC] border border-slate-200 rounded-xl p-4 text-xs font-mono">
              <span className="text-[#64748B]">Support Email: </span>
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
