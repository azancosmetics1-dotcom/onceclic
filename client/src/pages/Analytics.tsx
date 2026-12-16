import React, { useState, useEffect } from 'react';
import { api } from '../api/client';
import { AnalyticsResponse, ConversationChannel } from '@onceclic/shared';
import {
  BarChart3,
  MessageSquare,
  Bot,
  CalendarCheck,
  Zap,
  Clock,
  AlertCircle,
  Globe,
  Mail,
  RefreshCw,
} from 'lucide-react';

export const AnalyticsPage: React.FC = () => {
  const [period, setPeriod] = useState<'today' | '7d' | '30d' | 'this_month' | 'custom'>('7d');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchAnalytics = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getAnalytics({
        period,
        startDate: period === 'custom' ? startDate : undefined,
        endDate: period === 'custom' ? endDate : undefined,
      });
      setData(res);
    } catch (err: any) {
      setError(err.message || 'Failed to load analytics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAnalytics();
  }, [period]);

  const handleCustomApply = (e: React.FormEvent) => {
    e.preventDefault();
    if (startDate && endDate) {
      fetchAnalytics();
    }
  };

  const kpis = data?.kpis;
  const aiUsage = data?.aiUsage;

  return (
    <div className="space-y-6 min-w-0">
      {/* Header & Filter Controls */}
      <div className="oc-card-light p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 min-w-0">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#080D1B] tracking-tight flex items-center gap-2.5">
            <BarChart3 className="w-6 h-6 text-[#6657F5] shrink-0" />
            <span>Customer &amp; AI Analytics</span>
          </h1>
          <p className="text-[#64748B] text-xs sm:text-sm mt-1">
            Real-time multi-tenant insights across your AI Receptionist, website traffic, and appointment bookings.
          </p>
        </div>

        {/* Date Presets Toolbar */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {(['today', '7d', '30d', 'this_month', 'custom'] as const).map((p) => (
            <button
              key={p}
              onClick={() => setPeriod(p)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                period === p
                  ? 'bg-[#6657F5] text-white shadow-sm'
                  : 'bg-[#F8FAFC] text-[#64748B] hover:text-[#080D1B] border border-slate-200'
              }`}
            >
              {p === 'today' && 'Today'}
              {p === '7d' && 'Last 7 Days'}
              {p === '30d' && 'Last 30 Days'}
              {p === 'this_month' && 'This Month'}
              {p === 'custom' && 'Custom Range'}
            </button>
          ))}

          <button
            onClick={fetchAnalytics}
            title="Refresh"
            disabled={loading}
            className="p-2 bg-[#F8FAFC] hover:bg-slate-100 text-[#64748B] hover:text-[#080D1B] rounded-lg border border-slate-200 transition disabled:opacity-50 shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Custom Date Form */}
      {period === 'custom' && (
        <form onSubmit={handleCustomApply} className="oc-card-light flex flex-wrap items-center gap-3 p-4 min-w-0">
          <div className="flex items-center gap-2">
            <label className="text-xs text-[#64748B] font-semibold">Start:</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="bg-[#F8FAFC] border border-slate-200 text-[#080D1B] rounded-lg px-3 py-1.5 text-xs focus:outline-none focus:border-[#6657F5]"
            />
          </div>
          <div className="flex items-center gap-2">
            <label className="text-xs text-[#64748B] font-semibold">End:</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="bg-[#F8FAFC] border border-slate-200 text-[#080D1B] rounded-lg px-3 py-1.5 text-xs focus:outline-none focus:border-[#6657F5]"
            />
          </div>
          <button
            type="submit"
            disabled={!startDate || !endDate}
            className="oc-btn-primary px-4 py-1.5 text-xs"
          >
            Apply Range
          </button>
        </form>
      )}

      {error && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-sm flex items-center gap-2">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Overview KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="oc-card-light p-5 min-w-0">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">Total Conversations</span>
            <div className="w-9 h-9 rounded-xl bg-[#6657F5]/10 flex items-center justify-center text-[#6657F5]">
              <MessageSquare className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <span className="text-3xl font-extrabold text-[#080D1B] tracking-tight">
              {kpis?.totalConversations ?? 0}
            </span>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-[#64748B] border-t border-slate-100 pt-2.5">
            <span>Today: <strong className="text-[#080D1B]">{kpis?.conversationsToday ?? 0}</strong></span>
            <span>Week: <strong className="text-[#080D1B]">{kpis?.conversationsThisWeek ?? 0}</strong></span>
            <span>Month: <strong className="text-[#080D1B]">{kpis?.conversationsThisMonth ?? 0}</strong></span>
          </div>
        </div>

        <div className="oc-card-light p-5 min-w-0">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">AI Resolution Rate</span>
            <div className="w-9 h-9 rounded-xl bg-[#080D1B] flex items-center justify-center text-[#22D3EE]">
              <Bot className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-extrabold text-[#6657F5] tracking-tight">
              {kpis?.aiResolutionRate ?? 0}%
            </span>
            <span className="text-xs text-[#64748B] font-medium">auto-handled</span>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-[#64748B] border-t border-slate-100 pt-2.5">
            <span>AI responses: <strong className="text-[#080D1B]">{kpis?.aiResponses ?? 0}</strong></span>
            <span>Handoffs: <strong className="text-amber-600">{kpis?.humanHandoffs ?? 0}</strong></span>
          </div>
        </div>

        <div className="oc-card-light p-5 min-w-0">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">Booked Appointments</span>
            <div className="w-9 h-9 rounded-xl bg-cyan-50 flex items-center justify-center text-cyan-700">
              <CalendarCheck className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <span className="text-3xl font-extrabold text-[#080D1B] tracking-tight">
              {kpis?.appointmentsBooked ?? 0}
            </span>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-[#64748B] border-t border-slate-100 pt-2.5">
            <span>Requested: <strong className="text-[#080D1B]">{kpis?.appointmentsRequested ?? 0}</strong></span>
            <span>Completed: <strong className="text-emerald-600">{kpis?.appointmentsCompleted ?? 0}</strong></span>
            <span>Canceled: <strong className="text-rose-600">{kpis?.appointmentsCancelled ?? 0}</strong></span>
          </div>
        </div>

        <div className="oc-card-light p-5 min-w-0">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">Avg Response Time</span>
            <div className="w-9 h-9 rounded-xl bg-slate-100 flex items-center justify-center text-[#080D1B]">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-extrabold text-[#080D1B] tracking-tight">
              {kpis?.averageResponseTimeSeconds ?? 0}s
            </span>
            <span className="text-xs text-[#64748B] font-medium">instant AI</span>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-[#64748B] border-t border-slate-100 pt-2.5">
            <span>Web chat: <strong className="text-[#080D1B]">{kpis?.websiteConversations ?? 0}</strong></span>
            <span>Email: <strong className="text-[#080D1B]">{kpis?.emailConversations ?? 0}</strong></span>
          </div>
        </div>
      </div>

      {/* Main Charts & Breakdowns */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 oc-card-light p-4 sm:p-6 min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
            <div>
              <h2 className="text-base font-bold text-[#080D1B]">Activity Over Time</h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Conversations and appointments recorded in the selected period
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs font-medium shrink-0">
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-full bg-[#6657F5] inline-block" />
                <span className="text-[#080D1B]">Conversations</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-full bg-[#22D3EE] inline-block" />
                <span className="text-[#080D1B]">Appointments</span>
              </div>
            </div>
          </div>

          {data && data.timeSeries && data.timeSeries.length > 0 ? (
            <div className="space-y-4 min-w-0">
              <div className="h-56 flex items-end gap-2 pt-6 pb-2 px-2 border-b border-slate-200 overflow-x-auto max-w-full">
                {data.timeSeries.map((pt, idx) => {
                  const maxVal = Math.max(
                    1,
                    ...data.timeSeries.map((p) => Math.max(p.conversations, p.appointments))
                  );
                  const convHeight = Math.round((pt.conversations / maxVal) * 100);
                  const appHeight = Math.round((pt.appointments / maxVal) * 100);
                  const dateLabel = pt.date.slice(5);

                  return (
                    <div
                      key={idx}
                      className="flex-1 min-w-[28px] flex flex-col items-center gap-1.5 h-full justify-end group relative"
                    >
                      <div className="absolute bottom-full mb-2 hidden group-hover:flex flex-col bg-[#080D1B] text-white text-[10px] p-2 rounded-lg shadow-xl z-20 whitespace-nowrap">
                        <span className="font-bold">{pt.date}</span>
                        <span>Conversations: {pt.conversations}</span>
                        <span>Appointments: {pt.appointments}</span>
                      </div>

                      <div className="w-full flex items-end justify-center gap-1 h-44">
                        <div
                          style={{ height: `${Math.max(4, convHeight)}%` }}
                          className="w-2.5 bg-[#6657F5] rounded-t transition-all hover:bg-[#5546E8]"
                        />
                        <div
                          style={{ height: `${Math.max(4, appHeight)}%` }}
                          className="w-2.5 bg-[#22D3EE] rounded-t transition-all hover:brightness-95"
                        />
                      </div>
                      <span className="text-[10px] text-[#64748B] group-hover:text-[#080D1B] transition">
                        {dateLabel}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="py-16 text-center text-[#64748B] text-sm">
              No activity recorded in this period.
            </div>
          )}
        </div>

        <div className="oc-card-light p-4 sm:p-6 flex flex-col justify-between space-y-6 min-w-0">
          <div>
            <h2 className="text-base font-bold text-[#080D1B] mb-1">Channel Distribution</h2>
            <p className="text-xs text-[#64748B] mb-4">Traffic sources for incoming inquiries</p>

            <div className="space-y-3">
              {data?.channelBreakdown.map((item) => (
                <div key={item.channel} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#080D1B] flex items-center gap-1.5 truncate pr-2 font-medium">
                      {item.channel === ConversationChannel.WEB ? (
                        <Globe className="w-3.5 h-3.5 text-[#6657F5] shrink-0" />
                      ) : (
                        <Mail className="w-3.5 h-3.5 text-[#22D3EE] shrink-0" />
                      )}
                      <span className="truncate">
                        {item.channel === ConversationChannel.WEB ? 'Website Chat' : 'Business Email'}
                      </span>
                    </span>
                    <span className="font-semibold text-[#080D1B] shrink-0">
                      {item.count} ({item.percentage}%)
                    </span>
                  </div>
                  <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      style={{ width: `${item.percentage}%` }}
                      className={`h-full rounded-full ${
                        item.channel === ConversationChannel.WEB ? 'bg-[#6657F5]' : 'bg-[#22D3EE]'
                      }`}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="border-t border-slate-100 pt-5">
            <h2 className="text-base font-bold text-[#080D1B] mb-1">Appointment Status</h2>
            <p className="text-xs text-[#64748B] mb-4">Conversion and completion breakdown</p>

            <div className="space-y-2 text-xs">
              {data?.appointmentStatusBreakdown.map((item) => (
                <div
                  key={item.status}
                  className="flex items-center justify-between p-2.5 bg-[#F8FAFC] rounded-xl border border-slate-200/70"
                >
                  <span className="text-[#64748B] font-medium capitalize">{item.status.toLowerCase()}</span>
                  <span className="font-bold text-[#080D1B]">{item.count}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* AI Token & Cost Usage Section */}
      <div className="oc-card-light p-4 sm:p-6 min-w-0">
        <div className="flex items-center justify-between mb-5">
          <div>
            <h2 className="text-base font-bold text-[#080D1B] flex items-center gap-2">
              <Zap className="w-5 h-5 text-[#6657F5] shrink-0" />
              <span>AI Receptionist Usage &amp; Token Efficiency</span>
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              Accurate token telemetry and cost accounting from live AI orchestration and RAG retrieval
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="p-3.5 bg-[#F8FAFC] rounded-xl border border-slate-200 min-w-0">
            <span className="text-[11px] font-medium text-[#64748B] block truncate">Total AI Requests</span>
            <span className="text-lg font-extrabold text-[#080D1B] mt-1 block">{aiUsage?.totalRequests ?? 0}</span>
          </div>

          <div className="p-3.5 bg-[#F8FAFC] rounded-xl border border-slate-200 min-w-0">
            <span className="text-[11px] font-medium text-[#64748B] block truncate">Prompt Tokens</span>
            <span className="text-lg font-extrabold text-[#080D1B] mt-1 block truncate">
              {(aiUsage?.promptTokens ?? 0).toLocaleString()}
            </span>
          </div>

          <div className="p-3.5 bg-[#F8FAFC] rounded-xl border border-slate-200 min-w-0">
            <span className="text-[11px] font-medium text-[#64748B] block truncate">Completion Tokens</span>
            <span className="text-lg font-extrabold text-[#080D1B] mt-1 block truncate">
              {(aiUsage?.completionTokens ?? 0).toLocaleString()}
            </span>
          </div>

          <div className="p-3.5 bg-[#F8FAFC] rounded-xl border border-slate-200 min-w-0">
            <span className="text-[11px] font-medium text-[#64748B] block truncate">Total Tokens</span>
            <span className="text-lg font-extrabold text-[#6657F5] mt-1 block truncate">
              {(aiUsage?.totalTokens ?? 0).toLocaleString()}
            </span>
          </div>

          <div className="p-3.5 bg-[#F8FAFC] rounded-xl border border-slate-200 min-w-0">
            <span className="text-[11px] font-medium text-[#64748B] block truncate">Estimated Cost</span>
            <span className="text-lg font-extrabold text-[#080D1B] mt-1 block truncate">
              ${(aiUsage?.estimatedCostUsd ?? 0).toFixed(4)}
            </span>
          </div>

          <div className="p-3.5 bg-[#F8FAFC] rounded-xl border border-slate-200 min-w-0">
            <span className="text-[11px] font-medium text-[#64748B] block truncate">Success Rate</span>
            <span className="text-lg font-extrabold text-[#080D1B] mt-1 block">
              {(aiUsage?.totalRequests ?? 0) > 0
                ? `${Math.round(((aiUsage?.successfulRequests ?? 0) / (aiUsage?.totalRequests ?? 1)) * 100)}%`
                : '100%'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
