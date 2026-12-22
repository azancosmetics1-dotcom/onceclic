import React, { useEffect } from 'react';
import { Navbar } from '../components/Navbar';
import { Footer } from '../components/Footer';
import { ShieldCheck, Mail, FileText, CheckCircle2 } from 'lucide-react';

export const RefundPolicy: React.FC = () => {
  useEffect(() => {
    document.title = 'Refund Policy — ONCEClic';
  }, []);

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#080D1B] flex flex-col">
      <Navbar />

      <section className="bg-[#080D1B] text-white py-14 border-b border-white/10 oc-grid-dark">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#111A2D] border border-white/15 text-xs font-semibold text-[#A5B4FC]">
            <FileText className="w-3.5 h-3.5 text-[#22D3EE]" />
            <span>Legal &amp; Billing Policy</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">Refund Policy</h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Last Updated: September 2026 &bull; Service: ONCEClic (onceclic.com)
          </p>
        </div>
      </section>

      <main className="flex-1 py-12 px-4 sm:px-6 lg:px-8 max-w-4xl mx-auto w-full">
        <div className="space-y-6 text-sm text-[#334155] leading-relaxed">
          <div className="bg-[#080D1B] text-white rounded-2xl p-6 sm:p-8 shadow-oc-card space-y-3">
            <h2 className="text-base font-bold flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#22D3EE]" />
              <span>Core Billing &amp; Free Plan Transparency</span>
            </h2>
            <ul className="space-y-2 text-xs sm:text-sm text-slate-300">
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#22D3EE] shrink-0 mt-0.5" />
                <span><strong className="text-white">Permanent Free Plan ($0/mo):</strong> All new accounts start on our permanent Free plan ($0.00/month) with AI Website Builder and AI chat/lead capture within Free limits (0 recurring voice minutes). No credit card is required.</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#22D3EE] shrink-0 mt-0.5" />
                <span><strong className="text-white">No Automatic Charges:</strong> Free accounts never automatically convert into a paid charge. Paid subscriptions begin only if you choose to manually upgrade to a paid plan (Starter $19/mo, Pro $49/mo, Business $99/mo).</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#22D3EE] shrink-0 mt-0.5" />
                <span><strong className="text-white">Merchant of Record:</strong> Creem acts as the online Merchant of Record for paid transactions on ONCEClic (with historical transactions supported for existing Paddle customers).</span>
              </li>
            </ul>
          </div>

          <section className="oc-card-light p-6 sm:p-8 space-y-3">
            <h2 className="text-lg font-bold text-[#080D1B]">1. Free Plan &amp; Non-Automatic Conversion</h2>
            <p>
              ONCEClic provides a permanent Free plan ($0.00/month) for businesses to build and publish a website, capture leads, and run AI chat within Free limits (0 recurring voice minutes; paid voice plans begin with Starter). Legacy 14-day free trial accounts retain their original trial terms and allowance until their trial concludes.
            </p>
            <p>
              Because the Free plan (and any legacy trial) requires no credit card or payment credentials at signup, <strong className="text-[#080D1B]">your account will never automatically convert into a paid charge</strong>. When a legacy trial concludes or a paid subscription is canceled, your account transitions to the permanent Free plan while preserving your configuration, business hours, and knowledge base.
            </p>
          </section>

          <section className="oc-card-light p-6 sm:p-8 space-y-3">
            <h2 className="text-lg font-bold text-[#080D1B]">2. Upgrades, Recurring Renewal &amp; Pricing</h2>
            <p>You may subscribe or upgrade to any of our published monthly plans at any time:</p>
            <ul className="list-disc pl-5 space-y-1 text-xs sm:text-sm text-[#475569]">
              <li><strong className="text-[#080D1B]">Free:</strong> $0.00 USD per month (permanent monthly plan with 1 AI-powered website and AI receptionist chat).</li>
              <li><strong className="text-[#080D1B]">Starter:</strong> $19.00 USD per month (includes 2 websites, 1 custom domain, and 199 AI voice minutes/month).</li>
              <li><strong className="text-[#080D1B]">Pro:</strong> $49.00 USD per month (includes 5 websites, 5 custom domains, and 399 AI voice minutes/month).</li>
              <li><strong className="text-[#080D1B]">Business:</strong> $99.00 USD per month (includes 15 websites, 15 custom domains, and 699 AI voice minutes/month).</li>
            </ul>
            <p>
              <strong className="text-[#080D1B]">Recurring Renewal:</strong> Upgrades require completing checkout through our Merchant of Record, <strong className="text-[#080D1B]">Creem</strong>. Paid subscriptions renew automatically on a recurring monthly billing cycle on the same calendar day each month until you cancel.
            </p>
          </section>

          <section className="oc-card-light p-6 sm:p-8 space-y-3">
            <h2 className="text-lg font-bold text-[#080D1B]">3. Cancellation Policy &amp; When Access Ends</h2>
            <p>
              You may cancel your subscription at any time without fees or penalties through the <strong className="text-[#080D1B]">Billing</strong> section of your dashboard or directly through the Creem Customer Portal.
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm text-[#475569]">
              <li><strong className="text-[#080D1B]">Access Until Cycle End:</strong> Cancellation schedules the termination at the end of your then-current paid billing period. You retain full access to all features, included voice minutes, and AI receptionist services through the end of the paid cycle.</li>
              <li><strong className="text-[#080D1B]">No Subsequent Charges:</strong> No further monthly charges will occur once cancellation is scheduled.</li>
              <li><strong className="text-[#080D1B]">Data Preservation:</strong> Your account settings, prompt instructions, widget configurations, and knowledge documents remain saved and will not be deleted.</li>
            </ul>
          </section>

          <section className="oc-card-light p-6 sm:p-8 space-y-4">
            <h2 className="text-lg font-bold text-[#080D1B]">4. Refund Policy &amp; Eligible Conditions</h2>
            <p>Our order processing and recurring billing are conducted by our Merchant of Record, <strong className="text-[#080D1B]">Creem</strong>. Creem and ONCEClic evaluate refund inquiries under the following principles:</p>
            <div className="space-y-3 text-xs sm:text-sm">
              {[
                ['A. Technical Failure or Inability to Deliver Service (14-Day Window)', 'If you encounter a verified critical service defect or platform outage that our technical team cannot resolve within 14 calendar days of your initial paid upgrade, you are eligible for a 100% full refund of the initial subscription charge.'],
                ['B. Duplicate Charges and Billing Mistakes', 'If you are erroneously billed twice, experience a duplicate transaction, or are charged after a confirmed cancellation timestamp, please contact us immediately. Verified erroneous and duplicate charges are 100% refunded to your original payment method.'],
                ['C. Partial-Month & Mid-Cycle Cancellations', 'Because subscriptions remain fully operational until the end of the paid monthly billing period upon cancellation, we do not automatically offer prorated partial-period refunds for voluntary mid-cycle cancellation, except where required by applicable statutory consumer protection law.'],
                ['D. Statutory Consumer Rights', 'Nothing in this policy limits, modifies, or excludes your statutory consumer rights under applicable local laws (including the statutory right of withdrawal available to consumers in the European Union and the United Kingdom within 14 days of purchase).'],
              ].map(([title, body]) => (
                <div key={title} className="bg-[#F8FAFC] p-4 rounded-xl border border-slate-200">
                  <p className="font-bold text-[#080D1B]">{title}</p>
                  <p className="text-[#475569] mt-1">{body}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="oc-card-light p-6 sm:p-8 space-y-3">
            <h2 className="text-lg font-bold text-[#080D1B] flex items-center gap-2">
              <Mail className="w-5 h-5 text-[#6657F5]" />
              <span>5. How to Submit a Refund or Billing Request</span>
            </h2>
            <p>To request a refund, report an unexpected charge, or inquire about an existing transaction, please contact our support team promptly:</p>
            <div className="bg-[#F8FAFC] border border-slate-200 rounded-xl p-4 text-xs font-mono space-y-1">
              <p className="text-[#64748B]">Support Contact Email:</p>
              <a href="mailto:kamiabc007@gmail.com" className="text-[#6657F5] hover:underline font-bold text-sm">
                kamiabc007@gmail.com
              </a>
              <p className="text-[#64748B] text-[11px] pt-1">
                Please include: (1) Your registered account email address, (2) Your organization name, and (3) The transaction date or receipt ID from Creem.
              </p>
            </div>
            <p className="text-xs text-[#64748B]">
              We review and acknowledge all billing inquiries within 24–48 business hours. Approved refunds are credited directly back to the original payment method by our Merchant of Record.
            </p>
          </section>
        </div>
      </main>

      <Footer />
    </div>
  );
};
