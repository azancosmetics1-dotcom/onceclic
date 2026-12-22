import React, { useEffect, useState } from 'react';
import { Navbar } from '../components/Navbar';
import { Footer } from '../components/Footer';
import { Mail, Globe, Send, CheckCircle2, ShieldCheck } from 'lucide-react';

export const Contact: React.FC = () => {
  useEffect(() => {
    document.title = 'Contact ONCEClic — Support & Business Inquiries';
  }, []);

  const [submitted, setSubmitted] = useState(false);
  const [formData, setFormData] = useState({ name: '', email: '', message: '' });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name || !formData.email || !formData.message) return;
    setSubmitted(true);
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#080D1B] flex flex-col">
      <Navbar />

      <section className="bg-[#080D1B] text-white py-16 border-b border-white/10 oc-grid-dark">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-3">
          <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[#111A2D] border border-white/15 text-xs font-semibold text-[#A5B4FC]">
            <span>Support &amp; Inquiries</span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight">
            Contact ONCEClic
          </h1>
          <p className="text-slate-300 text-sm sm:text-base max-w-xl mx-auto">
            Questions about setting up your AI receptionist, calendar synchronization, or subscription? We&apos;re ready to assist.
          </p>
        </div>
      </section>

      <main className="flex-1 py-16 px-4 sm:px-6 lg:px-8 max-w-5xl mx-auto w-full">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          {/* Contact Details */}
          <div className="bg-[#080D1B] text-white rounded-2xl p-8 space-y-6 flex flex-col justify-between shadow-oc-elevated">
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-bold">Get in Touch</h2>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed mt-2">
                  Our support team assists businesses with onboarding, calendar integrations, billing questions, and product inquiries.
                </p>
              </div>

              <div className="space-y-4 pt-2">
                <div className="flex items-start gap-3.5">
                  <div className="w-10 h-10 rounded-xl bg-[#111A2D] border border-white/10 text-[#22D3EE] flex items-center justify-center shrink-0">
                    <Mail className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-xs text-slate-400 font-medium">Customer &amp; Billing Support</p>
                    <a
                      href="mailto:kamiabc007@gmail.com"
                      className="font-bold text-white hover:text-[#A5B4FC] transition text-sm"
                    >
                      kamiabc007@gmail.com
                    </a>
                  </div>
                </div>

                <div className="flex items-start gap-3.5">
                  <div className="w-10 h-10 rounded-xl bg-[#111A2D] border border-white/10 text-[#A5B4FC] flex items-center justify-center shrink-0">
                    <Globe className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-xs text-slate-400 font-medium">Platform Website</p>
                    <a
                      href="https://onceclic.com"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-bold text-white hover:text-[#A5B4FC] transition text-sm"
                    >
                      onceclic.com
                    </a>
                  </div>
                </div>
              </div>
            </div>

            <div className="pt-6 border-t border-white/10 space-y-2">
              <div className="flex items-center gap-2 text-xs text-slate-300">
                <ShieldCheck className="w-4 h-4 text-[#22D3EE] shrink-0" />
                <span>Free Plan ($0/month) &bull; No Credit Card Required</span>
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-300">
                <CheckCircle2 className="w-4 h-4 text-[#A5B4FC] shrink-0" />
                <span>Creem Merchant of Record for Payments</span>
              </div>
            </div>
          </div>

          {/* Contact Form */}
          <div className="oc-card-light p-8">
            {submitted ? (
              <div className="text-center py-12 space-y-4">
                <div className="w-14 h-14 rounded-2xl bg-[#6657F5]/10 text-[#6657F5] flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-7 h-7" />
                </div>
                <h3 className="text-xl font-bold text-[#080D1B]">Message Received</h3>
                <p className="text-xs sm:text-sm text-[#64748B] max-w-xs mx-auto leading-relaxed">
                  Thank you for reaching out to ONCEClic. Our support team will review your inquiry and reply to{' '}
                  <span className="text-[#6657F5] font-semibold">{formData.email}</span> shortly.
                </p>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-[#080D1B] mb-1.5">Your Full Name</label>
                  <input
                    type="text"
                    required
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-2.5 text-sm text-[#080D1B] focus:outline-none focus:border-[#6657F5] focus:bg-white transition"
                    placeholder="Alex Morgan"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#080D1B] mb-1.5">Your Email Address</label>
                  <input
                    type="email"
                    required
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-2.5 text-sm text-[#080D1B] focus:outline-none focus:border-[#6657F5] focus:bg-white transition"
                    placeholder="alex@business.com"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#080D1B] mb-1.5">Message / Inquiry</label>
                  <textarea
                    rows={4}
                    required
                    value={formData.message}
                    onChange={(e) => setFormData({ ...formData, message: e.target.value })}
                    className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-2.5 text-sm text-[#080D1B] focus:outline-none focus:border-[#6657F5] focus:bg-white resize-none transition"
                    placeholder="How can we assist your business?"
                  />
                </div>

                <button type="submit" className="oc-btn-primary w-full py-3 text-sm">
                  <Send className="w-4 h-4" />
                  <span>Send Message</span>
                </button>
              </form>
            )}
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
};
