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
          <h1 className="text-2xl font-black text-white flex items-center space-x-2 tracking-tight">
            <ShieldCheck className="w-6 h-6 text-emerald-400 shrink-0" />
            <span>Platform Free-Trial Directory</span>
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Admin-only visibility into real registered trial accounts, status, and AI voice-minute usage.
          </p>
        </div>

        <button
          onClick={loadTrials}
          disabled={loading}
          className="inline-flex items-center space-x-1.5 px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold rounded-xl border border-slate-700 transition disabled:opacity-50 self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {['ALL', 'ACTIVE', 'CONSUMED', 'EXPIRED', 'CONVERTED'].map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-lg font-medium border transition ${
                statusFilter === st
                  ? 'bg-slate-800 border-emerald-500/50 text-emerald-400 font-bold'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by email or business..."
            className="w-full bg-slate-900 border border-slate-800 rounded-xl pl-9 pr-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
          />
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <div className="w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : error ? (
        <div className="bg-slate-900 border border-rose-500/30 rounded-2xl p-6 flex items-center space-x-3 text-xs text-rose-300">
          <AlertCircle className="w-5 h-5 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      ) : records.length === 0 ? (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-10 text-center space-y-2">
          <ShieldCheck className="w-8 h-8 text-slate-600 mx-auto" />
          <p className="text-sm font-bold text-white">No free-trial records match this filter</p>
          <p className="text-xs text-slate-400">Try clearing your search or status filter.</p>
        </div>
      ) : (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-bold uppercase tracking-wider text-slate-400">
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
              <tbody className="divide-y divide-slate-800/80 text-xs">
                {records.map((rec) => (
                  <tr key={`${rec.userId}-${rec.organizationId}-${rec.email}`} className="hover:bg-slate-800/30 transition">
                    <td className="py-3 px-4">
                      <div className="flex items-center space-x-2 text-white font-semibold">
                        <Mail className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span>{rec.email}</span>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-200">
                      <div className="flex items-center space-x-1.5">
                        <Building2 className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        <span>{rec.organizationName}</span>
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-300 whitespace-nowrap">
                      {formatDate(rec.signupDate)}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-300 whitespace-nowrap">
                      {formatDate(rec.trialStartDate)}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-300 whitespace-nowrap">
                      {formatDate(rec.trialExpiryDate)}
                    </td>
                    <td className="py-3 px-4">
                      <Badge variant={statusVariant(rec.trialStatus)}>{rec.trialStatus}</Badge>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-200 whitespace-nowrap">
                      <span className="inline-flex items-center space-x-1">
                        <Clock className="w-3 h-3 text-slate-500" />
                        <span>{rec.trialMinutesUsed} min</span>
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono whitespace-nowrap">
                      <span
                        className={
                          rec.trialMinutesRemaining <= 0
                            ? 'text-rose-400 font-bold'
                            : 'text-emerald-400 font-semibold'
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
