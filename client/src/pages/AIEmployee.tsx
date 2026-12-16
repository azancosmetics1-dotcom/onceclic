import React, { useState, useEffect } from 'react';
import { api } from '../api/client';
import { AIEmployee, AIEmployeeStatus } from '@onceclic/shared';
import { Badge } from '../components/Badge';
import { Bot, Save, CheckCircle2, Zap, Activity } from 'lucide-react';

export const AIEmployeePage: React.FC = () => {
  const [employee, setEmployee] = useState<AIEmployee | null>(null);
  const [health, setHealth] = useState<any>(null);
  const [usage, setUsage] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  useEffect(() => {
    async function loadData() {
      try {
        const [emp, h, u] = await Promise.all([
          api.getAIEmployee(),
          api.getAIHealth().catch(() => null),
          api.getAIUsage().catch(() => null),
        ]);
        setEmployee(emp);
        setHealth(h);
        setUsage(u);
      } catch (err) {
        console.error('[AIEmployee] Load failed:', err);
      } finally {
        setLoading(false);
      }
    }
    loadData();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!employee) return;
    setSaving(true);
    setSaveSuccess(false);

    try {
      await api.updateAIEmployee(employee);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err) {
      console.error('[AIEmployee] Save failed:', err);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <div className="w-8 h-8 border-2 border-[#6657F5] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6 sm:space-y-8 max-w-5xl w-full min-w-0">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 min-w-0">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#080D1B] flex items-center gap-2 flex-wrap">
            <Bot className="w-6 h-6 text-[#6657F5] shrink-0" />
            <span>AI Employee Configuration</span>
          </h1>
          <p className="text-xs sm:text-sm text-[#64748B] mt-1">
            Customize the behavior, personality, and instructions of your AI Receptionist.
          </p>
        </div>

        {saveSuccess && (
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold self-start sm:self-auto">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>Changes saved successfully!</span>
          </div>
        )}
      </div>

      {/* Provider Status Diagnostic Banner */}
      <div className="oc-card-light p-4 sm:p-5 min-w-0">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
              health?.available
                ? 'bg-[#6657F5]/10 text-[#6657F5] border border-[#6657F5]/20'
                : 'bg-amber-50 text-amber-600 border border-amber-200'
            }`}
          >
            <Zap className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-bold text-[#080D1B]">AI Provider: {health?.provider || 'Gemini'}</h3>
              <Badge variant={health?.available ? 'success' : 'warning'}>
                {health?.available ? 'Operational' : 'Provider Setup Required'}
              </Badge>
            </div>
            <p className="text-xs text-[#64748B] mt-1 break-words">
              Model: <span className="font-mono text-[#080D1B]">{health?.model || 'gemini-3.5-flash-lite'}</span>
            </p>
            {!health?.available && (
              <p className="text-xs text-amber-800 mt-2 bg-amber-50 border border-amber-200 rounded-lg p-2.5 break-words">
                <strong>Notice:</strong> {health?.error || 'AI Provider is not configured in server environment.'}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Configuration Form */}
      {employee && (
        <form onSubmit={handleSave} className="oc-card-light p-5 sm:p-8 space-y-6 min-w-0">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6">
            <div>
              <label className="block text-xs font-semibold text-[#080D1B] mb-1.5">Receptionist Name</label>
              <input
                type="text"
                required
                value={employee.name}
                onChange={(e) => setEmployee({ ...employee, name: e.target.value })}
                className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-2.5 text-sm text-[#080D1B] focus:outline-none focus:border-[#6657F5] focus:bg-white transition"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#080D1B] mb-1.5">Role Title</label>
              <input
                type="text"
                required
                value={employee.roleTitle}
                onChange={(e) => setEmployee({ ...employee, roleTitle: e.target.value })}
                className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-2.5 text-sm text-[#080D1B] focus:outline-none focus:border-[#6657F5] focus:bg-white transition"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#080D1B] mb-1.5">
                Tone &amp; Communication Style
              </label>
              <input
                type="text"
                value={employee.tone}
                onChange={(e) => setEmployee({ ...employee, tone: e.target.value })}
                placeholder="e.g. friendly, professional, courteous, concise"
                className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-2.5 text-sm text-[#080D1B] focus:outline-none focus:border-[#6657F5] focus:bg-white transition"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#080D1B] mb-1.5">Status</label>
              <select
                value={employee.status}
                onChange={(e) => setEmployee({ ...employee, status: e.target.value as AIEmployeeStatus })}
                className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-2.5 text-sm text-[#080D1B] focus:outline-none focus:border-[#6657F5] focus:bg-white transition"
              >
                <option value={AIEmployeeStatus.ACTIVE}>ACTIVE (Replies automatically)</option>
                <option value={AIEmployeeStatus.DRAFT}>DRAFT (Testing mode)</option>
                <option value={AIEmployeeStatus.INACTIVE}>INACTIVE (Paused)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#080D1B] mb-1.5">Welcome Greeting Message</label>
            <textarea
              rows={2}
              required
              value={employee.greetingMessage}
              onChange={(e) => setEmployee({ ...employee, greetingMessage: e.target.value })}
              className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-2.5 text-sm text-[#080D1B] focus:outline-none focus:border-[#6657F5] focus:bg-white resize-none transition"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#080D1B] mb-1.5">
              Custom Instructions &amp; Business Rules
            </label>
            <p className="text-[11px] text-[#64748B] mb-2">
              Specific instructions for how the AI should answer, booking criteria, or promotional notices.
            </p>
            <textarea
              rows={4}
              required
              value={employee.instructions}
              onChange={(e) => setEmployee({ ...employee, instructions: e.target.value })}
              className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-2.5 text-xs font-mono text-[#080D1B] focus:outline-none focus:border-[#6657F5] focus:bg-white resize-none transition"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#080D1B] mb-1.5">
              Fallback &amp; Missing Information Message
            </label>
            <p className="text-[11px] text-[#64748B] mb-2">
              What the AI says when it does not know the answer, instead of hallucinating.
            </p>
            <textarea
              rows={2}
              required
              value={employee.fallbackMessage}
              onChange={(e) => setEmployee({ ...employee, fallbackMessage: e.target.value })}
              className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-2.5 text-sm text-[#080D1B] focus:outline-none focus:border-[#6657F5] focus:bg-white resize-none transition"
            />
          </div>

          <div className="pt-4 border-t border-slate-100 flex justify-end">
            <button type="submit" disabled={saving} className="oc-btn-primary w-full sm:w-auto px-6 py-2.5 text-xs">
              <Save className="w-4 h-4" />
              <span>{saving ? 'Saving...' : 'Save AI Settings'}</span>
            </button>
          </div>
        </form>
      )}

      {/* AI Usage & Cost Summary */}
      {usage && (
        <div className="oc-card-light p-4 sm:p-6 space-y-4 min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#6657F5] shrink-0" />
              <h3 className="text-sm font-bold text-[#080D1B]">AI Token &amp; Cost Tracker</h3>
            </div>
            <span className="text-xs text-[#64748B] font-mono">
              Total Incurred: ${usage.summary?.totalCostUsd || '0.0000'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 text-center">
            <div className="bg-[#F8FAFC] p-4 rounded-xl border border-slate-200 min-w-0">
              <p className="text-xs text-[#64748B]">Total Tokens</p>
              <p className="text-lg font-bold text-[#080D1B] font-mono mt-1">{usage.summary?.totalTokens || 0}</p>
            </div>
            <div className="bg-[#F8FAFC] p-4 rounded-xl border border-slate-200 min-w-0">
              <p className="text-xs text-[#64748B]">AI Invocations</p>
              <p className="text-lg font-bold text-[#080D1B] font-mono mt-1">{usage.summary?.totalRequests || 0}</p>
            </div>
            <div className="bg-[#F8FAFC] p-4 rounded-xl border border-slate-200 min-w-0">
              <p className="text-xs text-[#64748B]">Estimated Cost (USD)</p>
              <p className="text-lg font-bold text-[#6657F5] font-mono mt-1">
                ${usage.summary?.totalCostUsd || '0.0000'}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
