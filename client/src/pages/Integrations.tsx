import React, { useState, useEffect } from 'react';
import { api } from '../api/client';
import {
  WebsiteConnectionConfig,
  EmailIntegrationConfig,
  GoogleCalendarConfig,
  InstagramIntegrationConfig,
  FacebookIntegrationConfig,
  IntegrationStatus,
} from '@onceclic/shared';
import {
  Globe,
  Mail,
  Calendar,
  Instagram,
  Facebook,
  Copy,
  Check,
  ExternalLink,
  ShieldCheck,
  AlertTriangle,
  RefreshCw,
  Power,
  Layers,
  CheckCircle2,
  Smartphone,
  Monitor,
  X,
  Bot,
} from 'lucide-react';

export const IntegrationsPage: React.FC = () => {
  const [websiteConfig, setWebsiteConfig] = useState<WebsiteConnectionConfig | null>(null);
  const [emailConfig, setEmailConfig] = useState<EmailIntegrationConfig | null>(null);
  const [calendarConfig, setCalendarConfig] = useState<GoogleCalendarConfig | null>(null);
  const [instagramConfig, setInstagramConfig] = useState<InstagramIntegrationConfig | null>(null);
  const [facebookConfig, setFacebookConfig] = useState<FacebookIntegrationConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [verifyingWebsite, setVerifyingWebsite] = useState(false);
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'mobile'>('mobile');

  const [connectingCalendar, setConnectingCalendar] = useState(false);
  const [actionMessage, setActionMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadIntegrations = async () => {
    setLoading(true);
    try {
      const [wRes, eRes, cRes, igRes, fbRes] = await Promise.all([
        api.getWebsiteIntegration(),
        api.getEmailIntegration(),
        api.getGoogleCalendarIntegration(),
        api.getInstagramIntegration().catch(() => null),
        api.getFacebookIntegration().catch(() => null),
      ]);
      setWebsiteConfig(wRes);
      setEmailConfig(eRes);
      setCalendarConfig(cRes);
      if (igRes) setInstagramConfig(igRes);
      if (fbRes) setFacebookConfig(fbRes);
    } catch (err: any) {
      setActionMessage({ type: 'error', text: err.message || 'Failed to load integration configurations.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadIntegrations();

    const params = new URLSearchParams(window.location.search);
    if (params.get('calendar_connected') === 'true') {
      setActionMessage({ type: 'success', text: 'Google Calendar successfully connected and synced!' });
      window.history.replaceState({}, document.title, window.location.pathname);
    } else if (params.get('email_connected') === 'true') {
      const connectedAddr = params.get('email') || '';
      setActionMessage({
        type: 'success',
        text: `Gmail mailbox ${connectedAddr ? `(${connectedAddr}) ` : ''}connected and verified!`,
      });
      window.history.replaceState({}, document.title, window.location.pathname);
    } else if (params.get('instagram_connected') === 'true') {
      const igUser = params.get('username') || '';
      setActionMessage({
        type: 'success',
        text: `Instagram account ${igUser ? `(@${igUser}) ` : ''}connected and active!`,
      });
      window.history.replaceState({}, document.title, window.location.pathname);
    } else if (params.get('facebook_connected') === 'true') {
      const fbPage = params.get('pageName') || params.get('username') || '';
      setActionMessage({
        type: 'success',
        text: `Facebook Page ${fbPage ? `(${fbPage}) ` : ''}connected and active!`,
      });
      window.history.replaceState({}, document.title, window.location.pathname);
    } else if (params.get('error')) {
      setActionMessage({ type: 'error', text: `Integration error: ${params.get('error')}` });
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, []);

  const handleCopySnippet = () => {
    if (!websiteConfig?.embedScriptSnippet) return;
    navigator.clipboard.writeText(websiteConfig.embedScriptSnippet);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const handleVerifyWebsite = async () => {
    setVerifyingWebsite(true);
    setActionMessage(null);
    try {
      const updated = await api.verifyWebsiteIntegration();
      setWebsiteConfig(updated);
      setActionMessage({ type: 'success', text: 'Website integration verified and active!' });
    } catch (err: any) {
      setActionMessage({ type: 'error', text: err.message || 'Website verification failed.' });
    } finally {
      setVerifyingWebsite(false);
    }
  };

  const handleDisconnectWebsite = async () => {
    if (!confirm('Are you sure you want to disconnect the website chat widget?')) return;
    try {
      const updated = await api.disconnectWebsiteIntegration();
      setWebsiteConfig(updated);
      setActionMessage({ type: 'success', text: 'Website widget disconnected.' });
    } catch (err: any) {
      setActionMessage({ type: 'error', text: err.message || 'Failed to disconnect website.' });
    }
  };

  const handleDisconnectEmail = async () => {
    if (!confirm('Are you sure you want to disconnect this business email?')) return;
    try {
      const updated = await api.disconnectEmailIntegration();
      setEmailConfig(updated);
      setActionMessage({ type: 'success', text: 'Gmail mailbox disconnected.' });
    } catch (err: any) {
      setActionMessage({ type: 'error', text: err.message || 'Failed to disconnect email.' });
    }
  };

  const handleConnectGoogleCalendar = async () => {
    setConnectingCalendar(true);
    setActionMessage(null);
    try {
      const { url } = await api.getGoogleCalendarAuthUrl('/app/integrations');
      window.location.href = url;
    } catch (err: any) {
      setActionMessage({ type: 'error', text: err.message || 'Failed to initiate Google Calendar connection.' });
      setConnectingCalendar(false);
    }
  };

  const handleDisconnectGoogleCalendar = async () => {
    if (!confirm('Are you sure you want to disconnect Google Calendar? Appointments will no longer synchronize.'))
      return;
    try {
      const updated = await api.disconnectGoogleCalendarIntegration();
      setCalendarConfig(updated);
      setActionMessage({ type: 'success', text: 'Google Calendar disconnected.' });
    } catch (err: any) {
      setActionMessage({ type: 'error', text: err.message || 'Failed to disconnect Google Calendar.' });
    }
  };

  const handleDisconnectInstagram = async () => {
    if (!confirm('Are you sure you want to disconnect Instagram? The AI receptionist will stop responding to Instagram DMs.'))
      return;
    try {
      const updated = await api.disconnectInstagramIntegration();
      setInstagramConfig(updated);
      setActionMessage({ type: 'success', text: 'Instagram account disconnected.' });
    } catch (err: any) {
      setActionMessage({ type: 'error', text: err.message || 'Failed to disconnect Instagram.' });
    }
  };

  const handleDisconnectFacebook = async () => {
    if (!confirm('Are you sure you want to disconnect Facebook? The AI receptionist will stop responding to Facebook Page messages.'))
      return;
    try {
      const updated = await api.disconnectFacebookIntegration();
      setFacebookConfig(updated);
      setActionMessage({ type: 'success', text: 'Facebook Page disconnected.' });
    } catch (err: any) {
      setActionMessage({ type: 'error', text: err.message || 'Failed to disconnect Facebook.' });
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
    <div className="space-y-6 max-w-6xl w-full min-w-0">
      {/* Header */}
      <div className="oc-card-light p-5 sm:p-6 min-w-0">
        <h1 className="text-xl sm:text-2xl font-extrabold text-[#080D1B] tracking-tight flex items-center gap-2.5 flex-wrap">
          <Layers className="w-6 h-6 text-[#6657F5] shrink-0" />
          <span>Channel &amp; Calendar Integrations</span>
        </h1>
        <p className="text-[#64748B] text-xs sm:text-sm mt-1">
          Connect your website AI voice &amp; chat widget and optional Google Calendar synchronization. PSTN phone numbers and social/email channels are marked Coming Soon.
        </p>
      </div>

      {actionMessage && (
        <div
          className={`p-4 rounded-xl text-xs sm:text-sm flex items-start sm:items-center gap-2.5 break-words border ${
            actionMessage.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {actionMessage.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-600 mt-0.5 sm:mt-0" />
          ) : (
            <AlertTriangle className="w-5 h-5 shrink-0 text-rose-600 mt-0.5 sm:mt-0" />
          )}
          <span className="min-w-0 flex-1">{actionMessage.text}</span>
        </div>
      )}

      {/* 1. Google Calendar Integration */}
      <div className="oc-card-light p-5 sm:p-6 space-y-5 min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div className="flex items-start sm:items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 shrink-0">
              <Calendar className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-[#080D1B] flex items-center gap-2 flex-wrap">
                <span>Google Calendar</span>
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                    calendarConfig?.status === IntegrationStatus.CONNECTED
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : calendarConfig?.status === IntegrationStatus.DISCONNECTED
                      ? 'bg-rose-50 text-rose-700 border border-rose-200'
                      : 'bg-slate-100 text-[#64748B] border border-slate-200'
                  }`}
                >
                  {calendarConfig?.status === IntegrationStatus.CONNECTED && '● CONNECTED'}
                  {calendarConfig?.status === IntegrationStatus.DISCONNECTED && '● DISCONNECTED'}
                  {calendarConfig?.status === IntegrationStatus.NOT_CONNECTED && '○ NOT CONNECTED'}
                </span>
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Optional two-way synchronization with your external Google Calendar. Your ONCEClic native calendar remains active even when Google Calendar is disconnected.
              </p>
            </div>
          </div>
        </div>

        {calendarConfig?.status === IntegrationStatus.CONNECTED ? (
          <div className="bg-[#F8FAFC] p-4 sm:p-5 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4 min-w-0">
            <div className="min-w-0">
              <span className="text-xs text-[#64748B] block font-medium">Connected Calendar:</span>
              <span className="text-sm sm:text-base font-bold text-[#080D1B] mt-0.5 block truncate">
                {calendarConfig.calendarSummary || 'Primary Google Calendar'}
              </span>
              <span className="text-xs text-emerald-700 mt-1 block font-medium">
                ● 2-Way Sync Active (Busy/Free Availability + Appointment Events)
              </span>
            </div>
            <button
              onClick={handleDisconnectGoogleCalendar}
              className="inline-flex items-center justify-center gap-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 px-4 py-2.5 rounded-xl text-xs font-semibold transition w-full sm:w-auto"
            >
              <Power className="w-3.5 h-3.5" />
              <span>Disconnect Calendar</span>
            </button>
          </div>
        ) : (
          <div className="bg-[#F8FAFC] p-4 sm:p-5 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4 min-w-0">
            <div className="min-w-0">
              <span className="text-sm font-semibold text-[#080D1B] block">Optional Google Calendar Sync</span>
              <span className="text-xs text-[#64748B] mt-1 block">
                Your built-in ONCEClic calendar already powers all AI and web bookings automatically. Connect Google Calendar optionally to mirror events two-way.
              </span>
            </div>
            <button
              onClick={handleConnectGoogleCalendar}
              disabled={connectingCalendar}
              className="oc-btn-primary px-5 py-2.5 text-xs w-full sm:w-auto shrink-0"
            >
              {connectingCalendar ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Calendar className="w-4 h-4" />}
              <span>Connect Google Calendar</span>
            </button>
          </div>
        )}
      </div>

      {/* 2. Website Connection Card */}
      <div className="oc-card-light p-5 sm:p-6 space-y-5 min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div className="flex items-start sm:items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-[#6657F5]/10 border border-[#6657F5]/20 flex items-center justify-center text-[#6657F5] shrink-0">
              <Globe className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-[#080D1B] flex items-center gap-2 flex-wrap">
                <span>Website Chat Widget</span>
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                    websiteConfig?.status === IntegrationStatus.CONNECTED
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : websiteConfig?.status === IntegrationStatus.DISCONNECTED
                      ? 'bg-rose-50 text-rose-700 border border-rose-200'
                      : 'bg-slate-100 text-[#64748B] border border-slate-200'
                  }`}
                >
                  {websiteConfig?.status === IntegrationStatus.CONNECTED && '● ACTIVE'}
                  {websiteConfig?.status === IntegrationStatus.DISCONNECTED && '● DISABLED'}
                  {websiteConfig?.status === IntegrationStatus.NOT_CONNECTED && '○ READY'}
                </span>
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Embed your AI receptionist on your website with a single copy-paste script.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              onClick={() => setShowPreviewModal(true)}
              className="oc-btn-secondary-light px-3.5 py-2 text-xs flex-1 sm:flex-initial"
            >
              <ExternalLink className="w-3.5 h-3.5 text-[#6657F5]" />
              <span>Preview Hosted Chat</span>
            </button>
            {websiteConfig?.status === IntegrationStatus.CONNECTED ? (
              <button
                onClick={handleDisconnectWebsite}
                className="inline-flex items-center justify-center gap-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 px-3.5 py-2 rounded-xl text-xs font-semibold transition flex-1 sm:flex-initial"
              >
                <Power className="w-3.5 h-3.5" />
                <span>Disable Widget</span>
              </button>
            ) : (
              <button
                onClick={handleVerifyWebsite}
                disabled={verifyingWebsite}
                className="oc-btn-primary px-4 py-2 text-xs flex-1 sm:flex-initial"
              >
                {verifyingWebsite ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                <span>Verify &amp; Activate</span>
              </button>
            )}
          </div>
        </div>

        <div className="space-y-2 min-w-0">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <label className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
              Embed Script Snippet (Paste before &lt;/body&gt;)
            </label>
            <button
              onClick={handleCopySnippet}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#6657F5] hover:underline transition"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied to clipboard!' : 'Copy Code'}</span>
            </button>
          </div>
          <div className="bg-[#080D1B] border border-white/10 rounded-xl p-4 font-mono text-xs text-[#A5B4FC] overflow-x-auto max-w-full min-w-0">
            <pre className="whitespace-pre font-mono text-[11px] sm:text-xs leading-relaxed">
              {websiteConfig?.embedScriptSnippet}
            </pre>
          </div>
        </div>
      </div>

      {/* 3. Email Channel Card */}
      <div className="oc-card-light p-5 sm:p-6 space-y-5 min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div className="flex items-start sm:items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-[#080D1B] shrink-0">
              <Mail className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-[#080D1B] flex items-center gap-2 flex-wrap">
                <span>Business Email Channel</span>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-amber-50 text-amber-700 border border-amber-200">
                  Coming Soon
                </span>
                {emailConfig?.status === IntegrationStatus.CONNECTED && (
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    ● CONNECTED
                  </span>
                )}
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Authorize your Gmail mailbox so ONCEClic can read inbound customer emails and send AI-drafted replies.
              </p>
            </div>
          </div>
        </div>

        {emailConfig?.status === IntegrationStatus.CONNECTED ? (
          <div className="bg-[#F8FAFC] p-4 sm:p-5 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4 min-w-0">
            <div className="min-w-0">
              <span className="text-xs text-[#64748B] block font-medium">Connected Gmail Mailbox:</span>
              <span className="text-sm sm:text-base font-bold text-[#080D1B] mt-0.5 block truncate">
                {emailConfig.connectedEmail}
              </span>
              <span className="text-xs text-emerald-700 mt-1 block font-medium">
                ● AI receptionist monitoring inbound inquiries via Gmail API
              </span>
            </div>
            <button
              onClick={handleDisconnectEmail}
              className="inline-flex items-center justify-center gap-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 px-4 py-2.5 rounded-xl text-xs font-semibold transition w-full sm:w-auto"
            >
              <Power className="w-3.5 h-3.5" />
              <span>Disconnect Email</span>
            </button>
          </div>
        ) : (
          <div className="bg-[#F8FAFC] p-4 sm:p-5 rounded-xl border border-slate-200 space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[#080D1B]">
                Inbound &amp; Outbound Email Receptionist
              </span>
              <span className="px-2 py-0.5 rounded text-[10px] font-semibold uppercase bg-slate-200/70 text-[#64748B]">
                Coming Soon
              </span>
            </div>
            <p className="text-xs text-[#64748B] leading-relaxed">
              Automated AI business email answering and drafting is currently in development and will be available in an upcoming update.
            </p>
          </div>
        )}
      </div>

      {/* 4. Instagram Card */}
      <div className="oc-card-light p-5 sm:p-6 space-y-5 min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div className="flex items-start sm:items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-pink-50 border border-pink-200 flex items-center justify-center text-pink-600 shrink-0">
              <Instagram className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-[#080D1B] flex items-center gap-2 flex-wrap">
                <span>Instagram AI Receptionist</span>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-amber-50 text-amber-700 border border-amber-200">
                  Coming Soon
                </span>
                {instagramConfig?.status === IntegrationStatus.CONNECTED && (
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    ● CONNECTED
                  </span>
                )}
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                AI receptionist responds 24/7 to customer direct messages (DMs) on your Instagram Business account.
              </p>
            </div>
          </div>
        </div>

        {instagramConfig?.status === IntegrationStatus.CONNECTED ? (
          <div className="bg-[#F8FAFC] p-4 sm:p-5 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4 min-w-0">
            <div className="min-w-0">
              <span className="text-xs text-[#64748B] block font-medium">Connected Instagram Account:</span>
              <span className="text-sm sm:text-base font-bold text-[#080D1B] mt-0.5 block truncate">
                @{instagramConfig.username || 'Connected Instagram Business'}
              </span>
              <span className="text-xs text-emerald-700 mt-1 block font-medium">
                ● AI receptionist actively monitoring and responding to incoming Instagram customer DMs
              </span>
            </div>
            <button
              onClick={handleDisconnectInstagram}
              className="inline-flex items-center justify-center gap-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 px-4 py-2.5 rounded-xl text-xs font-semibold transition w-full sm:w-auto"
            >
              <Power className="w-3.5 h-3.5" />
              <span>Disconnect Instagram</span>
            </button>
          </div>
        ) : (
          <div className="bg-[#F8FAFC] p-4 sm:p-5 rounded-xl border border-slate-200 space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[#080D1B]">
                Instagram Direct Messages (DMs)
              </span>
              <span className="px-2 py-0.5 rounded text-[10px] font-semibold uppercase bg-slate-200/70 text-[#64748B]">
                Coming Soon
              </span>
            </div>
            <p className="text-xs text-[#64748B] leading-relaxed">
              24/7 AI response automation for Instagram direct messages (DMs) is currently in development.
            </p>
          </div>
        )}
      </div>

      {/* 5. Facebook Page Card */}
      <div className="oc-card-light p-5 sm:p-6 space-y-5 min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div className="flex items-start sm:items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600 shrink-0">
              <Facebook className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-[#080D1B] flex items-center gap-2 flex-wrap">
                <span>Facebook Page AI Receptionist</span>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-amber-50 text-amber-700 border border-amber-200">
                  Coming Soon
                </span>
                {facebookConfig?.status === IntegrationStatus.CONNECTED && (
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    ● CONNECTED
                  </span>
                )}
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                AI receptionist responds 24/7 to customer messages on your authorized Facebook Business Page.
              </p>
            </div>
          </div>
        </div>

        {facebookConfig?.status === IntegrationStatus.CONNECTED ? (
          <div className="bg-[#F8FAFC] p-4 sm:p-5 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4 min-w-0">
            <div className="min-w-0">
              <span className="text-xs text-[#64748B] block font-medium">Connected Facebook Page:</span>
              <span className="text-sm sm:text-base font-bold text-[#080D1B] mt-0.5 block truncate">
                {facebookConfig.pageName || 'Connected Facebook Page'}
              </span>
              <span className="text-xs text-emerald-700 mt-1 block font-medium">
                ● AI receptionist actively monitoring and responding to incoming Facebook Page customer messages
              </span>
            </div>
            <button
              onClick={handleDisconnectFacebook}
              className="inline-flex items-center justify-center gap-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 px-4 py-2.5 rounded-xl text-xs font-semibold transition w-full sm:w-auto"
            >
              <Power className="w-3.5 h-3.5" />
              <span>Disconnect Facebook</span>
            </button>
          </div>
        ) : (
          <div className="bg-[#F8FAFC] p-4 sm:p-5 rounded-xl border border-slate-200 space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[#080D1B]">
                Facebook Messenger Receptionist
              </span>
              <span className="px-2 py-0.5 rounded text-[10px] font-semibold uppercase bg-slate-200/70 text-[#64748B]">
                Coming Soon
              </span>
            </div>
            <p className="text-xs text-[#64748B] leading-relaxed">
              24/7 AI inquiry answering and booking on Facebook Messenger is currently in development.
            </p>
          </div>
        )}
      </div>

      {/* Hosted Chat Preview Modal */}
      {showPreviewModal && websiteConfig && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-[#080D1B]/75 backdrop-blur-sm">
          <div
            className={`relative flex flex-col bg-[#080D1B] border border-white/15 rounded-2xl shadow-oc-elevated overflow-hidden transition-all duration-300 ${
              previewViewport === 'mobile'
                ? 'w-full max-w-[420px] h-[88vh] max-h-[740px]'
                : 'w-full max-w-4xl h-[88vh] max-h-[820px]'
            }`}
          >
            <div className="px-4 py-3 sm:px-5 sm:py-3.5 border-b border-white/10 bg-[#111A2D] flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-[#6657F5]/20 border border-[#6657F5]/30 flex items-center justify-center text-[#A5B4FC] shrink-0">
                  <Bot className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-xs sm:text-sm font-bold text-white truncate flex items-center gap-1.5">
                    <span>{websiteConfig.orgName || 'Hosted Chat Preview'}</span>
                    <span className="w-2 h-2 rounded-full bg-[#22D3EE]" />
                  </h3>
                  <p className="text-[10px] text-slate-400 truncate">Live AI Receptionist Preview</p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <div className="hidden sm:flex items-center bg-[#080D1B] border border-white/10 rounded-lg p-0.5">
                  <button
                    onClick={() => setPreviewViewport('mobile')}
                    title="Mobile View"
                    className={`p-1.5 rounded-md text-xs font-medium transition ${
                      previewViewport === 'mobile'
                        ? 'bg-[#6657F5] text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setPreviewViewport('desktop')}
                    title="Desktop View"
                    className={`p-1.5 rounded-md text-xs font-medium transition ${
                      previewViewport === 'desktop'
                        ? 'bg-[#6657F5] text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Monitor className="w-3.5 h-3.5" />
                  </button>
                </div>

                <a
                  href={websiteConfig.publicChatUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Open in new window"
                  className="p-1.5 rounded-lg bg-[#080D1B] text-slate-300 hover:text-[#22D3EE] border border-white/10 transition"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>

                <button
                  onClick={() => setShowPreviewModal(false)}
                  title="Close preview"
                  className="p-1.5 rounded-lg bg-[#080D1B] text-slate-300 hover:text-rose-400 border border-white/10 transition"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 bg-[#080D1B] p-2 sm:p-3 overflow-hidden flex items-center justify-center min-w-0">
              <iframe
                src={`/chat/${websiteConfig.orgSlug}?embed=true`}
                title="Hosted Chat Preview"
                className="w-full h-full border-0 rounded-xl bg-[#080D1B]"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
