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
  PlusCircle,
  Activity,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import { Appointment, Conversation, AIEmployee, SUBSCRIPTION_PLANS, PlanTier } from '@onceclic/shared';

export const Dashboard: React.FC = () => {
  const { organization } = useAuth();
  const [aiEmployee, setAiEmployee] = useState<AIEmployee | null>(null);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [billing, setBilling] = useState<any>(null);
  const [aiHealth, setAiHealth] = useState<any>(null);
  const [voiceConfig, setVoiceConfig] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadDashboardData() {
      try {
        const [emp, appts, convs, bill, health, voice] = await Promise.all([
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
        setAiHealth(health);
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
          <h1 className="text-2xl font-black text-white tracking-tight">Dashboard Overview</h1>
          <p className="text-xs text-slate-400 mt-1">
            Real-time status for {organization?.name || 'your business'} AI assistant and appointments.
          </p>
        </div>

        {organization?.slug && (
          <div className="flex items-center space-x-3 shrink-0">
            <a
              href={`/chat/${organization.slug}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center space-x-2 px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs rounded-xl transition shadow-md shadow-emerald-500/20"
            >
              <span>Test Live Customer Chat</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        )}
      </div>

      {/* Featured Active Voice Card */}
      <div className="bg-gradient-to-r from-emerald-950/40 via-slate-900 to-slate-900 border border-emerald-500/30 rounded-2xl p-5 sm:p-6 shadow-xl relative overflow-hidden">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center space-x-2 px-2.5 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-semibold">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                <span>AI Voice Receptionist — Available Now</span>
              </div>
              {loading ? (
                <div className="inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-400 text-xs font-medium">
                  <Clock className="w-3.5 h-3.5 animate-spin" />
                  <span>Loading...</span>
                </div>
              ) : voiceConfig?.isVoiceReceptionistReady === false ? (
                <div className="inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-300 text-xs font-medium">
                  <Clock className="w-3.5 h-3.5 text-amber-400" />
                  <span>Setup Incomplete</span>
                </div>
              ) : (
                <div className="inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-bold">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Ready</span>
                </div>
              )}
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-white">
              Website AI Voice Receptionist
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Give your website visitors a natural voice conversation with your AI receptionist. Visitors can speak directly through their browser without calling a phone number.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Link
              to="/app/ai-receptionist"
              className="inline-flex items-center space-x-2 px-4 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs rounded-xl transition shadow-md shadow-emerald-500/20"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Open Voice Agent</span>
            </Link>
            {organization?.slug && (
              <a
                href={`/chat/${organization.slug}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center space-x-1.5 px-3.5 py-2.5 bg-slate-800 hover:bg-slate-700 text-white font-medium text-xs rounded-xl border border-slate-700 transition"
              >
                <span>Test in Browser</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        </div>
      </div>

      {/* Metrics Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
        {/* Card 1: AI Employee */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3 min-w-0">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">AI Receptionist</span>
            <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-400 flex items-center justify-center">
              <Bot className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline space-x-2">
            <span className="text-xl font-bold text-white truncate">{aiEmployee?.name || 'Luna'}</span>
            <Badge variant={aiEmployee?.status === 'ACTIVE' ? 'success' : 'warning'}>
              {aiEmployee?.status || 'ACTIVE'}
            </Badge>
          </div>
          <p className="text-[11px] text-slate-400 truncate">
            {aiEmployee?.status === 'ACTIVE' ? 'Active & Ready' : 'AI Receptionist Active'}
          </p>
        </div>

        {/* Card 2: Appointments Today */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3 min-w-0">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Appointments Today</span>
            <div className="w-8 h-8 rounded-lg bg-sky-500/10 text-sky-400 flex items-center justify-center">
              <Calendar className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline space-x-2">
            <span className="text-2xl font-black text-white">{apptsToday.length}</span>
            <span className="text-xs text-slate-400">({appointments.length} total)</span>
          </div>
          <Link to="/app/appointments" className="text-[11px] text-sky-400 hover:underline flex items-center space-x-1">
            <span>View booking calendar</span>
            <ArrowRight className="w-3 h-3" />
          </Link>
        </div>

        {/* Card 3: Open Conversations */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3 min-w-0">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Active Conversations</span>
            <div className="w-8 h-8 rounded-lg bg-indigo-500/10 text-indigo-400 flex items-center justify-center">
              <MessageSquare className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline space-x-2">
            <span className="text-2xl font-black text-white">{openConvs.length}</span>
            <span className="text-xs text-slate-400">inbox threads</span>
          </div>
          <Link to="/app/conversations" className="text-[11px] text-indigo-400 hover:underline flex items-center space-x-1">
            <span>Open unified inbox</span>
            <ArrowRight className="w-3 h-3" />
          </Link>
        </div>

        {/* Card 4: Plan Status */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3 min-w-0">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Subscription</span>
            <div className="w-8 h-8 rounded-lg bg-amber-500/10 text-amber-400 flex items-center justify-center">
              <CreditCard className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline space-x-2">
            <span className="text-lg font-bold text-white">
              {SUBSCRIPTION_PLANS[((billing?.planTier as PlanTier) || 'TRIAL')]?.name || '14-Day Free Trial'}
            </span>
            <Badge variant={billing?.subscription?.status === 'ACTIVE' ? 'brand' : 'warning'}>
              {billing?.subscription?.status || 'TRIALING'}
            </Badge>
          </div>
          <p className="text-[11px] text-slate-400 truncate">
            {billing?.subscription?.status === 'TRIALING'
              ? `${billing?.daysRemainingInTrial ?? 14} days remaining in trial`
              : billing?.subscription?.status === 'ACTIVE'
              ? 'Active recurring subscription'
              : 'Manage plan in Billing'}
          </p>
        </div>
      </div>

      {/* Grid: Upcoming Appointments & Recent Conversations */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-8">
        {/* Appointments Feed */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4 min-w-0">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div className="flex items-center space-x-2">
              <Calendar className="w-4 h-4 text-emerald-400" />
              <h3 className="text-sm font-bold text-white">Upcoming Appointments</h3>
            </div>
            <Link to="/app/appointments" className="text-xs text-emerald-400 hover:underline">
              View All
            </Link>
          </div>

          {appointments.length === 0 ? (
            <div className="text-center py-8 text-xs text-slate-400">
              No appointments booked yet. Try booking a test appointment via live chat!
            </div>
          ) : (
            <div className="space-y-3">
              {appointments.slice(0, 4).map((appt) => (
                <div
                  key={appt.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-slate-950/60 border border-slate-800 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-white truncate">{appt.customerName}</p>
                    <p className="text-slate-400 truncate">{appt.serviceName}</p>
                  </div>
                  <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-center gap-1 shrink-0">
                    <p className="text-slate-300 font-mono text-[11px]">
                      {new Date(appt.startTime).toLocaleDateString()} {new Date(appt.startTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </p>
                    <Badge variant={appt.status === 'CONFIRMED' ? 'success' : 'neutral'}>
                      {appt.status}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Conversations Feed */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4 min-w-0">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div className="flex items-center space-x-2">
              <MessageSquare className="w-4 h-4 text-emerald-400" />
              <h3 className="text-sm font-bold text-white">Recent Customer Inquiries</h3>
            </div>
            <Link to="/app/conversations" className="text-xs text-emerald-400 hover:underline">
              View Inbox
            </Link>
          </div>

          {conversations.length === 0 ? (
            <div className="text-center py-8 text-xs text-slate-400">
              No customer inquiries yet. Share your website chat link to start receiving conversations!
            </div>
          ) : (
            <div className="space-y-3">
              {conversations.slice(0, 4).map((conv) => (
                <Link
                  key={conv.id}
                  to="/app/conversations"
                  className="flex items-center justify-between p-3 rounded-xl bg-slate-950/60 border border-slate-800 text-xs hover:border-slate-700 transition block min-w-0"
                >
                  <div className="min-w-0 pr-2">
                    <p className="font-semibold text-white truncate">{conv.customerName || 'Visitor'}</p>
                    <p className="text-slate-400 truncate">{conv.lastMessage?.content || 'Started conversation'}</p>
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
