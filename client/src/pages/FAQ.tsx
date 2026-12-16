import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Navbar } from '../components/Navbar';
import { Footer } from '../components/Footer';
import { HelpCircle, ChevronDown, ChevronUp, ArrowRight } from 'lucide-react';

interface FAQItem {
  category: string;
  question: string;
  answer: React.ReactNode;
}

export const FAQ: React.FC = () => {
  useEffect(() => {
    document.title = 'Frequently Asked Questions (FAQ) — ONCEClic';
  }, []);

  const [openIndex, setOpenIndex] = useState<number | null>(0);

  const faqs: FAQItem[] = [
    {
      category: 'General',
      question: 'What is ONCEClic?',
      answer:
        'ONCEClic is an intelligent business platform built for clinics, salons, restaurants, consultants, and service businesses. Today it provides a website-embedded AI voice and chat receptionist with automated appointment scheduling, alongside an upcoming AI Website Builder.',
    },
    {
      category: 'General',
      question: 'What does the AI Receptionist do today?',
      answer:
        'ONCEClic provides 24/7 website AI voice and live chat reception grounded on your custom business knowledge base, automates appointment scheduling with our built-in calendar and optional Google Calendar sync, emails unbooked leads after 7-minute voice sessions, and supports human handoff in your inbox.',
    },
    {
      category: 'Products',
      question: 'Is the AI Website Builder available now?',
      answer:
        'The AI Website Builder is currently in development as a planned capability. Today, you can embed the live ONCEClic AI Receptionist onto any existing website (WordPress, Webflow, Shopify, Squarespace, or custom HTML) using a single script snippet or share your hosted chat and booking links.',
    },
    {
      category: 'Products',
      question: 'Does the AI Receptionist answer ordinary telephone (PSTN) calls?',
      answer:
        'No. ONCEClic currently operates through your website visitor’s browser microphone, speakers, and chat interface — no phone number is needed. PSTN phone calling and phone number purchasing are marked Coming Soon.',
    },
    {
      category: 'Pricing & Trial',
      question: 'What is the 14-day free trial?',
      answer:
        'All new accounts receive 14-day trial access to ONCEClic at $0 cost with 199 AI voice minutes included. You can configure your knowledge base, test the live website voice and chat receptionist, configure your calendar, and experience automated booking during your trial.',
    },
    {
      category: 'Pricing & Trial',
      question: 'Do I need a credit card to start the free trial?',
      answer:
        'No. No credit card or payment information is required to start your 14-day free trial.',
    },
    {
      category: 'Pricing & Trial',
      question: 'How much does ONCEClic cost?',
      answer:
        'We offer three transparent monthly tiers: Starter ($19/mo, 249 AI voice minutes/month), ONCEClic Pro ($49/mo, 699 AI voice minutes/month), and Business ($99/mo, 1,199 AI voice minutes/month), plus a 14-day cardless free trial with 199 AI voice minutes (max 7 minutes per session).',
    },
    {
      category: 'Pricing & Trial',
      question: 'What happens when my free trial ends?',
      answer:
        'When your 14-day trial ends, you are never automatically charged. You can choose whether to upgrade to Starter ($19/mo), Pro ($49/mo), or Business ($99/mo). If you choose not to upgrade, your settings and knowledge base remain safely preserved.',
    },
    {
      category: 'Billing & Merchant of Record',
      question: 'How does billing work and what is Creem?',
      answer:
        'Creem acts as our Merchant of Record for all paid transactions, handling payment processing, invoicing, sales tax/VAT compliance, and subscription billing securely.',
    },
    {
      category: 'Billing & Merchant of Record',
      question: 'Can I cancel my subscription anytime?',
      answer:
        'Yes. You can cancel your subscription anytime from the Billing tab in your dashboard. When canceled, your subscription remains active until the end of your current paid monthly cycle with no future renewals.',
    },
    {
      category: 'Billing & Merchant of Record',
      question: 'How do refunds work?',
      answer: (
        <span>
          Refund requests are evaluated in accordance with our{' '}
          <Link to="/refund-policy" className="text-[#6657F5] font-medium hover:underline">
            Refund Policy
          </Link>{' '}
          and Creem’s applicable Merchant of Record policies. If you have any billing concerns, contact{' '}
          <a href="mailto:kamiabc007@gmail.com" className="text-[#6657F5] font-medium hover:underline">
            kamiabc007@gmail.com
          </a>
          .
        </span>
      ),
    },
    {
      category: 'AI & Accuracy',
      question: 'Is the AI always 100% correct?',
      answer:
        'No artificial intelligence system is infallible. However, ONCEClic enforces strict prompt-grounding and knowledge retrieval guardrails so responses derive from the information you provide in your business profile and FAQs. Business owners should periodically review AI logs.',
    },
    {
      category: 'Integrations',
      question: 'What integrations are currently available?',
      answer:
        'ONCEClic currently supports website-embedded browser AI voice and live chat widgets, ONCEClic Native Calendar (with optional two-way Google Calendar synchronization), and automated appointment & unbooked-lead email alerts. PSTN phone numbers, Business Email answering, Instagram DMs, and Facebook Messenger are marked Coming Soon.',
    },
  ];

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#080D1B] flex flex-col">
      <Navbar />

      <section className="bg-[#080D1B] text-white py-16 sm:py-20 border-b border-white/10 oc-grid-dark">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-4">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#111A2D] border border-white/15 text-xs font-semibold text-[#22D3EE]">
            <HelpCircle className="w-3.5 h-3.5" />
            <span>Answers &amp; Guidance</span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight">
            Frequently Asked Questions
          </h1>
          <p className="text-base text-slate-300 max-w-2xl">
            Clear answers about the ONCEClic Website AI Receptionist, upcoming AI Website Builder, 14-day free trial, and billing.
          </p>
        </div>
      </section>

      <main className="flex-1 py-16 px-4 sm:px-6 lg:px-8 max-w-4xl mx-auto w-full space-y-12">
        <div className="space-y-3">
          {faqs.map((faq, index) => {
            const isOpen = openIndex === index;
            return (
              <div key={faq.question} className="oc-card-light overflow-hidden">
                <button
                  type="button"
                  onClick={() => setOpenIndex(isOpen ? null : index)}
                  className="w-full text-left p-5 sm:p-6 flex items-center justify-between gap-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6657F5]"
                  aria-expanded={isOpen}
                >
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="text-[10px] uppercase font-bold text-[#6657F5] bg-[#6657F5]/10 px-2 py-0.5 rounded border border-[#6657F5]/20 shrink-0">
                      {faq.category}
                    </span>
                    <h2 className="text-sm sm:text-base font-bold text-[#080D1B]">{faq.question}</h2>
                  </div>
                  {isOpen ? (
                    <ChevronUp className="w-5 h-5 text-[#6657F5] shrink-0" />
                  ) : (
                    <ChevronDown className="w-5 h-5 text-[#64748B] shrink-0" />
                  )}
                </button>
                {isOpen && (
                  <div className="px-5 sm:px-6 pb-6 pt-3 text-sm text-[#64748B] leading-relaxed border-t border-slate-100">
                    {faq.answer}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* CTA Banner */}
        <div className="bg-[#080D1B] text-white rounded-2xl p-8 text-center space-y-4 shadow-oc-elevated">
          <h2 className="text-2xl font-extrabold">Still have questions?</h2>
          <p className="text-sm text-slate-300 max-w-md mx-auto">
            Our support team can help you configure your AI receptionist, calendar, or billing plan.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            <Link to="/contact" className="oc-btn-secondary-dark px-6 py-3 text-xs w-full sm:w-auto">
              Contact Support
            </Link>
            <Link to="/signup" className="oc-btn-primary px-6 py-3 text-xs w-full sm:w-auto">
              <span>Start 14-Day Free Trial</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
};
