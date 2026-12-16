import React, { useEffect } from 'react';
import { Navbar } from '../components/Navbar';
import { Footer } from '../components/Footer';
import { Cookie, Info, Mail } from 'lucide-react';

export const CookiePolicy: React.FC = () => {
  useEffect(() => {
    document.title = 'Cookie Policy — ONCEClic';
  }, []);

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#080D1B] flex flex-col">
      <Navbar />

      <section className="bg-[#080D1B] text-white py-14 border-b border-white/10 oc-grid-dark">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#111A2D] border border-white/15 text-xs font-semibold text-[#A5B4FC]">
            <Cookie className="w-3.5 h-3.5 text-[#22D3EE]" />
            <span>Transparency &amp; Tracking</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">Cookie Policy</h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Last Updated: September 2026 &bull; Service: ONCEClic (onceclic.com)
          </p>
        </div>
      </section>

      <main className="flex-1 py-12 px-4 sm:px-6 lg:px-8 max-w-4xl mx-auto w-full">
        <div className="space-y-6 text-sm text-[#334155] leading-relaxed">
          <section className="oc-card-light p-6 sm:p-8 space-y-3">
            <h2 className="text-lg font-bold text-[#080D1B]">1. What Are Cookies and Local Storage?</h2>
            <p>
              Cookies and local browser storage are small text files or data keys stored on your device when you visit a website or web application. They help authenticate your session, remember your preferences, and maintain application functionality across page refreshes.
            </p>
          </section>

          <section className="oc-card-light p-6 sm:p-8 space-y-4">
            <h2 className="text-lg font-bold text-[#080D1B]">2. Technologies Used by ONCEClic</h2>
            <p>ONCEClic uses browser storage strictly for necessary operational functionality:</p>
            <div className="space-y-3">
              {[
                ['A. Strictly Essential & Authentication Storage', 'We use secure local storage and session tokens to maintain your authenticated login session, verify organization permissions, and protect against unauthorized access. Without these, you cannot log in or manage your dashboard.'],
                ['B. Functional & Preference Storage', 'Used to remember interface configurations, active organization selection, and UI display settings across browser sessions.'],
                ['C. Payment Processing (Creem)', 'When you initiate a checkout or upgrade your subscription, our Merchant of Record (Creem) may utilize session cookies necessary for fraud prevention, checkout security, and transaction completion.'],
              ].map(([title, desc]) => (
                <div key={title} className="bg-[#F8FAFC] border border-slate-200 rounded-xl p-4 space-y-1.5">
                  <h3 className="font-bold text-xs uppercase tracking-wider text-[#6657F5]">{title}</h3>
                  <p className="text-xs text-[#475569]">{desc}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="oc-card-light p-6 sm:p-8 space-y-3 border-[#6657F5]/30">
            <h2 className="text-lg font-bold text-[#080D1B] flex items-center gap-2">
              <Info className="w-5 h-5 text-[#6657F5] shrink-0" />
              <span>3. Analytics &amp; Advertising Trackers Notice</span>
            </h2>
            <p className="text-xs sm:text-sm text-[#475569]">
              <strong className="text-[#080D1B]">ONCEClic does not use intrusive cross-site advertising pixels or third-party marketing trackers (such as Google Analytics or Meta Pixel).</strong> We believe in minimal, clean data collection strictly focused on delivering reliable AI automation.
            </p>
          </section>

          <section className="oc-card-light p-6 sm:p-8 space-y-3">
            <h2 className="text-lg font-bold text-[#080D1B]">4. Managing Your Browser Storage &amp; Cookies</h2>
            <p>
              You can control and delete cookies and local storage through your browser settings. Please note that disabling essential storage keys may prevent you from logging into your ONCEClic account or using dashboard features.
            </p>
          </section>

          <section className="oc-card-light p-6 sm:p-8 space-y-3">
            <h2 className="text-lg font-bold text-[#080D1B] flex items-center gap-2">
              <Mail className="w-5 h-5 text-[#6657F5]" />
              <span>5. Questions &amp; Contact</span>
            </h2>
            <p>For questions regarding our Cookie Policy, please contact our team:</p>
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
