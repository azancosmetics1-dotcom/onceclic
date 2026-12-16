import React, { useState, useEffect } from 'react';
import { api } from '../api/client';
import { EmailConnection } from '@onceclic/shared';
import { Badge } from '../components/Badge';
import { Mail, Save, CheckCircle2, AlertCircle, Copy, Check, Zap, Server } from 'lucide-react';

export const EmailPage: React.FC = () => {
  const [connection, setConnection] = useState<EmailConnection | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [copiedToken, setCopiedToken] = useState(false);
  const [copiedAddress, setCopiedAddress] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  const [formData, setFormData] = useState({
    providerType: 'WEBHOOK' as 'WEBHOOK' | 'SMTP_IMAP',
    smtpHost: '',
    smtpPort: 587,
    smtpUser: '',
    smtpPass: '',
    imapHost: '',
    imapPort: 993,
    imapUser: '',
    imapPass: '',
    isActive: false,
  });

  const loadEmailSettings = async () => {
    try {
      const data = await api.getEmailConnection();
      setConnection(data);
      setFormData({
        providerType: data.providerType,
        smtpHost: data.smtpHost || '',
        smtpPort: data.smtpPort || 587,
        smtpUser: data.smtpUser || '',
        smtpPass: '',
        imapHost: data.imapHost || '',
        imapPort: data.imapPort || 993,
        imapUser: data.imapUser || '',
        imapPass: '',
        isActive: data.isActive,
      });
    } catch (err) {
      console.error('[Email] Failed to load:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadEmailSettings();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveSuccess(false);

    try {
      const updated = await api.updateEmailConnection(formData);
      setConnection(updated);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err) {
      console.error('[Email] Update failed:', err);
    } finally {
      setSaving(false);
    }
  };

  const copy = (text: string, type: 'token' | 'address') => {
    navigator.clipboard.writeText(text);
    if (type === 'token') {
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 2000);
    } else {
      setCopiedAddress(true);
      setTimeout(() => setCopiedAddress(false), 2000);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <div className="w-8 h-8 border-2 border-[#6657F5] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const origin = window.location.origin;
  const webhookUrl = `${origin}/api/email/inbound`;

  return (
    <div className="space-y-6 sm:space-y-8 max-w-5xl w-full min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 min-w-0">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#080D1B] flex items-center gap-2 flex-wrap">
            <Mail className="w-6 h-6 text-[#6657F5] shrink-0" />
            <span>Automated Email Answering</span>
          </h1>
          <p className="text-xs sm:text-sm text-[#64748B] mt-1">
            Connect your business email to automatically answer incoming customer questions and schedule appointments.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Badge variant="warning">COMING SOON</Badge>
          <Badge variant={connection?.isActive ? 'success' : 'neutral'}>
            {connection?.isActive ? 'EMAIL CONNECTED' : 'EMAIL NOT CONNECTED'}
          </Badge>
        </div>
      </div>

      <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-2.5 text-xs text-amber-900">
        <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
        <span>
          <strong>Coming Soon:</strong> Automated inbound email answering is currently in development. Your live AI receptionist operates on Website AI Voice, Website Live Chat, and Calendar Booking with owner email alerts.
        </span>
      </div>

      {saveSuccess && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex items-center gap-2 text-xs text-emerald-700 font-semibold">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>Email settings updated successfully!</span>
        </div>
      )}

      <div className="oc-card-light p-5 sm:p-8 space-y-6 min-w-0">
        <div className="min-w-0">
          <h2 className="text-sm sm:text-base font-bold text-[#080D1B] flex items-center gap-2 flex-wrap">
            <Zap className="w-5 h-5 text-[#6657F5] shrink-0" />
            <span>Option 1: Inbound Email Webhook &amp; Forwarding (Recommended)</span>
          </h2>
          <p className="text-xs text-[#64748B] mt-1">
            Forward your support email to your dedicated address or configure SendGrid/Mailgun webhook.
          </p>
        </div>

        <div className="space-y-2 min-w-0">
          <label className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] block">
            Dedicated Inbound Reception Address
          </label>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 min-w-0">
            <input
              type="text"
              readOnly
              value={connection?.inboundAddress || ''}
              className="flex-1 bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-2.5 text-xs text-[#6657F5] font-mono focus:outline-none min-w-0 truncate"
            />
            <button
              onClick={() => copy(connection?.inboundAddress || '', 'address')}
              className="oc-btn-secondary-light px-4 py-2.5 text-xs shrink-0"
            >
              {copiedAddress ? <Check className="w-3.5 h-3.5 text-[#6657F5]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedAddress ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        </div>

        <div className="space-y-2 min-w-0">
          <label className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] block">
            Inbound Provider Webhook URL
          </label>
          <input
            type="text"
            readOnly
            value={webhookUrl}
            className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-2.5 text-xs text-[#080D1B] font-mono focus:outline-none min-w-0 truncate"
          />
        </div>

        <div className="space-y-2 min-w-0">
          <label className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] block">
            Webhook Secret Token (Header: x-webhook-token)
          </label>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 min-w-0">
            <input
              type="text"
              readOnly
              value={connection?.webhookToken || ''}
              className="flex-1 bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-2.5 text-xs text-[#080D1B] font-mono focus:outline-none min-w-0 truncate"
            />
            <button
              onClick={() => copy(connection?.webhookToken || '', 'token')}
              className="oc-btn-secondary-light px-4 py-2.5 text-xs shrink-0"
            >
              {copiedToken ? <Check className="w-3.5 h-3.5 text-[#6657F5]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedToken ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        </div>
      </div>

      <form onSubmit={handleSave} className="oc-card-light p-5 sm:p-8 space-y-6 min-w-0">
        <div className="min-w-0">
          <h2 className="text-sm sm:text-base font-bold text-[#080D1B] flex items-center gap-2 flex-wrap">
            <Server className="w-5 h-5 text-[#6657F5] shrink-0" />
            <span>Option 2: Direct SMTP / IMAP Mailbox Connection</span>
          </h2>
          <p className="text-xs text-[#64748B] mt-1">
            Provide your mail server credentials if you prefer direct connection over webhooks.
          </p>
        </div>

        <div className="flex items-center gap-3 p-4 bg-[#F8FAFC] border border-slate-200 rounded-xl min-w-0">
          <input
            type="checkbox"
            id="isActive"
            checked={formData.isActive}
            onChange={(e) => setFormData({ ...formData, isActive: e.target.checked })}
            className="w-4 h-4 rounded accent-[#6657F5] cursor-pointer shrink-0"
          />
          <label htmlFor="isActive" className="text-xs font-semibold text-[#080D1B] cursor-pointer">
            Enable Automatic AI Email Replies
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 min-w-0">
          <div className="space-y-4 min-w-0">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#64748B]">Outgoing Mail (SMTP)</h3>
            <div>
              <label className="block text-xs font-semibold text-[#080D1B] mb-1">SMTP Host</label>
              <input
                type="text"
                placeholder="smtp.mailgun.org"
                value={formData.smtpHost}
                onChange={(e) => setFormData({ ...formData, smtpHost: e.target.value })}
                className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-2 text-xs text-[#080D1B] focus:outline-none focus:border-[#6657F5]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#080D1B] mb-1">SMTP Port</label>
              <input
                type="number"
                value={formData.smtpPort}
                onChange={(e) => setFormData({ ...formData, smtpPort: parseInt(e.target.value, 10) || 587 })}
                className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-2 text-xs text-[#080D1B] focus:outline-none focus:border-[#6657F5]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#080D1B] mb-1">SMTP Username</label>
              <input
                type="text"
                value={formData.smtpUser}
                onChange={(e) => setFormData({ ...formData, smtpUser: e.target.value })}
                className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-2 text-xs text-[#080D1B] focus:outline-none focus:border-[#6657F5]"
              />
            </div>
          </div>

          <div className="space-y-4 min-w-0">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#64748B]">Incoming Mail (IMAP)</h3>
            <div>
              <label className="block text-xs font-semibold text-[#080D1B] mb-1">IMAP Host</label>
              <input
                type="text"
                placeholder="imap.mailgun.org"
                value={formData.imapHost}
                onChange={(e) => setFormData({ ...formData, imapHost: e.target.value })}
                className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-2 text-xs text-[#080D1B] focus:outline-none focus:border-[#6657F5]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#080D1B] mb-1">IMAP Port</label>
              <input
                type="number"
                value={formData.imapPort}
                onChange={(e) => setFormData({ ...formData, imapPort: parseInt(e.target.value, 10) || 993 })}
                className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-2 text-xs text-[#080D1B] focus:outline-none focus:border-[#6657F5]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#080D1B] mb-1">IMAP Username</label>
              <input
                type="text"
                value={formData.imapUser}
                onChange={(e) => setFormData({ ...formData, imapUser: e.target.value })}
                className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-2 text-xs text-[#080D1B] focus:outline-none focus:border-[#6657F5]"
              />
            </div>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-100 flex justify-end">
          <button type="submit" disabled={saving} className="oc-btn-primary w-full sm:w-auto px-6 py-2.5 text-xs">
            <Save className="w-4 h-4" />
            <span>{saving ? 'Saving...' : 'Save Email Configuration'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
