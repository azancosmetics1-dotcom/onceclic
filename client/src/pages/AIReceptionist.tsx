import React, { useEffect, useState, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import {
  CustomerVoiceConfig,
  VoicePhoneNumber,
  VoiceCallRecord,
  VoiceAnalyticsSummary,
  VoiceProvisioningStatus,
  TelephonyCountryInfo,
  AvailablePhoneNumber,
  DEFAULT_VOICE_PLAN_LIMITS,
  VoiceLeadNotificationRecord,
} from '@onceclic/shared';
import { BrowserVoiceSession, DeepgramDiagnostics, VoiceSessionStatus } from '../utils/vapiBrowserVoice';
import {
  Phone,
  PhoneCall,
  CheckCircle2,
  AlertCircle,
  Clock,
  Sparkles,
  HelpCircle,
  X,
  Volume2,
  Zap,
  Globe,
  ShieldCheck,
  AlertTriangle,
  RefreshCw,
  Info,
  Play,
  Pause,
  Settings,
  Scissors,
  ExternalLink,
  TrendingUp,
  Mic,
  MicOff,
  Copy,
  Check,
  Code,
  Lock,
} from 'lucide-react';
import { Badge } from '../components/Badge';

export const AIReceptionistPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const [config, setConfig] = useState<CustomerVoiceConfig | null>(null);
  const [calls, setCalls] = useState<VoiceCallRecord[]>([]);
  const [analytics, setAnalytics] = useState<VoiceAnalyticsSummary | null>(null);
  const [countries, setCountries] = useState<TelephonyCountryInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Active Tab State
  const initialTab = searchParams.get('tab') === 'phone' ? 'phone' : 'website';
  const [activeTab, setActiveTab] = useState<'website' | 'phone' | 'analytics' | 'settings'>(initialTab);

  // Browser Voice Tester State
  const [browserVoiceStatus, setBrowserVoiceStatus] = useState<VoiceSessionStatus>('idle');
  const [browserVoiceError, setBrowserVoiceError] = useState<string | null>(null);
  const [browserSttDiagnostics, setBrowserSttDiagnostics] = useState<DeepgramDiagnostics | null>(null);
  const [browserTranscripts, setBrowserTranscripts] = useState<Array<{ role: 'user' | 'assistant'; text: string }>>([]);
  const browserVoiceSessionRef = useRef<BrowserVoiceSession | null>(null);
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  // Industry Config State
  const [industryType, setIndustryType] = useState<string>('clinic');
  const [transferPhoneNumber, setTransferPhoneNumber] = useState<string>('');
  const [savingIndustryConfig, setSavingIndustryConfig] = useState(false);

  // Voice Lead Recovery Alerts State
  const [leadAlerts, setLeadAlerts] = useState<{
    recipientEmail: string | null;
    recipientSource: string | null;
    notifications: VoiceLeadNotificationRecord[];
  } | null>(null);

  // Audio recording player state
  const [playingRecordingId, setPlayingRecordingId] = useState<string | null>(null);
  const [recordingUrl, setRecordingUrl] = useState<string | null>(null);
  const [recordingLoading, setRecordingLoading] = useState<string | null>(null);
  const [recordingError, setRecordingError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const loadData = async () => {
    try {
      setLoading(true);
      setError(null);

      const [statusRes, callsRes, analyticsRes, countriesRes, industryRes, leadsRes] = await Promise.all([
        api.getVoiceStatus().catch(() => null),
        api.getVoiceCalls(50).catch(() => []),
        api.getVoiceAnalytics().catch(() => null),
        api.getVoiceCountries().catch(() => []),
        api.getIndustryConfig().catch(() => null),
        api.getVoiceLeadNotifications(20).catch(() => null),
      ]);

      if (statusRes) setConfig(statusRes);
      if (callsRes) setCalls(callsRes);
      if (analyticsRes) setAnalytics(analyticsRes);
      if (countriesRes) setCountries(countriesRes);
      if (leadsRes) setLeadAlerts(leadsRes);
      if (industryRes) {
        setIndustryType(industryRes.industryType || 'clinic');
        setTransferPhoneNumber(industryRes.transferPhoneNumber || '');
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load voice configuration');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    return () => {
      if (browserVoiceSessionRef.current) {
        browserVoiceSessionRef.current.stop();
      }
    };
  }, []);

  const handleStartBrowserVoiceTest = async () => {
    if (browserVoiceStatus === 'connecting' || browserVoiceStatus === 'active' || browserVoiceStatus === 'listening' || browserVoiceStatus === 'speaking') {
      return;
    }
    if (browserVoiceSessionRef.current) {
      browserVoiceSessionRef.current.stop();
      browserVoiceSessionRef.current = null;
    }
    try {
      setBrowserVoiceError(null);
      setBrowserSttDiagnostics(null);
      setBrowserTranscripts([]);
      const session = await api.startBrowserVoiceSession();
      if (!session?.sessionTicket && !session?.deepgramToken && (!session?.assistantId || !session?.vapiPublicKey)) {
        setBrowserVoiceError('AI voice receptionist assistant is not ready yet.');
        return;
      }

      const voice = new BrowserVoiceSession({
        provider: session.provider || (session.deepgramToken ? 'modular_voice' : session.sessionTicket ? 'gemini_live' : 'vapi'),
        sessionTicket: session.sessionTicket,
        deepgramToken: session.deepgramToken,
        sttWsUrl: session.sttWsUrl,
        fallbackSttWsUrl: session.fallbackSttWsUrl,
        voiceTurnUrl: session.voiceTurnUrl || '/api/voice/turn',
        pipeline: session.pipeline || 'modular_stt_server_tts',
        greetingText: session.greetingText,
        greetingAudioBase64: session.greetingAudioBase64,
        greetingSampleRate: session.greetingSampleRate,
        greetingResponseId: session.greetingResponseId,
        deepgramWsUrl: session.deepgramWsUrl,
        settings: session.settings,
        toolEndpointUrl: '/api/voice/tools/execute',
        sessionEndUrl: '/api/voice/session/end',
        wsUrl: session.wsUrl,
        assistantId: session.assistantId,
        publicKey: session.vapiPublicKey,
        maxDurationSeconds: session.maxDurationSeconds || 420,
        appointmentReminderSeconds: session.appointmentReminderSeconds || 120,
        callbacks: {
          onStatusChange: (status, err) => {
            setBrowserVoiceStatus(status);
            if (err) setBrowserVoiceError(err);
          },
          onDiagnosticsChange: (diag) => {
            setBrowserSttDiagnostics(diag);
          },
          onAppointmentReminder: () => {
            // Keep reminder as an internal signal without injecting synthetic text
          },
          onTranscript: (role, text, turnId) => {
            const cleanText = text?.trim();
            if (!cleanText) return;

            setBrowserTranscripts((prev) => {
              const effectiveId = turnId || `turn_${role}`;
              const existingIdx = prev.findIndex((t: any) => t.id === effectiveId);
              if (existingIdx >= 0) {
                const updated = [...prev];
                updated[existingIdx] = { role, text: cleanText, id: effectiveId } as any;
                return updated;
              }
              const last = prev[prev.length - 1];
              if (last && last.role === role) {
                if (last.text.trim() === cleanText) return prev;
                if (cleanText.startsWith(last.text.trim()) || last.text.trim().startsWith(cleanText)) {
                  const updated = [...prev];
                  updated[updated.length - 1] = { role, text: cleanText, id: effectiveId } as any;
                  return updated;
                }
              }
              return [...prev, { role, text: cleanText, id: effectiveId } as any];
            });
          },
        },
      });

      browserVoiceSessionRef.current = voice;
      await voice.start();
    } catch (err: any) {
      setBrowserVoiceError(err.message || 'Failed to start browser voice test session');
    }
  };

  const handleEndBrowserVoiceTest = () => {
    if (browserVoiceSessionRef.current) {
      browserVoiceSessionRef.current.stop();
      browserVoiceSessionRef.current = null;
    }
    setBrowserVoiceStatus('ended');
  };

  const handleCopySnippet = () => {
    if (!config?.embedSnippet) return;
    navigator.clipboard.writeText(config.embedSnippet);
    setCopiedSnippet(true);
    setTimeout(() => setCopiedSnippet(false), 2000);
  };

  const saveIndustryConfig = async () => {
    try {
      setSavingIndustryConfig(true);
      setError(null);
      await api.updateIndustryConfig({
        industryType,
        transferPhoneNumber: transferPhoneNumber.trim() || undefined,
      });
      setSuccessMsg('Voice agent settings updated successfully.');
      setTimeout(() => setSuccessMsg(null), 3000);
    } catch (err: any) {
      setError(err.message || 'Failed to save settings.');
    } finally {
      setSavingIndustryConfig(false);
    }
  };

  const playRecording = async (callId: string) => {
    if (playingRecordingId === callId) {
      audioRef.current?.pause();
      setPlayingRecordingId(null);
      return;
    }
    try {
      setRecordingLoading(callId);
      setRecordingError(null);
      const res = await api.getRecordingSignedUrl(callId);
      if (!res.signedUrl) {
        setRecordingError('Recording unavailable');
        setRecordingLoading(null);
        return;
      }
      setRecordingUrl(res.signedUrl);
      setPlayingRecordingId(callId);
      setRecordingLoading(null);
      setTimeout(() => {
        audioRef.current?.play().catch(() => {
          setRecordingError('Playback failed');
          setPlayingRecordingId(null);
        });
      }, 50);
    } catch (err: any) {
      setRecordingError(err.message || 'Failed to load recording');
      setRecordingLoading(null);
      setPlayingRecordingId(null);
    }
  };

  const formatDuration = (seconds?: number): string => {
    if (!seconds || seconds <= 0) return '0s';
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    if (mins > 0) return `${mins}m ${secs}s`;
    return `${secs}s`;
  };

  const PHONE_COMING_SOON_MSG =
    'Phone calling and phone number services are coming soon. ONCEClic currently supports AI voice conversations directly through your website.';

  const usage = config?.voiceUsage;
  const rawPlanTier = (usage?.planTier || 'PRO').toUpperCase();
  const planTier = (['FREE', 'TRIAL', 'STARTER', 'PRO', 'BUSINESS'].includes(rawPlanTier)
    ? rawPlanTier
    : 'PRO') as keyof typeof DEFAULT_VOICE_PLAN_LIMITS;
  const usedMinutes = usage?.usedMinutes ?? config?.browserVoiceMinutes ?? 0;
  const maxMinutes = usage?.includedMinutes ?? (DEFAULT_VOICE_PLAN_LIMITS[planTier] ?? 399);
  const minutePct = Math.min(100, Math.round((usedMinutes / Math.max(1, maxMinutes)) * 100));
  const isLimitReached = (usage?.remainingMinutes !== undefined && usage.remainingMinutes <= 0) || (usage?.minuteLimitReached ?? false) || (usedMinutes >= maxMinutes);

  if (loading) {
    return (
      <div className="p-8 max-w-7xl mx-auto flex items-center justify-center min-h-[400px]">
        <div className="w-8 h-8 border-2 border-[#6657F5] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-7">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-6">
        <div>
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-[#080D1B] text-[#22D3EE] shrink-0">
              <Sparkles className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl sm:text-2xl font-extrabold text-[#080D1B] tracking-tight">
                  AI Voice Receptionist
                </h1>
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#6657F5]/10 border border-[#6657F5]/20 text-[#6657F5]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#22D3EE] mr-1.5" />
                  Available Now
                </span>
              </div>
              <p className="text-xs sm:text-sm text-[#64748B] mt-1 max-w-3xl leading-relaxed">
                Give your website visitors a natural voice conversation with your AI receptionist directly through their browser without calling a phone number.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {config?.isVoiceReceptionistReady && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white text-xs font-semibold text-[#080D1B] border border-slate-200 shadow-oc-sm">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#6657F5]" />
              <span>AI Voice Receptionist Ready</span>
            </span>
          )}
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex items-center gap-1.5 border-b border-slate-200 overflow-x-auto pb-px">
        <button
          onClick={() => setActiveTab('website')}
          className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-t-xl transition border-b-2 whitespace-nowrap ${
            activeTab === 'website'
              ? 'border-[#6657F5] text-[#080D1B] bg-white'
              : 'border-transparent text-[#64748B] hover:text-[#080D1B]'
          }`}
        >
          <Sparkles className="w-4 h-4 text-[#6657F5]" />
          <span>Website AI Voice Agent</span>
          <span className="px-1.5 py-0.5 rounded text-[10px] bg-[#6657F5]/10 text-[#6657F5] font-semibold">
            Active
          </span>
        </button>

        <button
          onClick={() => setActiveTab('phone')}
          className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-t-xl transition border-b-2 whitespace-nowrap ${
            activeTab === 'phone'
              ? 'border-[#6657F5] text-[#080D1B] bg-white'
              : 'border-transparent text-[#64748B] hover:text-[#080D1B]'
          }`}
        >
          <Phone className="w-4 h-4 text-[#64748B]" />
          <span>AI Phone Receptionist &amp; Numbers</span>
          <span className="px-1.5 py-0.5 rounded text-[10px] bg-amber-50 text-amber-700 font-semibold border border-amber-200">
            Coming Soon
          </span>
        </button>

        <button
          onClick={() => setActiveTab('analytics')}
          className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-t-xl transition border-b-2 whitespace-nowrap ${
            activeTab === 'analytics'
              ? 'border-[#6657F5] text-[#080D1B] bg-white'
              : 'border-transparent text-[#64748B] hover:text-[#080D1B]'
          }`}
        >
          <TrendingUp className="w-4 h-4 text-[#64748B]" />
          <span>Browser Voice Analytics</span>
        </button>

        <button
          onClick={() => setActiveTab('settings')}
          className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-t-xl transition border-b-2 whitespace-nowrap ${
            activeTab === 'settings'
              ? 'border-[#6657F5] text-[#080D1B] bg-white'
              : 'border-transparent text-[#64748B] hover:text-[#080D1B]'
          }`}
        >
          <Settings className="w-4 h-4 text-[#64748B]" />
          <span>Industry &amp; Persona</span>
        </button>
      </div>

      {/* Global Alerts */}
      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 flex items-start gap-3 text-rose-700 text-sm">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <div>{error}</div>
        </div>
      )}

      {successMsg && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-3 text-emerald-700 text-sm">
          <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
          <div>{successMsg}</div>
        </div>
      )}

      {/* TAB 1: WEBSITE AI VOICE RECEPTIONIST */}
      {activeTab === 'website' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Monthly AI Voice Minutes Allowance */}
            <div className="lg:col-span-2 oc-card-light p-6 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#64748B] flex items-center gap-1.5">
                    <Mic className="w-3.5 h-3.5 text-[#6657F5]" />
                    <span>Monthly AI Voice Minute Allowance</span>
                  </span>
                  <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-[#6657F5]/10 text-[#6657F5] border border-[#6657F5]/20">
                    {planTier} Plan ({maxMinutes} min included)
                  </span>
                </div>

                <div className="mt-4 flex items-baseline justify-between flex-wrap gap-2">
                  <div className="flex items-baseline gap-2">
                    <span className={`text-3xl font-extrabold ${isLimitReached ? 'text-rose-600' : 'text-[#080D1B]'}`}>
                      {usedMinutes}
                    </span>
                    <span className="text-[#64748B] text-sm font-medium">/ {maxMinutes} AI voice minutes used</span>
                  </div>
                  <span className="text-xs text-[#64748B] bg-[#F8FAFC] px-2.5 py-0.5 rounded-lg border border-slate-200">
                    Browser Voice Sessions
                  </span>
                </div>

                {/* Progress Bar */}
                <div className="mt-3 w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      minutePct > 90
                        ? 'bg-rose-500'
                        : minutePct > 70
                        ? 'bg-amber-500'
                        : 'bg-gradient-to-r from-[#6657F5] to-[#22D3EE]'
                    }`}
                    style={{ width: `${minutePct}%` }}
                  />
                </div>

                <div className="mt-3 text-xs text-[#64748B] leading-relaxed">
                  AI voice minutes are consumed during browser-based voice conversations. Usage is strictly capped at your plan&apos;s included allowance with zero automated overage fees. Universal 7-minute (420-second) limit applies per conversation.
                </div>
              </div>

              <div className="mt-4 pt-4 border-t border-slate-100 flex flex-col sm:flex-row items-start sm:items-center justify-between text-xs text-[#64748B] gap-2">
                <div className="flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-[#6657F5] shrink-0" />
                  <span>
                    {planTier === 'TRIAL'
                      ? '14-Day Free Trial: 199 total minutes for the entire trial period.'
                      : 'Allowance resets monthly with your billing cycle.'}
                  </span>
                </div>
                {isLimitReached && (
                  <a href="/app/billing" className="inline-flex items-center text-xs font-bold text-[#6657F5] hover:underline">
                    Upgrade for More Minutes &rarr;
                  </a>
                )}
              </div>
            </div>

            {/* Deepgram Voice Agent Architecture Card */}
            <div className="oc-card-light p-6 flex flex-col justify-between">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-[#64748B] flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#6657F5]" />
                  <span>Voice Agent Architecture</span>
                </span>

                <div className="mt-4 space-y-2 text-xs">
                  <div className="flex justify-between py-1.5 border-b border-slate-100 gap-2">
                    <span className="text-[#64748B]">Voice Pipeline:</span>
                    <span className="font-semibold text-[#080D1B] text-right">Modular Deepgram STT + ONCEClic + Aura TTS</span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-slate-100 gap-2">
                    <span className="text-[#64748B]">Voice Orchestrator:</span>
                    <span className="font-semibold text-[#080D1B] text-right">ONCEClic Server LLM &amp; Tools</span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-slate-100 gap-2">
                    <span className="text-[#64748B]">Speech Recognition (STT):</span>
                    <span className={`font-semibold text-right ${browserSttDiagnostics?.sttFallbackActivated ? 'text-amber-700' : 'text-[#080D1B]'}`}>
                      {browserSttDiagnostics?.sttFallbackActivated
                        ? `Nova-2 Fallback (${browserSttDiagnostics.activeSttModel || 'nova-2'})`
                        : browserSttDiagnostics?.activeSttModel
                          ? `Deepgram STT (${browserSttDiagnostics.activeSttModel})`
                          : 'Deepgram Flux STT (flux-general-en)'}
                    </span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-slate-100 gap-2">
                    <span className="text-[#64748B]">Speech Generation (TTS):</span>
                    <span className="font-semibold text-[#080D1B] text-right">Deepgram Aura (aura-2-thalia-en)</span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-slate-100 gap-2">
                    <span className="text-[#64748B]">Text AI &amp; Knowledge:</span>
                    <span className="font-semibold text-[#080D1B] text-right">ONCEClic Tenant Knowledge Base</span>
                  </div>
                  <div className="flex justify-between py-1.5 gap-2">
                    <span className="text-[#64748B]">Calendar &amp; Tools:</span>
                    <span className="font-semibold text-[#6657F5] text-right">Real-Time DB Guaranteed</span>
                  </div>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 text-[11px] text-[#64748B]">
                Tenant isolation enforced &bull; Voice:{' '}
                {browserSttDiagnostics?.sttFallbackActivated
                  ? `Deepgram ${browserSttDiagnostics.activeSttModel || 'nova-2'} (/v1/listen fallback)`
                  : `Deepgram ${browserSttDiagnostics?.activeSttModel || 'flux-general-en'}`}{' '}
                &rarr; ONCEClic Orchestrator &rarr; Aura TTS
              </div>
            </div>
          </div>

          {/* Interactive In-Browser Voice Tester (Midnight Navy Console) */}
          <div className="rounded-2xl bg-[#080D1B] text-white border border-white/15 p-6 shadow-oc-elevated">
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 pb-4 border-b border-white/10">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-bold text-white">Live In-Browser Voice Tester</h2>
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#22D3EE]/15 text-[#22D3EE] uppercase tracking-wider border border-[#22D3EE]/30">
                    Interactive
                  </span>
                </div>
                <p className="text-xs text-slate-300 mt-1">
                  Test your dedicated AI receptionist right now using your browser microphone and speakers. Ask about your services or check appointment availability.
                </p>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                {browserVoiceStatus !== 'idle' && browserVoiceStatus !== 'ended' && browserVoiceStatus !== 'error' ? (
                  <button
                    onClick={handleEndBrowserVoiceTest}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs transition shadow-md"
                  >
                    <MicOff className="w-4 h-4" />
                    <span>End Voice Test</span>
                  </button>
                ) : (
                  <button onClick={handleStartBrowserVoiceTest} className="oc-btn-primary px-5 py-2.5 text-xs">
                    <Mic className="w-4 h-4" />
                    <span>Start Voice Test</span>
                  </button>
                )}
              </div>
            </div>

            <div className="mt-4">
              {browserVoiceStatus !== 'idle' && browserVoiceStatus !== 'ended' && browserVoiceStatus !== 'error' && (
                <div className="p-4 rounded-xl bg-[#111A2D] border border-[#22D3EE]/40 flex items-center justify-between mb-4">
                  <div className="flex items-center gap-3">
                    <span className="w-3 h-3 rounded-full bg-[#22D3EE] animate-ping" />
                    <div>
                      <p className="text-xs font-bold text-white">
                        {browserVoiceStatus === 'requesting_microphone' && 'Requesting microphone permission...'}
                        {browserVoiceStatus === 'connecting' && 'Connecting to Deepgram STT...'}
                        {browserVoiceStatus === 'waiting_for_gemini' && 'Configuring tenant settings...'}
                        {browserVoiceStatus === 'ready' && 'Ready — speak now'}
                        {browserVoiceStatus === 'listening' && 'Listening... Speak into your microphone.'}
                        {browserVoiceStatus === 'speaking' && 'Luna is speaking...'}
                        {browserVoiceStatus === 'active' && 'Ready — speak now'}
                        {browserVoiceStatus === 'reconnecting' && 'Reconnecting to voice service...'}
                        {browserVoiceStatus === 'loading_sdk' && 'Initializing Voice Session...'}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {browserSttDiagnostics?.sttFallbackActivated
                          ? `Nova-2 Fallback Active (${browserSttDiagnostics.activeSttModel || 'nova-2'} via ${browserSttDiagnostics.activeSttEndpoint || '/v1/listen'})`
                          : `Deepgram ${browserSttDiagnostics?.activeSttModel || 'flux-general-en'} (${browserSttDiagnostics?.activeSttEndpoint || 'wss://api.deepgram.com/v2/listen'})`}
                        {' '}&bull; ONCEClic Orchestrator &bull; Aura TTS
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="w-1.5 h-4 bg-[#22D3EE] rounded-full animate-pulse" />
                    <span className="w-1.5 h-6 bg-[#6657F5] rounded-full animate-pulse delay-75" />
                    <span className="w-1.5 h-3 bg-[#22D3EE] rounded-full animate-pulse delay-150" />
                  </div>
                </div>
              )}

              {browserVoiceError && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-xs mb-4 flex items-center justify-between">
                  <span>{browserVoiceError}</span>
                  <button onClick={() => setBrowserVoiceError(null)} className="text-slate-300 hover:text-white">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {browserTranscripts.length > 0 ? (
                <div className="p-4 rounded-xl bg-[#111A2D] border border-white/10 max-h-56 overflow-y-auto space-y-2.5">
                  {browserTranscripts.map((t, idx) => (
                    <div key={idx} className="text-xs flex items-start gap-2">
                      <span className={`font-bold shrink-0 ${t.role === 'user' ? 'text-[#22D3EE]' : 'text-[#A5B4FC]'}`}>
                        {t.role === 'user' ? 'You:' : 'AI Receptionist:'}
                      </span>
                      <span className="text-slate-200">{t.text}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-400 italic">
                  Click &ldquo;Start Voice Test&rdquo; to begin a live spoken conversation directly in your browser.
                </p>
              )}
            </div>
          </div>

          {/* 1-Click Website Embed & Installation */}
          <div className="oc-card-light p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#080D1B] flex items-center gap-2">
                  <Code className="w-4 h-4 text-[#6657F5]" />
                  <span>1-Click Website Embed &amp; Installation</span>
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Install the AI Voice Receptionist on your website by pasting this script before the closing <code>&lt;/body&gt;</code> tag.
                </p>
              </div>

              <button onClick={handleCopySnippet} className="oc-btn-secondary-light px-4 py-2 text-xs shrink-0">
                {copiedSnippet ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#6657F5]" />
                    <span>Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Embed Code</span>
                  </>
                )}
              </button>
            </div>

            <pre className="p-4 rounded-xl bg-[#080D1B] border border-white/10 text-xs font-mono text-[#A5B4FC] overflow-x-auto select-all">
              {config?.embedSnippet || `<!-- ONCEClic AI Receptionist (Voice & Chat) -->\n<script>\n  window.ONCECLIC_CONFIG = { orgSlug: "your-business" };\n</script>\n<script src="https://onceclic.com/widget.js" async></script>`}
            </pre>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2 text-[11px] text-[#64748B]">
              {[
                ['WordPress', 'Footer script or plugin'],
                ['Webflow', 'Custom code in Body'],
                ['Shopify', 'theme.liquid before </body>'],
                ['Squarespace', 'Code Injection (Footer)'],
                ['React / Next.js', 'Next Script or useEffect'],
              ].map(([plat, desc]) => (
                <div key={plat} className="p-2.5 rounded-xl bg-[#F8FAFC] border border-slate-200 text-center">
                  <span className="font-semibold text-[#080D1B] block">{plat}</span>
                  <span>{desc}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Unbooked Voice Lead Recovery & Owner Notification Status */}
          <div className="oc-card-light p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-base font-bold text-[#080D1B]">Voice Lead Recovery &amp; Owner Email Status</h2>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Automatically emails unbooked visitor leads when a 7-minute voice session ends.
                </p>
              </div>
              {leadAlerts?.recipientEmail ? (
                <span className="text-xs px-3 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 font-medium">
                  Recipient: {leadAlerts.recipientEmail}
                </span>
              ) : (
                <a
                  href="/app/settings"
                  className="text-xs px-3 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 font-semibold hover:bg-amber-100 transition"
                >
                  No Owner Notification Email Configured &rarr; Configure in Settings
                </a>
              )}
            </div>

            {leadAlerts && !leadAlerts.recipientEmail && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span>
                  Owner notification email is missing or invalid. Unbooked lead recovery emails are skipped until you configure one in Business Settings.
                </span>
                <a href="/app/settings" className="shrink-0 font-semibold text-[#6657F5] underline">
                  Open Settings
                </a>
              </div>
            )}

            {leadAlerts?.notifications && leadAlerts.notifications.length > 0 ? (
              <div className="divide-y divide-slate-100">
                {leadAlerts.notifications.map((lead) => (
                  <div key={lead.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <div className="space-y-0.5 min-w-0">
                      <p className="font-bold text-[#080D1B] truncate">
                        {lead.customerName || 'Website Visitor'}
                        {lead.serviceName ? ` — ${lead.serviceName}` : ''}
                      </p>
                      <p className="text-[#64748B] truncate">
                        {[lead.customerPhone, lead.customerEmail].filter(Boolean).join(' • ') || 'No contact info'}
                        {lead.preferredDate ? ` • Preferred: ${lead.preferredDate}${lead.preferredTime ? ` ${lead.preferredTime}` : ''}` : ''}
                      </p>
                      {lead.errorMessage && (
                        <p
                          className={`text-[11px] ${
                            lead.status === 'SKIPPED_NO_RECIPIENT' ? 'text-amber-700' : 'text-rose-600'
                          }`}
                        >
                          {lead.errorMessage}
                        </p>
                      )}
                    </div>
                    <div className="shrink-0">
                      <Badge
                        variant={
                          lead.status === 'SENT'
                            ? 'success'
                            : lead.status === 'FAILED'
                            ? 'danger'
                            : 'warning'
                        }
                      >
                        {lead.status === 'SENT'
                          ? 'Email Sent'
                          : lead.status === 'SIMULATED'
                          ? 'Simulated (Test/No Key)'
                          : lead.status === 'SKIPPED_NO_RECIPIENT'
                          ? 'Skipped (No Notification Email)'
                          : lead.status === 'SKIPPED_BOOKED'
                          ? 'Skipped (Booked)'
                          : 'Delivery Failed'}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#64748B] italic">
                No unbooked voice lead notifications recorded yet.
              </p>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: AI PHONE RECEPTIONIST & NUMBERS (COMING SOON) */}
      {activeTab === 'phone' && (
        <div className="space-y-6">
          <div className="p-6 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="p-2.5 rounded-xl bg-amber-100 text-amber-700 shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-bold text-[#080D1B]">AI Phone Receptionist &amp; Business Numbers</h2>
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200 uppercase">
                    Coming Soon
                  </span>
                </div>
                <p className="text-xs text-amber-900 mt-1 max-w-2xl leading-relaxed">
                  {PHONE_COMING_SOON_MSG}
                </p>
              </div>
            </div>

            <button onClick={() => setActiveTab('website')} className="oc-btn-primary px-4 py-2 text-xs shrink-0">
              Use Website Voice Agent &rarr;
            </button>
          </div>

          <div className="oc-card-light p-6 opacity-75 relative overflow-hidden select-none">
            <div className="absolute inset-0 bg-white/80 backdrop-blur-[1px] z-10 flex flex-col items-center justify-center p-6 text-center">
              <Lock className="w-8 h-8 text-amber-600 mb-2" />
              <h3 className="text-sm font-bold text-[#080D1B]">Telephone Provisioning is Coming Soon</h3>
              <p className="text-xs text-[#64748B] max-w-md mt-1">
                Purchasing and ordering phone numbers are postponed until a future release. No phone number is needed for ONCEClic website voice conversations.
              </p>
            </div>

            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#080D1B] flex items-center gap-2">
                  <Phone className="w-4 h-4 text-[#64748B]" />
                  <span>Search &amp; Buy Business Numbers</span>
                </h3>
                <span className="text-xs text-[#64748B]">$3.00 / month</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <input
                  type="text"
                  disabled
                  placeholder="Area Code (e.g. 415)"
                  className="px-3.5 py-2 bg-[#F8FAFC] border border-slate-200 rounded-xl text-xs text-[#64748B] cursor-not-allowed"
                />
                <input
                  type="text"
                  disabled
                  placeholder="City"
                  className="px-3.5 py-2 bg-[#F8FAFC] border border-slate-200 rounded-xl text-xs text-[#64748B] cursor-not-allowed"
                />
                <button
                  disabled
                  title={PHONE_COMING_SOON_MSG}
                  className="px-4 py-2 bg-slate-100 text-[#64748B] font-bold rounded-xl text-xs cursor-not-allowed"
                >
                  Search Numbers (Coming Soon)
                </button>
              </div>
            </div>
          </div>

          <div className="oc-card-light p-6 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-[#080D1B]">Registered Phone Records (Archived / Read-Only)</h3>
              <p className="text-xs text-[#64748B] mt-0.5">
                Existing SignalWire and Telnyx telephony records remain intact in your account.
              </p>
            </div>

            {config?.phoneNumbers && config.phoneNumbers.length > 0 ? (
              <div className="divide-y divide-slate-100">
                {config.phoneNumbers.map((num) => (
                  <div key={num.id} className="py-3 flex items-center justify-between text-xs">
                    <div className="flex items-center gap-3">
                      <span className="font-mono font-bold text-[#080D1B]">{num.phoneNumber}</span>
                      <span className="px-2 py-0.5 rounded text-[10px] bg-slate-100 text-[#64748B] border border-slate-200">
                        {num.status}
                      </span>
                    </div>
                    <span className="text-[#64748B] text-[11px]">Phone line suspended for V1</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#64748B] italic">No phone numbers have been provisioned.</p>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: BROWSER VOICE ANALYTICS & CALL HISTORY */}
      {activeTab === 'analytics' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="oc-card-light p-4">
              <span className="text-xs font-medium text-[#64748B]">Total Voice Sessions</span>
              <p className="text-2xl font-extrabold text-[#080D1B] mt-1">{analytics?.totalCalls ?? 0}</p>
            </div>
            <div className="oc-card-light p-4">
              <span className="text-xs font-medium text-[#64748B]">Completed Sessions</span>
              <p className="text-2xl font-extrabold text-[#6657F5] mt-1">{analytics?.answeredCalls ?? 0}</p>
            </div>
            <div className="oc-card-light p-4">
              <span className="text-xs font-medium text-[#64748B]">Appointments Booked</span>
              <p className="text-2xl font-extrabold text-[#080D1B] mt-1">{analytics?.appointmentsBooked ?? 0}</p>
            </div>
            <div className="oc-card-light p-4">
              <span className="text-xs font-medium text-[#64748B]">Avg Session Duration</span>
              <p className="text-2xl font-extrabold text-[#080D1B] mt-1">
                {formatDuration(analytics?.averageDurationSeconds)}
              </p>
            </div>
          </div>

          <div className="oc-card-light p-6 space-y-4">
            <div>
              <h3 className="text-base font-bold text-[#080D1B]">Recent Voice Sessions</h3>
              <p className="text-xs text-[#64748B] mt-0.5">
                Audio sessions conducted through the website AI voice receptionist.
              </p>
            </div>

            {calls.length === 0 ? (
              <p className="text-xs text-[#64748B] py-6 text-center italic">
                No voice sessions recorded yet. Test your agent in the &ldquo;Website AI Voice Agent&rdquo; tab.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {calls.map((call) => (
                  <div key={call.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[#080D1B]">
                          {call.callerPhone || 'Website Visitor'}
                        </span>
                        <span className="px-2 py-0.5 rounded text-[10px] bg-slate-100 text-[#64748B]">
                          {call.status}
                        </span>
                        <span className="px-1.5 py-0.5 rounded text-[10px] bg-[#6657F5]/10 text-[#6657F5] font-mono">
                          {call.direction}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#64748B] mt-0.5">
                        {new Date(call.createdAt).toLocaleString()} &bull; Duration: {formatDuration(call.durationSeconds)}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      {call.recordingUrl && (
                        <button onClick={() => playRecording(call.id)} className="oc-btn-secondary-light px-3 py-1.5 text-xs">
                          {playingRecordingId === call.id ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                          <span>{playingRecordingId === call.id ? 'Pause' : 'Listen'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: INDUSTRY & PERSONA SETTINGS */}
      {activeTab === 'settings' && (
        <div className="oc-card-light p-6 space-y-6">
          <div className="flex items-center gap-3 pb-4 border-b border-slate-100">
            <div className="p-2 bg-[#6657F5]/10 rounded-lg text-[#6657F5]">
              <Settings className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#080D1B]">Industry &amp; Receptionist Behavior</h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Configure your business vertical and conversational preferences.
              </p>
            </div>
          </div>

          <div className="space-y-4 max-w-xl">
            <div>
              <label className="block text-xs font-semibold text-[#080D1B] uppercase tracking-wider mb-1.5">
                Business Vertical / Industry
              </label>
              <select
                value={industryType}
                onChange={(e) => setIndustryType(e.target.value)}
                className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-2.5 text-[#080D1B] text-xs focus:outline-none focus:border-[#6657F5]"
              >
                <option value="clinic">Clinic / Healthcare</option>
                <option value="restaurant">Restaurant / Dining</option>
                <option value="salon">Salon / Beauty Parlour</option>
                <option value="general">General Business / Professional Services</option>
              </select>
              <p className="text-[11px] text-[#64748B] mt-1">
                Determines AI receptionist behavior and conversational prompts.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#080D1B] uppercase tracking-wider mb-1.5">
                Human Staff Transfer Phone Number (E.164)
              </label>
              <input
                type="tel"
                value={transferPhoneNumber}
                onChange={(e) => setTransferPhoneNumber(e.target.value)}
                placeholder="+12125551234"
                className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-2.5 text-[#080D1B] text-xs focus:outline-none focus:border-[#6657F5]"
              />
              <p className="text-[11px] text-[#64748B] mt-1">
                Provided to website visitors when human escalation is requested.
              </p>
            </div>

            <div className="pt-2">
              <button
                onClick={saveIndustryConfig}
                disabled={savingIndustryConfig}
                className="oc-btn-primary px-5 py-2.5 text-xs"
              >
                {savingIndustryConfig ? 'Saving...' : 'Save Settings'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Hidden audio element for call recording playback */}
      <audio
        ref={audioRef}
        src={recordingUrl || undefined}
        onEnded={() => setPlayingRecordingId(null)}
        onError={() => {
          setRecordingError('Playback error');
          setPlayingRecordingId(null);
        }}
        className="hidden"
      />
    </div>
  );
};
