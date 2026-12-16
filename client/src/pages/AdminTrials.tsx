import React, { useState, useEffect, useCallback } from 'react';
import { Navigate } from 'react-router-dom';
import { AdminTrialRecord } from '@onceclic/shared';
import { useAuth } from '../context/AuthContext';
import { api } from '../api/client';
import { Badge } from '../components/Badge';
import { ShieldCheck, Search, RefreshCw, AlertCircle, Clock, Mail, Building2 } from 'lucide-react';

export const AdminTrialsPage: React.FC = () => {
  const { user, loading: authLoading } = useAuth();
  const [records, setRecords] = useState<AdminTrialRecord[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [search, setSearch] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const loadTrials = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getAdminTrials({
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        search: search.trim() || undefined,
      });
      setRecords(res.trials || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load free-trial customer accounts.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    if (user?.isPlatformAdmin) {
      loadTrials();
    }
  }, [user?.isPlatformAdmin, loadTrials]);

  if (!authLoading && !user?.isPlatformAdmin) {
    return <Navigate to="/app" replace />;
  }

  const formatDate = (iso: string | null) => {
    if (!iso) return '—';
    const d = new Date(iso);
    return isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  };

  const statusVariant = (status: AdminTrialRecord['trialStatus']) => {
    if (status === 'ACTIVE') return 'success';
    if (status === 'CONVERTED') return 'info';
    if (status === 'CONSUMED') return 'warning';
    return 'danger';
  };

  return (
    <div className="space-y-6 max-w-6xl min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-[#080D1B] flex items-center gap-2 tracking-tight">
            <ShieldCheck className="w-6 h-6 text-[#6657F5] shrink-0" />
            <span>Platform Free-Trial Directory</span>
          </h1>
          <p className="text-xs sm:text-sm text-[#64748B] mt-1">
            Admin-only visibility into real registered trial accounts, status, and AI voice-minute usage.
          </p>
        </div>

        <button
          onClick={loadTrials}
          disabled={loading}
          className="oc-btn-secondary-light px-4 py-2 text-xs self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {['ALL', 'ACTIVE', 'CONSUMED', 'EXPIRED', 'CONVERTED'].map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-lg font-semibold border transition ${
                statusFilter === st
                  ? 'bg-[#6657F5] border-[#6657F5] text-white'
                  : 'bg-white border-slate-200 text-[#64748B] hover:text-[#080D1B]'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by email or business..."
            className="w-full bg-white border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-xs text-[#080D1B] focus:outline-none focus:border-[#6657F5]"
          />
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <div className="w-8 h-8 border-2 border-[#6657F5] border-t-transparent rounded-full animate-spin" />
        </div>
      ) : error ? (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-6 flex items-center gap-3 text-xs text-rose-700">
          <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
          <span>{error}</span>
        </div>
      ) : records.length === 0 ? (
        <div className="oc-card-light p-10 text-center space-y-2">
          <ShieldCheck className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm font-bold text-[#080D1B]">No free-trial records match this filter</p>
          <p className="text-xs text-[#64748B]">Try clearing your search or status filter.</p>
        </div>
      ) : (
        <div className="oc-card-light overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-[#F8FAFC] text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                  <th className="py-3 px-4">Registered Email</th>
                  <th className="py-3 px-4">Organization</th>
                  <th className="py-3 px-4">Signup Date</th>
                  <th className="py-3 px-4">Trial Start</th>
                  <th className="py-3 px-4">Trial Expiry</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Minutes Used</th>
                  <th className="py-3 px-4">Remaining</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {records.map((rec) => (
                  <tr key={`${rec.userId}-${rec.organizationId}-${rec.email}`} className="hover:bg-[#F8FAFC] transition">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2 text-[#080D1B] font-semibold">
                        <Mail className="w-3.5 h-3.5 text-[#6657F5] shrink-0" />
                        <span>{rec.email}</span>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-[#334155]">
                      <div className="flex items-center gap-1.5">
                        <Building2 className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
                        <span>{rec.organizationName}</span>
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-[#64748B] whitespace-nowrap">
                      {formatDate(rec.signupDate)}
                    </td>
                    <td className="py-3 px-4 font-mono text-[#64748B] whitespace-nowrap">
                      {formatDate(rec.trialStartDate)}
                    </td>
                    <td className="py-3 px-4 font-mono text-[#64748B] whitespace-nowrap">
                      {formatDate(rec.trialExpiryDate)}
                    </td>
                    <td className="py-3 px-4">
                      <Badge variant={statusVariant(rec.trialStatus)}>{rec.trialStatus}</Badge>
                    </td>
                    <td className="py-3 px-4 font-mono text-[#080D1B] whitespace-nowrap">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3 text-[#64748B]" />
                        <span>{rec.trialMinutesUsed} min</span>
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono whitespace-nowrap">
                      <span
                        className={
                          rec.trialMinutesRemaining <= 0
                            ? 'text-rose-600 font-bold'
                            : 'text-[#6657F5] font-semibold'
                        }
                      >
                        {rec.trialMinutesRemaining} / {rec.trialAllowanceMinutes} min
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
