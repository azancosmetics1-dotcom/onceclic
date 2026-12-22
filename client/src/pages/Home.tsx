import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Navbar } from '../components/Navbar';
import { Footer } from '../components/Footer';
import { SUBSCRIPTION_PLANS, PaidPlanTier } from '@onceclic/shared';
import {
  ArrowRight,
  Globe,
  Mic,
  MessageSquare,
  Calendar,
  BookOpen,
  ShieldCheck,
  CheckCircle2,
  Clock,
  Send,
  Layers,
  UserCheck,
  Code,
  Sparkles,
  ChevronDown,
  ChevronUp,
  Check,
  Layout,
  Sliders,
} from 'lucide-react';

export const Home: React.FC = () => {
  useEffect(() => {
    document.title = 'ONCEClic — Your Business, Powered by Intelligence';
  }, []);

  // Hero showcase tab: receptionist vs builder concept
  const [heroTab, setHeroTab] = useState<'receptionist' | 'builder'>('receptionist');

  // Interactive sample chat demo inside AI Receptionist section / Hero
  const [demoInput, setDemoInput] = useState('');
  const [demoMessages, setDemoMessages] = useState<Array<{ role: 'user' | 'ai'; text: string }>>([
    {
      role: 'ai',
      text: 'Hello, welcome to Apex Dental & Wellness. I am Luna, the website AI receptionist. How can I assist you today?',
    },
  ]);

  // Interactive UI showcase tab
  const [showcaseTab, setShowcaseTab] = useState<'voice' | 'calendar' | 'inbox' | 'knowledge'>('voice');

  // FAQ accordion
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const handleDemoSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!demoInput.trim()) return;

    const userText = demoInput.trim();
    setDemoMessages((prev) => [...prev, { role: 'user', text: userText }]);
    setDemoInput('');

    setTimeout(() => {
      let reply =
        'We are open Monday through Friday from 9:00 AM to 5:00 PM. I can answer questions about our services or check open appointment times for you.';
      if (/book|appointment|schedule|slot|time/i.test(userText)) {
        reply =
          'I can check live availability for you. We have openings this Tuesday at 10:00 AM and 2:00 PM. Which time would you prefer?';
      } else if (/price|cost|fee|how much/i.test(userText)) {
        reply =
          'Initial consultations are complimentary, and standard checkups start at $95. Would you like me to reserve a time for you?';
      }
      setDemoMessages((prev) => [...prev, { role: 'ai', text: reply }]);
    }, 450);
  };

  const homeFaqs = [
    {
      q: 'What can I use on ONCEClic today?',
      a: 'ONCEClic combines our AI Website Builder (generate, edit, and publish multi-page business websites) with our Website AI Receptionist (browser-based AI voice and live text chat, knowledge base grounding, appointment booking, and lead capture) in one unified platform.',
    },
    {
      q: 'How do the AI Website Builder and AI Receptionist work together?',
      a: 'When you publish a website with ONCEClic, you can toggle your organization’s AI Receptionist widget on or off with one click — sharing the same business profile, knowledge base, and appointment calendar under one ONCEClic subscription.',
    },
    {
      q: 'Does the AI Receptionist answer ordinary telephone calls?',
      a: 'No. ONCEClic currently operates directly through your website visitor’s browser microphone, speakers, and chat interface. Traditional PSTN phone calling and business phone numbers are marked Coming Soon.',
    },
    {
      q: 'How does appointment scheduling work?',
      a: 'ONCEClic includes a built-in native calendar with configurable business hours, service durations, calendar blocks, and double-booking prevention, plus optional two-way Google Calendar synchronization.',
    },
    {
      q: 'How are AI voice minutes and website plans billed?',
      a: 'ONCEClic offers four unified monthly plans: Free ($0/mo permanent monthly plan), Starter ($19/mo, 199 voice min/mo), Pro ($49/mo, 399 voice min/mo), and Business ($99/mo, 699 voice min/mo), with a 7-minute (420-second) max session duration and zero overage fees.',
    },
    {
      q: 'Who handles payments and subscriptions?',
      a: 'All paid subscriptions are processed securely by Creem, our Merchant of Record. You can start on the Free plan ($0/month) with no credit card required and upgrade or cancel anytime from your Billing dashboard.',
    },
  ];

  const paidTiers: PaidPlanTier[] = ['STARTER', 'PRO', 'BUSINESS'];

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#080D1B] flex flex-col">
      <Navbar />

      {/* 1. PREMIUM HERO SECTION (MIDNIGHT NAVY) */}
      <section className="relative bg-[#080D1B] text-white overflow-hidden oc-grid-dark border-b border-white/10">
        <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-[720px] h-[340px] bg-[#6657F5]/20 blur-[130px] pointer-events-none" />
        <div className="absolute bottom-0 right-10 w-[380px] h-[240px] bg-[#22D3EE]/10 blur-[120px] pointer-events-none" />

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-16 pb-20 lg:pt-24 lg:pb-28 relative">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-10 items-center">
            {/* Hero Copy */}
            <div className="lg:col-span-6 space-y-6 text-center lg:text-left">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#111A2D] border border-white/15 text-xs font-medium text-[#A5B4FC]">
                <span className="w-2 h-2 rounded-full bg-[#22D3EE]" />
                <span>AI Website Builder + AI Receptionist &bull; One Unified Platform</span>
              </div>

              <h1 className="text-4xl sm:text-5xl lg:text-[3.5rem] font-extrabold tracking-tight leading-[1.07] text-white">
                Your Business, Powered by Intelligence.
              </h1>

              <p className="text-base sm:text-lg text-slate-300 leading-relaxed max-w-xl mx-auto lg:mx-0">
                Build your website. Welcome every visitor. Turn conversations into customers.
              </p>

              <p className="text-sm text-slate-400 leading-relaxed max-w-xl mx-auto lg:mx-0">
                ONCEClic brings together your online presence and a 24/7 website-embedded AI voice and chat receptionist that answers questions, captures enquiries, and books appointments automatically.
              </p>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center lg:justify-start gap-3 pt-2">
                <Link to="/signup" className="oc-btn-primary px-7 py-3.5 text-sm">
                  <span>Get Started</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
                <a
                  href="#products-overview"
                  className="oc-btn-secondary-dark px-7 py-3.5 text-sm"
                >
                  <span>Explore Products</span>
                </a>
              </div>

              <div className="pt-1 flex flex-wrap items-center justify-center lg:justify-start gap-x-5 gap-y-2 text-xs text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#22D3EE]" />
                  Free Plan ($0/mo) &bull; No Credit Card Required
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-[#A5B4FC]" />
                  Paid Plans from $19/mo
                </span>
              </div>
            </div>

            {/* Hero Interactive Product Console */}
            <div className="lg:col-span-6">
              <div className="rounded-2xl bg-[#111A2D] border border-white/15 shadow-oc-elevated overflow-hidden">
                {/* Console Header & Switcher */}
                <div className="px-4 py-3 bg-[#080D1B] border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 bg-white/[0.04] p-1 rounded-lg border border-white/10">
                    <button
                      type="button"
                      onClick={() => setHeroTab('receptionist')}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold transition flex items-center gap-1.5 ${
                        heroTab === 'receptionist'
                          ? 'bg-[#6657F5] text-white shadow-sm'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      <Mic className="w-3.5 h-3.5" />
                      <span>AI Receptionist</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setHeroTab('builder')}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold transition flex items-center gap-1.5 ${
                        heroTab === 'builder'
                          ? 'bg-[#6657F5] text-white shadow-sm'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      <Globe className="w-3.5 h-3.5" />
                      <span>Website Builder</span>
                    </button>
                  </div>
                  <span className="text-[11px] font-mono text-[#22D3EE] flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#22D3EE]" />
                    {heroTab === 'receptionist' ? 'Live Sample Demo' : 'Planned Preview'}
                  </span>
                </div>

                {heroTab === 'receptionist' ? (
                  <div className="p-5 space-y-4">
                    <div className="flex items-center justify-between border-b border-white/10 pb-3">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-[#6657F5]/20 border border-[#6657F5]/40 flex items-center justify-center text-[#A5B4FC]">
                          <MessageSquare className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-sm font-bold text-white flex items-center gap-2">
                            <span>Luna — Website Receptionist</span>
                          </div>
                          <div className="text-[11px] text-slate-400">
                            Sample interactive chat &bull; Browser voice active after setup
                          </div>
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-[#22D3EE]/15 text-[#22D3EE] border border-[#22D3EE]/25">
                        24/7 Active
                      </span>
                    </div>

                    <div className="space-y-2.5 h-48 overflow-y-auto pr-1">
                      {demoMessages.map((msg, i) => (
                        <div
                          key={i}
                          className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                        >
                          <div
                            className={`max-w-[84%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed ${
                              msg.role === 'user'
                                ? 'bg-[#6657F5] text-white font-medium'
                                : 'bg-[#080D1B]/85 text-slate-200 border border-white/10'
                            }`}
                          >
                            {msg.text}
                          </div>
                        </div>
                      ))}
                    </div>

                    <form onSubmit={handleDemoSend} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={demoInput}
                        onChange={(e) => setDemoInput(e.target.value)}
                        placeholder="Ask about hours, pricing, or booking..."
                        className="flex-1 min-w-0 bg-[#080D1B] border border-white/15 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-white placeholder-slate-500 focus:outline-none focus:border-[#6657F5]"
                      />
                      <button
                        type="submit"
                        aria-label="Send sample message"
                        className="p-2.5 rounded-xl bg-[#6657F5] hover:bg-[#5546E8] text-white transition shrink-0"
                      >
                        <Send className="w-4 h-4" />
                      </button>
                    </form>
                  </div>
                ) : (
                  <div className="p-5 space-y-4">
                    <div className="flex items-center justify-between border-b border-white/10 pb-3">
                      <div>
                        <div className="text-sm font-bold text-white">ONCEClic Website Studio</div>
                        <div className="text-[11px] text-slate-400">
                          Planned capability &bull; Structured site + built-in AI receptionist
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-white/10 text-[#A5B4FC] border border-white/15">
                        Coming Soon
                      </span>
                    </div>

                    <div className="bg-[#F8FAFC] text-[#080D1B] rounded-xl p-4 space-y-3">
                      <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                        <span className="text-xs font-bold">Apex Dental &amp; Wellness</span>
                        <div className="flex items-center gap-2 text-[10px] text-[#64748B]">
                          <span>Services</span>
                          <span>Hours</span>
                          <span className="px-2 py-0.5 rounded bg-[#6657F5] text-white font-semibold">
                            Book Now
                          </span>
                        </div>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <div className="col-span-2 space-y-1.5">
                          <div className="text-xs font-bold">Modern Care, Bookable 24/7</div>
                          <p className="text-[11px] text-[#64748B] leading-snug">
                            Pages, services, and availability synchronized directly with your ONCEClic workspace.
                          </p>
                        </div>
                        <div className="rounded-lg bg-[#080D1B] p-2.5 text-white flex flex-col justify-between">
                          <span className="text-[9px] text-[#22D3EE] font-mono">AI CONNECTED</span>
                          <span className="text-[10px] font-semibold mt-1">Voice &amp; Chat Ready</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-xs text-slate-400 pt-1">
                      <span>Native website creation is currently in development.</span>
                      <Link to="/ai-website-builder" className="text-[#A5B4FC] hover:text-white font-semibold">
                        Learn more &rarr;
                      </Link>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. PRODUCT OVERVIEW (CLOUD WHITE) */}
      <section id="products-overview" className="py-20 bg-[#F8FAFC] border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-12">
            <span className="text-xs font-bold uppercase tracking-widest text-[#6657F5]">
              The ONCEClic Platform
            </span>
            <h2 className="mt-2 text-3xl sm:text-4xl font-extrabold text-[#080D1B]">
              Two connected capabilities for modern service businesses
            </h2>
            <p className="mt-3 text-base text-[#64748B] leading-relaxed">
              Establish a credible digital storefront and respond to every customer enquiry with grounded, real-time intelligence.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            {/* AI Website Builder Card */}
            <div className="oc-card-light p-8 flex flex-col justify-between space-y-6">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="w-11 h-11 rounded-xl bg-[#6657F5]/10 text-[#6657F5] flex items-center justify-center">
                    <Globe className="w-5 h-5" />
                  </div>
                  <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-[#64748B] border border-slate-200">
                    Planned &bull; Coming Soon
                  </span>
                </div>
                <h3 className="text-2xl font-bold text-[#080D1B]">AI Website Builder</h3>
                <p className="text-sm text-[#64748B] leading-relaxed">
                  Designed to let businesses create and manage clean, structured websites using their ONCEClic business profile, service catalog, and operating hours — without managing separate tools.
                </p>
                <ul className="space-y-2 text-sm text-[#080D1B] pt-1">
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#6657F5] shrink-0" />
                    <span>Business-ready page layouts &amp; service displays</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#6657F5] shrink-0" />
                    <span>Unified management from your ONCEClic workspace</span>
                  </li>
                </ul>
              </div>
              <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
                <Link
                  to="/ai-website-builder"
                  className="text-sm font-semibold text-[#6657F5] hover:text-[#5546E8] inline-flex items-center gap-1.5"
                >
                  <span>Explore Website Builder Preview</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            </div>

            {/* AI Receptionist Card */}
            <div className="oc-card-light p-8 border-[#6657F5]/30 flex flex-col justify-between space-y-6">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="w-11 h-11 rounded-xl bg-[#080D1B] text-[#22D3EE] flex items-center justify-center">
                    <Mic className="w-5 h-5" />
                  </div>
                  <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-[#6657F5]/10 text-[#6657F5] border border-[#6657F5]/25">
                    Available Now
                  </span>
                </div>
                <h3 className="text-2xl font-bold text-[#080D1B]">AI Voice &amp; Chat Receptionist</h3>
                <p className="text-sm text-[#64748B] leading-relaxed">
                  A website-embedded AI receptionist active today. It answers visitor questions from your verified knowledge base, collects customer enquiries, and books appointments beyond normal business hours.
                </p>
                <ul className="space-y-2 text-sm text-[#080D1B] pt-1">
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#6657F5] shrink-0" />
                    <span>Browser-based voice &amp; text chat embedded in 1 click</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#6657F5] shrink-0" />
                    <span>Native calendar &amp; optional Google Calendar booking</span>
                  </li>
                </ul>
              </div>
              <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
                <Link
                  to="/ai-receptionist"
                  className="text-sm font-semibold text-[#6657F5] hover:text-[#5546E8] inline-flex items-center gap-1.5"
                >
                  <span>Explore AI Receptionist</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3. AI WEBSITE BUILDER INTRODUCTION (PURE WHITE) */}
      <section className="py-20 bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-5 space-y-5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-xs font-semibold text-[#64748B]">
              <Clock className="w-3.5 h-3.5 text-[#6657F5]" />
              <span>AI Website Builder &bull; Planned Capability</span>
            </div>
            <h2 className="text-3xl sm:text-4xl font-extrabold text-[#080D1B]">
              Build and manage your online presence without friction
            </h2>
            <p className="text-base text-[#64748B] leading-relaxed">
              Businesses shouldn&apos;t need separate agencies, CMS plugins, and third-party widgets just to look trustworthy online. ONCEClic&apos;s upcoming AI Website Builder is designed to let you create and update your business site directly from your structured profile.
            </p>
            <div className="space-y-3 pt-2 text-sm text-[#080D1B]">
              <div className="flex items-start gap-3">
                <Layout className="w-5 h-5 text-[#6657F5] shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold block">Purpose-Built Service Sections</span>
                  <span className="text-xs text-[#64748B]">
                    Structured blocks for services, pricing, location, and booking calls to action.
                  </span>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Sliders className="w-5 h-5 text-[#6657F5] shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold block">Single Source of Truth</span>
                  <span className="text-xs text-[#64748B]">
                    Keep your public site details aligned with your business hours and services.
                  </span>
                </div>
              </div>
            </div>
            <div className="pt-2">
              <Link to="/ai-website-builder" className="oc-btn-secondary-light px-5 py-2.5 text-sm">
                <span>See Website Builder Roadmap</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </div>

          <div className="lg:col-span-7">
            <div className="rounded-2xl bg-[#F8FAFC] border border-slate-200 p-5 sm:p-7 shadow-oc-card">
              <div className="flex items-center justify-between pb-4 mb-4 border-b border-slate-200">
                <div className="flex items-center gap-2">
                  <Globe className="w-4 h-4 text-[#6657F5]" />
                  <span className="text-xs font-bold text-[#080D1B]">Website Structure Preview</span>
                </div>
                <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-white border border-slate-200 text-[#64748B]">
                  In Development
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#6657F5]">01 &bull; Brand Header</span>
                  <div className="h-2.5 w-24 bg-[#080D1B] rounded" />
                  <div className="h-2 w-full bg-slate-200 rounded" />
                  <div className="h-2 w-4/5 bg-slate-200 rounded" />
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#6657F5]">02 &bull; Services Grid</span>
                  <div className="h-2.5 w-20 bg-[#080D1B] rounded" />
                  <div className="h-2 w-full bg-slate-200 rounded" />
                  <div className="h-2 w-3/4 bg-slate-200 rounded" />
                </div>
                <div className="bg-[#080D1B] text-white rounded-xl p-4 space-y-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#22D3EE]">03 &bull; Live Intake</span>
                  <div className="text-xs font-semibold">AI Receptionist</div>
                  <p className="text-[11px] text-slate-400">
                    Answers questions &amp; books slots directly on the page.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 4. AI RECEPTIONIST INTRODUCTION (DEEP NAVY SHOWCASE) */}
      <section className="py-20 bg-[#080D1B] text-white oc-grid-dark border-b border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-3xl mb-14 space-y-3">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#22D3EE]/10 border border-[#22D3EE]/30 text-xs font-semibold text-[#22D3EE]">
              <span>Available Today &bull; Website-Embedded AI Receptionist</span>
            </div>
            <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight">
              An attentive website receptionist that never goes off duty
            </h2>
            <p className="text-base text-slate-300 leading-relaxed">
              Visitors land on your website at all hours. ONCEClic greets them through natural browser voice and live chat — strictly grounded in your business knowledge, never hallucinating, and never claiming to answer ordinary PSTN phone lines.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            <div className="oc-card-dark p-6 space-y-3">
              <div className="w-10 h-10 rounded-xl bg-[#6657F5]/20 border border-[#6657F5]/30 text-[#A5B4FC] flex items-center justify-center">
                <BookOpen className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-white">Answers Visitor Questions</h3>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                Uses your configured business knowledge base, FAQs, and service menu with strict fact-grounding and prompt injection defense.
              </p>
            </div>

            <div className="oc-card-dark p-6 space-y-3">
              <div className="w-10 h-10 rounded-xl bg-[#6657F5]/20 border border-[#6657F5]/30 text-[#A5B4FC] flex items-center justify-center">
                <Mic className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-white">Browser Voice &amp; Live Chat</h3>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                Visitors speak directly via browser microphone and speakers (Deepgram STT/TTS) or type in live chat — no phone number needed.
              </p>
            </div>

            <div className="oc-card-dark p-6 space-y-3">
              <div className="w-10 h-10 rounded-xl bg-[#6657F5]/20 border border-[#6657F5]/30 text-[#A5B4FC] flex items-center justify-center">
                <Calendar className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-white">Appointment Workflows</h3>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                Checks real-time slot availability, books appointments without double-booking, and optionally syncs with Google Calendar.
              </p>
            </div>

            <div className="oc-card-dark p-6 space-y-3">
              <div className="w-10 h-10 rounded-xl bg-[#6657F5]/20 border border-[#6657F5]/30 text-[#A5B4FC] flex items-center justify-center">
                <MessageSquare className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-white">Structured Enquiry Intake</h3>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                Pre-call intake collects visitor name, contact details, and desired service before voice sessions start, and emails unbooked leads to your team.
              </p>
            </div>

            <div className="oc-card-dark p-6 space-y-3">
              <div className="w-10 h-10 rounded-xl bg-[#6657F5]/20 border border-[#6657F5]/30 text-[#A5B4FC] flex items-center justify-center">
                <Clock className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-white">After-Hours Responsiveness</h3>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                Respond to website visitors outside normal business hours so prospective clients get immediate answers and booking options.
              </p>
            </div>

            <div className="oc-card-dark p-6 space-y-3">
              <div className="w-10 h-10 rounded-xl bg-[#6657F5]/20 border border-[#6657F5]/30 text-[#A5B4FC] flex items-center justify-center">
                <UserCheck className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-white">Human Handoff Control</h3>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                Complex or sensitive enquiries pause automated replies and surface in your Unified Inbox so a staff member can take over cleanly.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 5. COMBINED WEBSITE + RECEPTIONIST WORKFLOW (CLOUD WHITE) */}
      <section id="combined-workflow" className="py-20 bg-[#F8FAFC] border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-3xl mx-auto mb-14 space-y-3">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#6657F5]/10 text-[#6657F5] text-xs font-bold uppercase tracking-wider">
              <Layers className="w-3.5 h-3.5" />
              <span>Unified Platform Architecture</span>
            </span>
            <h2 className="text-3xl sm:text-4xl font-extrabold text-[#080D1B]">
              One connected workflow from first visit to booked appointment
            </h2>
            <p className="text-base text-[#64748B]">
              ONCEClic connects your website presence with your AI receptionist so your services, hours, and availability never drift out of sync. Native website generation is a planned capability; existing websites connect today via 1-click embed.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
            <div className="oc-card-light p-7 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono font-bold text-[#6657F5]">STEP 01</span>
                <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-[#64748B]">
                  Planned / Or Existing Site
                </span>
              </div>
              <h3 className="text-lg font-bold text-[#080D1B]">Create or Connect Website</h3>
              <p className="text-sm text-[#64748B] leading-relaxed">
                Embed the ONCEClic script on your existing website today, or prepare to launch directly with the upcoming AI Website Builder.
              </p>
            </div>

            <div className="oc-card-light p-7 space-y-3 border-[#6657F5]/30">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono font-bold text-[#6657F5]">STEP 02</span>
                <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-[#6657F5]/10 text-[#6657F5]">
                  Active Now
                </span>
              </div>
              <h3 className="text-lg font-bold text-[#080D1B]">Sync Knowledge &amp; Calendar</h3>
              <p className="text-sm text-[#64748B] leading-relaxed">
                Configure your FAQs, service durations, working hours, and optional Google Calendar sync inside one centralized dashboard.
              </p>
            </div>

            <div className="oc-card-light p-7 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono font-bold text-[#6657F5]">STEP 03</span>
                <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-[#6657F5]/10 text-[#6657F5]">
                  Active Now
                </span>
              </div>
              <h3 className="text-lg font-bold text-[#080D1B]">Convert Visitors 24/7</h3>
              <p className="text-sm text-[#64748B] leading-relaxed">
                Your AI Receptionist welcomes visitors via browser voice or text chat, collects enquiries, and confirms appointments in real time.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 6. PRODUCT UI DEMONSTRATIONS (WHITE) */}
      <section className="py-20 bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
            <div className="max-w-xl space-y-2">
              <span className="text-xs font-bold uppercase tracking-widest text-[#6657F5]">
                Inside the Workspace
              </span>
              <h2 className="text-3xl sm:text-4xl font-extrabold text-[#080D1B]">
                Built for clarity, control, and daily operations
              </h2>
            </div>

            <div className="flex flex-wrap gap-1.5 bg-[#F8FAFC] p-1.5 rounded-xl border border-slate-200">
              {(
                [
                  { id: 'voice', label: 'Voice Tester' },
                  { id: 'calendar', label: 'Calendar' },
                  { id: 'inbox', label: 'Unified Inbox' },
                  { id: 'knowledge', label: 'Knowledge Base' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setShowcaseTab(tab.id)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition ${
                    showcaseTab === tab.id
                      ? 'bg-[#080D1B] text-white shadow-sm'
                      : 'text-[#64748B] hover:text-[#080D1B]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Realistic Workspace Demonstration Frame */}
          <div className="rounded-2xl border border-slate-200 bg-[#F8FAFC] shadow-oc-elevated overflow-hidden">
            <div className="bg-[#080D1B] text-white px-5 py-3.5 flex items-center justify-between border-b border-white/10">
              <div className="flex items-center gap-2 text-xs font-mono text-slate-300">
                <span className="w-2 h-2 rounded-full bg-[#22D3EE]" />
                <span>onceclic.com/app</span>
              </div>
              <span className="text-[11px] text-[#A5B4FC] font-medium">Product Preview</span>
            </div>

            <div className="p-6 sm:p-8">
              {showcaseTab === 'voice' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                  <div className="lg:col-span-5 space-y-3">
                    <h3 className="text-xl font-bold text-[#080D1B]">
                      Website Voice Agent &amp; Embed Console
                    </h3>
                    <p className="text-sm text-[#64748B] leading-relaxed">
                      Monitor monthly voice minutes, test your Deepgram STT/TTS voice pipeline directly in your browser, and copy your 1-click installation snippet.
                    </p>
                    <div className="p-3.5 rounded-xl bg-white border border-slate-200 text-xs space-y-1.5">
                      <div className="flex justify-between font-semibold text-[#080D1B]">
                        <span>Monthly Voice Allowance</span>
                        <span className="text-[#6657F5]">142 / 699 min</span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div className="h-full w-1/4 bg-[#6657F5] rounded-full" />
                      </div>
                    </div>
                  </div>
                  <div className="lg:col-span-7 bg-[#080D1B] text-white rounded-xl p-5 border border-white/10 space-y-4">
                    <div className="flex items-center justify-between border-b border-white/10 pb-3">
                      <div>
                        <div className="text-sm font-bold">Live In-Browser Voice Tester</div>
                        <div className="text-[11px] text-slate-400">
                          Deepgram Flux STT &rarr; ONCEClic Orchestrator &rarr; Aura TTS
                        </div>
                      </div>
                      <span className="px-3 py-1.5 rounded-lg bg-[#6657F5] text-white text-xs font-semibold inline-flex items-center gap-1.5">
                        <Mic className="w-3.5 h-3.5" />
                        <span>Ready</span>
                      </span>
                    </div>
                    <div className="space-y-2 text-xs">
                      <div className="p-3 rounded-lg bg-[#111A2D] border border-white/10">
                        <span className="text-[#22D3EE] font-semibold">AI Receptionist: </span>
                        <span className="text-slate-200">
                          &ldquo;Hello! Thanks for visiting. Would you like to hear about our services or check open appointment times?&rdquo;
                        </span>
                      </div>
                      <div className="p-3 rounded-lg bg-white/[0.04] border border-white/10">
                        <span className="text-[#A5B4FC] font-semibold">Visitor: </span>
                        <span className="text-slate-300">
                          &ldquo;Do you have availability for a consultation this Thursday afternoon?&rdquo;
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {showcaseTab === 'calendar' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                  <div className="lg:col-span-5 space-y-3">
                    <h3 className="text-xl font-bold text-[#080D1B]">
                      Native Calendar &amp; Availability Rules
                    </h3>
                    <p className="text-sm text-[#64748B] leading-relaxed">
                      View day, week, and month schedules, block holidays or staff breaks, configure slot buffers, and prevent double-bookings automatically.
                    </p>
                  </div>
                  <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                    <div className="flex items-center justify-between text-xs font-bold text-[#080D1B] border-b border-slate-100 pb-3">
                      <span>Weekly Schedule Preview</span>
                      <span className="text-[#6657F5]">Day / Week / Month</span>
                    </div>
                    <div className="grid grid-cols-3 gap-3 text-xs">
                      {[
                        { day: 'Tue 10:00 AM', client: 'Consultation', tag: 'AI Booked' },
                        { day: 'Wed 2:30 PM', client: 'Follow-up Visit', tag: 'Confirmed' },
                        { day: 'Thu 11:00 AM', client: 'Initial Intake', tag: 'AI Booked' },
                      ].map((slot) => (
                        <div key={slot.day} className="p-3 rounded-xl bg-[#F8FAFC] border border-slate-200 space-y-1">
                          <div className="font-mono text-[11px] font-bold text-[#6657F5]">{slot.day}</div>
                          <div className="font-semibold text-[#080D1B]">{slot.client}</div>
                          <span className="inline-block px-2 py-0.5 rounded bg-[#6657F5]/10 text-[#6657F5] text-[10px] font-semibold">
                            {slot.tag}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {showcaseTab === 'inbox' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                  <div className="lg:col-span-5 space-y-3">
                    <h3 className="text-xl font-bold text-[#080D1B]">
                      Unified Conversations &amp; Human Handoff
                    </h3>
                    <p className="text-sm text-[#64748B] leading-relaxed">
                      Review website chat transcripts, inspect which knowledge base sources grounded each AI reply, and step in manually whenever human handoff is triggered.
                    </p>
                  </div>
                  <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                      <span className="text-xs font-bold text-[#080D1B]">Conversation Thread</span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                        Human Handoff Ready
                      </span>
                    </div>
                    <div className="space-y-2 text-xs">
                      <div className="p-3 rounded-lg bg-[#F8FAFC] border border-slate-200 text-[#080D1B]">
                        &ldquo;What should I bring to my first visit?&rdquo;
                      </div>
                      <div className="p-3 rounded-lg bg-[#6657F5]/5 border border-[#6657F5]/20 text-[#080D1B]">
                        &ldquo;Please bring a valid photo ID and arrive 10 minutes early.&rdquo;
                        <div className="mt-1 text-[10px] text-[#6657F5] font-medium">
                          Grounded in: New Client FAQ
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {showcaseTab === 'knowledge' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                  <div className="lg:col-span-5 space-y-3">
                    <h3 className="text-xl font-bold text-[#080D1B]">
                      Verified Knowledge Base &amp; RAG Chunking
                    </h3>
                    <p className="text-sm text-[#64748B] leading-relaxed">
                      Upload FAQs, pricing sheets, or policy notes. ONCEClic indexes them automatically so your AI receptionist gives accurate, organization-isolated answers.
                    </p>
                  </div>
                  <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-2.5 text-xs">
                    {[
                      { title: 'Services & Pricing Guide', type: 'BUSINESS_INFO', status: 'Active in Knowledge Base' },
                      { title: 'Appointment Cancellation Policy', type: 'FAQ', status: 'Active in Knowledge Base' },
                      { title: 'Parking & Arrival Directions', type: 'TEXT', status: 'Active in Knowledge Base' },
                    ].map((doc) => (
                      <div
                        key={doc.title}
                        className="p-3 rounded-xl bg-[#F8FAFC] border border-slate-200 flex items-center justify-between gap-2"
                      >
                        <div>
                          <div className="font-bold text-[#080D1B]">{doc.title}</div>
                          <div className="text-[11px] text-[#64748B] font-mono">{doc.type}</div>
                        </div>
                        <span className="px-2.5 py-0.5 rounded-full bg-[#6657F5]/10 text-[#6657F5] text-[10px] font-semibold">
                          {doc.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 7. BUSINESS BENEFITS (CLOUD WHITE) */}
      <section className="py-20 bg-[#F8FAFC] border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-12">
            <span className="text-xs font-bold uppercase tracking-widest text-[#6657F5]">
              Why Businesses Choose ONCEClic
            </span>
            <h2 className="mt-2 text-3xl sm:text-4xl font-extrabold text-[#080D1B]">
              Practical automation without operational guesswork
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {[
              {
                title: 'Respond Beyond Business Hours',
                desc: 'Website visitors receive helpful answers and booking options evenings and weekends when your front desk is closed.',
              },
              {
                title: 'Prevent Double-Bookings',
                desc: 'Real-time availability checks against your business hours, buffer rules, and blocked holidays protect your calendar.',
              },
              {
                title: 'Strict Knowledge Grounding',
                desc: 'Responses are restricted to your verified business profile and FAQs, with built-in prompt injection defense.',
              },
              {
                title: 'Multi-Tenant Data Isolation',
                desc: 'Your organization’s knowledge base, customer transcripts, and appointments remain strictly isolated per tenant.',
              },
              {
                title: 'Zero Surprise Overage Fees',
                desc: 'Every tier has a transparent monthly voice minute cap. Sessions pause safely if your allowance is reached.',
              },
              {
                title: 'Start Free Forever',
                desc: 'Begin on our permanent $0/month Free plan with an AI-generated website, subdomain publishing, and AI chat receptionist.',
              },
            ].map((item) => (
              <div key={item.title} className="oc-card-light p-6 space-y-2">
                <h3 className="text-base font-bold text-[#080D1B]">{item.title}</h3>
                <p className="text-sm text-[#64748B] leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 8. HOW ONCEClic WORKS (WHITE) */}
      <section className="py-20 bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-14 space-y-2">
            <span className="text-xs font-bold uppercase tracking-widest text-[#6657F5]">
              Fast Guided Onboarding
            </span>
            <h2 className="text-3xl sm:text-4xl font-extrabold text-[#080D1B]">
              Up and running in four steps
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            {[
              {
                step: '01',
                title: 'Choose Your Industry',
                desc: 'Select Clinic, Restaurant, Salon, or service business presets tailored to your terminology.',
              },
              {
                step: '02',
                title: 'Add Business Knowledge',
                desc: 'Enter your services, pricing, policies, or upload FAQ documents for grounded AI answers.',
              },
              {
                step: '03',
                title: 'Set Calendar Hours',
                desc: 'Configure weekly open days, slot durations, and optional two-way Google Calendar sync.',
              },
              {
                step: '04',
                title: 'Embed & Go Live',
                desc: 'Paste your 1-click widget script onto your website or share your hosted chat and booking links.',
              },
            ].map((s) => (
              <div key={s.step} className="p-6 rounded-2xl bg-[#F8FAFC] border border-slate-200 space-y-3">
                <span className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-[#080D1B] text-[#22D3EE] font-mono text-xs font-bold">
                  {s.step}
                </span>
                <h3 className="text-base font-bold text-[#080D1B]">{s.title}</h3>
                <p className="text-sm text-[#64748B] leading-relaxed">{s.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 9. PRICING SECTION (MIDNIGHT NAVY WITH VERIFIED PLAN DATA) */}
      <section className="py-20 bg-[#080D1B] text-white oc-grid-dark border-b border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-3xl mx-auto mb-14 space-y-3">
            <span className="text-xs font-bold uppercase tracking-widest text-[#22D3EE]">
              Transparent Pricing
            </span>
            <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight">
              Simple monthly plans, capped with zero overages
            </h2>
            <p className="text-base text-slate-300">
              Start on our permanent Free plan ($0/month), or upgrade to Starter ($19/mo), Pro ($49/mo), or Business ($99/mo).
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-6xl mx-auto items-stretch">
            {paidTiers.map((tier) => {
              const plan = SUBSCRIPTION_PLANS[tier];
              const isPro = tier === 'PRO';
              return (
                <div
                  key={tier}
                  className={`rounded-2xl p-7 flex flex-col justify-between relative ${
                    isPro
                      ? 'bg-[#111A2D] border-2 border-[#6657F5] shadow-oc-elevated'
                      : 'bg-[#111A2D]/80 border border-white/10'
                  }`}
                >
                  {isPro && (
                    <span className="absolute -top-3 left-6 px-3 py-1 rounded-full bg-[#6657F5] text-white text-[10px] font-bold uppercase tracking-wider">
                      {plan.badge || 'Most Popular'}
                    </span>
                  )}

                  <div className="space-y-5">
                    <div>
                      <h3 className="text-lg font-bold text-white">{plan.name}</h3>
                      <div className="mt-3 flex items-baseline gap-1.5">
                        <span className="text-4xl font-extrabold text-white">${plan.priceUsd}</span>
                        <span className="text-xs text-slate-400">USD / month</span>
                      </div>
                      <div className="mt-3 inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#080D1B] border border-white/10 text-xs font-semibold text-[#22D3EE]">
                        <Mic className="w-3.5 h-3.5" />
                        <span>{plan.voiceMinutes.toLocaleString()} AI voice minutes / mo</span>
                      </div>
                    </div>

                    <Link
                      to={`/signup?plan=${tier.toLowerCase()}`}
                      className={
                        isPro
                          ? 'oc-btn-primary w-full py-3 text-sm'
                          : 'oc-btn-secondary-dark w-full py-3 text-sm'
                      }
                    >
                      <span>Get Started Free</span>
                    </Link>

                    <ul className="space-y-2.5 pt-4 border-t border-white/10 text-xs text-slate-300">
                      {plan.features.map((feat) => {
                        const isComingSoon = /coming soon/i.test(feat);
                        return (
                          <li key={feat} className="flex items-start gap-2">
                            {isComingSoon ? (
                              <Clock className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                            ) : (
                              <Check className="w-4 h-4 text-[#22D3EE] shrink-0 mt-0.5" />
                            )}
                            <span className={isComingSoon ? 'text-slate-500' : ''}>{feat}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-8 text-center">
            <Link
              to="/pricing"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#A5B4FC] hover:text-white transition"
            >
              <span>View full plan comparison &amp; usage policy</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </section>

      {/* 10. FAQ SECTION (CLOUD WHITE) */}
      <section className="py-20 bg-[#F8FAFC] border-b border-slate-200">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-10 space-y-2">
            <span className="text-xs font-bold uppercase tracking-widest text-[#6657F5]">
              Questions &amp; Answers
            </span>
            <h2 className="text-3xl font-extrabold text-[#080D1B]">
              Frequently Asked Questions
            </h2>
          </div>

          <div className="space-y-3">
            {homeFaqs.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q} className="oc-card-light overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="w-full text-left px-6 py-5 flex items-center justify-between gap-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6657F5]"
                    aria-expanded={isOpen}
                  >
                    <span className="text-sm sm:text-base font-bold text-[#080D1B]">{item.q}</span>
                    {isOpen ? (
                      <ChevronUp className="w-5 h-5 text-[#6657F5] shrink-0" />
                    ) : (
                      <ChevronDown className="w-5 h-5 text-[#64748B] shrink-0" />
                    )}
                  </button>
                  {isOpen && (
                    <div className="px-6 pb-5 pt-1 text-sm text-[#64748B] leading-relaxed border-t border-slate-100">
                      {item.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="mt-8 text-center">
            <Link
              to="/faq"
              className="text-sm font-semibold text-[#6657F5] hover:text-[#5546E8] inline-flex items-center gap-1.5"
            >
              <span>Read all FAQs</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </section>

      {/* 11. STRONG FINAL CTA (MIDNIGHT NAVY) */}
      <section className="py-20 bg-[#080D1B] text-white relative overflow-hidden">
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[540px] h-[240px] bg-[#6657F5]/20 blur-[120px] pointer-events-none" />
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center relative space-y-6">
          <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight">
            Ready to put intelligence at your front door?
          </h2>
          <p className="text-base sm:text-lg text-slate-300 max-w-xl mx-auto">
            Start on our permanent Free plan ($0/month) with AI Website Builder and AI chat, or choose Starter ($19/mo) and up for monthly AI voice minutes.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            <Link to="/signup" className="oc-btn-primary w-full sm:w-auto px-8 py-4 text-sm">
              <span>Get Started Free</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link to="/contact" className="oc-btn-secondary-dark w-full sm:w-auto px-7 py-4 text-sm">
              <span>Contact Support</span>
            </Link>
          </div>
        </div>
      </section>

      {/* 12. PROFESSIONAL FOOTER */}
      <Footer />
    </div>
  );
};
