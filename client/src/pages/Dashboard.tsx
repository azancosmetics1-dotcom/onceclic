import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { api } from '../api/client';
import { Badge } from '../components/Badge';
import { EmbedSnippet } from '../components/EmbedSnippet';
import {
  Bot,
  Calendar,
  MessageSquare,
  CreditCard,
  ArrowRight,
  Sparkles,
  ExternalLink,
  CheckCircle2,
  Clock,
  Mic,
} from 'lucide-react';
import { Appointment, Conversation, AIEmployee, SUBSCRIPTION_PLANS, PlanTier } from '@onceclic/shared';

export const Dashboard: React.FC = () => {
  const { organization } = useAuth();
  const [aiEmployee, setAiEmployee] = useState<AIEmployee | null>(null);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [billing, setBilling] = useState<any>(null);
  const [voiceConfig, setVoiceConfig] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadDashboardData() {
      try {
        const [emp, appts, convs, bill, , voice] = await Promise.all([
          api.getAIEmployee().catch(() => null),
          api.getAppointments().catch(() => []),
          api.getConversations().catch(() => []),
          api.getBillingStatus().catch(() => null),
          api.getAIHealth().catch(() => null),
          api.getVoiceAssistant().catch(() => null),
        ]);

        setAiEmployee(emp);
        setAppointments(appts || []);
        setConversations(convs || []);
        setBilling(bill);
        setVoiceConfig(voice);
      } catch (err) {
        console.error('[Dashboard] Error loading data:', err);
      } finally {
        setLoading(false);
      }
    }

    loadDashboardData();
  }, []);

  const orgTimezone = organization?.timezone || 'UTC';
  const formatYmdInOrgTz = (date: Date) => {
    try {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: orgTimezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(date);
    } catch {
      return date.toISOString().split('T')[0];
    }
  };
  const todayStr = formatYmdInOrgTz(new Date());
  const apptsToday = appointments.filter((a) => {
    const d = new Date(a.startTime);
    return !isNaN(d.getTime()) && formatYmdInOrgTz(d) === todayStr;
  });
  const openConvs = conversations.filter((c) => c.status === 'OPEN' || c.status === 'HUMAN_HANDOFF');

  return (
    <div className="space-y-6 sm:space-y-8 min-w-0">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-[#080D1B] tracking-tight">Dashboard Overview</h1>
          <p className="text-xs sm:text-sm text-[#64748B] mt-1">
            Real-time status for {organization?.name || 'your business'} AI receptionist and appointments.
          </p>
        </div>

        {organization?.slug && (
          <div className="flex items-center gap-3 shrink-0">
            <a
              href={`/chat/${organization.slug}`}
              target="_blank"
              rel="noreferrer"
              className="oc-btn-primary px-4 py-2.5 text-xs"
            >
              <span>Test Live Customer Chat</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        )}
      </div>

      {/* Featured Active Voice Showcase Card (Midnight Navy) */}
      <div className="bg-[#080D1B] text-white border border-white/10 rounded-2xl p-6 sm:p-7 shadow-oc-elevated relative overflow-hidden">
        <div className="absolute top-0 right-0 w-72 h-40 bg-[#6657F5]/15 blur-[90px] pointer-events-none" />
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-5 relative">
          <div className="space-y-2.5 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-[#111A2D] border border-white/15 text-[#22D3EE] text-xs font-semibold">
                <span className="w-1.5 h-1.5 rounded-full bg-[#22D3EE]" />
                <span>AI Voice Receptionist &mdash; Available Now</span>
              </div>
              {loading ? (
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#111A2D] border border-white/10 text-slate-300 text-xs font-medium">
                  <Clock className="w-3.5 h-3.5 animate-spin" />
                  <span>Loading...</span>
                </div>
              ) : voiceConfig?.isVoiceReceptionistReady === false ? (
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs font-medium">
                  <Clock className="w-3.5 h-3.5 text-amber-400" />
                  <span>Setup Incomplete</span>
                </div>
              ) : (
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#6657F5]/20 border border-[#6657F5]/40 text-[#A5B4FC] text-xs font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#22D3EE]" />
                  <span>Ready</span>
                </div>
              )}
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-white flex items-center gap-2">
              <Mic className="w-5 h-5 text-[#22D3EE] shrink-0" />
              <span>Website AI Voice Receptionist</span>
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Give your website visitors a natural voice conversation with your AI receptionist directly through their browser without requiring a phone number.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Link to="/app/ai-receptionist" className="oc-btn-primary px-4 py-2.5 text-xs">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Open Voice Agent</span>
            </Link>
            {organization?.slug && (
              <a
                href={`/chat/${organization.slug}`}
                target="_blank"
                rel="noreferrer"
                className="oc-btn-secondary-dark px-3.5 py-2.5 text-xs"
              >
                <span>Test in Browser</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        </div>
      </div>

      {/* Metrics KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
        {/* Card 1: AI Employee */}
        <div className="oc-card-light p-5 space-y-3 min-w-0">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">AI Receptionist</span>
            <div className="w-8 h-8 rounded-lg bg-[#6657F5]/10 text-[#6657F5] flex items-center justify-center">
              <Bot className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xl font-bold text-[#080D1B] truncate">{aiEmployee?.name || 'Luna'}</span>
            <Badge variant={aiEmployee?.status === 'ACTIVE' ? 'success' : 'warning'}>
              {aiEmployee?.status || 'ACTIVE'}
            </Badge>
          </div>
          <p className="text-xs text-[#64748B] truncate">
            {aiEmployee?.status === 'ACTIVE' ? 'Active & Ready' : 'AI Receptionist Configured'}
          </p>
        </div>

        {/* Card 2: Appointments Today */}
        <div className="oc-card-light p-5 space-y-3 min-w-0">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">Appointments Today</span>
            <div className="w-8 h-8 rounded-lg bg-cyan-50 text-cyan-700 flex items-center justify-center">
              <Calendar className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-extrabold text-[#080D1B]">{loading ? '—' : apptsToday.length}</span>
            <span className="text-xs text-[#64748B]">({appointments.length} total)</span>
          </div>
          <Link
            to="/app/appointments"
            className="text-xs font-semibold text-[#6657F5] hover:underline inline-flex items-center gap-1"
          >
            <span>View booking calendar</span>
            <ArrowRight className="w-3 h-3" />
          </Link>
        </div>

        {/* Card 3: Open Conversations */}
        <div className="oc-card-light p-5 space-y-3 min-w-0">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">Active Conversations</span>
            <div className="w-8 h-8 rounded-lg bg-[#6657F5]/10 text-[#6657F5] flex items-center justify-center">
              <MessageSquare className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-extrabold text-[#080D1B]">{loading ? '—' : openConvs.length}</span>
            <span className="text-xs text-[#64748B]">inbox threads</span>
          </div>
          <Link
            to="/app/conversations"
            className="text-xs font-semibold text-[#6657F5] hover:underline inline-flex items-center gap-1"
          >
            <span>Open unified inbox</span>
            <ArrowRight className="w-3 h-3" />
          </Link>
        </div>

        {/* Card 4: Plan Status */}
        <div className="oc-card-light p-5 space-y-3 min-w-0">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">Subscription</span>
            <div className="w-8 h-8 rounded-lg bg-slate-100 text-[#080D1B] flex items-center justify-center">
              <CreditCard className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-lg font-bold text-[#080D1B]">
              {SUBSCRIPTION_PLANS[(billing?.planTier as PlanTier) || 'FREE']?.name || 'Free'}
            </span>
            <Badge variant={billing?.subscription?.status === 'ACTIVE' ? 'brand' : 'warning'}>
              {billing?.subscription?.status || 'ACTIVE'}
            </Badge>
          </div>
          <p className="text-xs text-[#64748B] truncate">
            {billing?.planTier === 'TRIAL' && billing?.subscription?.status === 'TRIALING'
              ? `${billing?.daysRemainingInTrial ?? 0} days remaining in trial`
              : billing?.planTier === 'FREE'
              ? 'Permanent Free Plan ($0/month)'
              : billing?.subscription?.status === 'ACTIVE'
              ? 'Active recurring subscription'
              : 'Manage plan in Billing'}
          </p>
        </div>
      </div>

      {/* Upcoming Appointments & Recent Conversations */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-8">
        {/* Appointments Feed */}
        <div className="oc-card-light p-5 sm:p-6 space-y-4 min-w-0">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#6657F5]" />
              <h3 className="text-sm font-bold text-[#080D1B]">Upcoming Appointments</h3>
            </div>
            <Link to="/app/appointments" className="text-xs font-semibold text-[#6657F5] hover:underline">
              View All
            </Link>
          </div>

          {loading ? (
            <div className="space-y-3 py-2">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-14 rounded-xl bg-slate-100 animate-pulse" />
              ))}
            </div>
          ) : appointments.length === 0 ? (
            <div className="text-center py-10 space-y-2">
              <Calendar className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-xs font-semibold text-[#080D1B]">No appointments booked yet</p>
              <p className="text-xs text-[#64748B]">Try booking a test appointment via live chat or add one manually.</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {appointments.slice(0, 4).map((appt) => (
                <div
                  key={appt.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200/80 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-[#080D1B] truncate">{appt.customerName}</p>
                    <p className="text-[#64748B] truncate">{appt.serviceName}</p>
                  </div>
                  <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-center gap-1 shrink-0">
                    <p className="text-[#080D1B] font-mono text-[11px]">
                      {new Date(appt.startTime).toLocaleDateString()}{' '}
                      {new Date(appt.startTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </p>
                    <Badge variant={appt.status === 'CONFIRMED' ? 'success' : 'neutral'}>{appt.status}</Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Conversations Feed */}
        <div className="oc-card-light p-5 sm:p-6 space-y-4 min-w-0">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
            <div className="flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-[#6657F5]" />
              <h3 className="text-sm font-bold text-[#080D1B]">Recent Customer Inquiries</h3>
            </div>
            <Link to="/app/conversations" className="text-xs font-semibold text-[#6657F5] hover:underline">
              View Inbox
            </Link>
          </div>

          {loading ? (
            <div className="space-y-3 py-2">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-14 rounded-xl bg-slate-100 animate-pulse" />
              ))}
            </div>
          ) : conversations.length === 0 ? (
            <div className="text-center py-10 space-y-2">
              <MessageSquare className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-xs font-semibold text-[#080D1B]">No customer inquiries yet</p>
              <p className="text-xs text-[#64748B]">Share your website chat link to start receiving conversations.</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {conversations.slice(0, 4).map((conv) => (
                <Link
                  key={conv.id}
                  to="/app/conversations"
                  className="flex items-center justify-between p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200/80 text-xs hover:border-[#6657F5]/40 transition min-w-0"
                >
                  <div className="min-w-0 pr-2">
                    <p className="font-bold text-[#080D1B] truncate">{conv.customerName || 'Visitor'}</p>
                    <p className="text-[#64748B] truncate">{conv.lastMessage?.content || 'Started conversation'}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <Badge variant={conv.channel === 'WEB' ? 'info' : 'brand'}>{conv.channel}</Badge>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Embed Integration Code */}
      {organization?.slug && <EmbedSnippet slug={organization.slug} />}
    </div>
  );
};
