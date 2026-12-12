import React, { useState, useEffect, useRef } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../api/client';
import { ConversationMessage, AvailableSlot, PreCallIntakeInput } from '@onceclic/shared';
import { BrowserVoiceSession, SessionFinalizedPayload, VoiceSessionStatus } from '../utils/vapiBrowserVoice';
import { PreCallIntakeModal } from '../components/PreCallIntakeModal';
import {
  Bot,
  Send,
  Calendar,
  Clock,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  User,
  X,
  Volume2,
  Mic,
  MicOff,
  PhoneOff,
} from 'lucide-react';

export const HostedChat: React.FC = () => {
  const { orgSlug } = useParams<{ orgSlug: string }>();

  const [orgData, setOrgData] = useState<any>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [inputMessage, setInputMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Customer contact info (can be set during conversation or booking)
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');

  // Booking Modal State
  const [showBookingModal, setShowBookingModal] = useState(false);
  const [selectedService, setSelectedService] = useState('');
  const [partySize, setPartySize] = useState<number>(2);
  const [bookingDate, setBookingDate] = useState(new Date().toISOString().split('T')[0]);
  const [availableSlots, setAvailableSlots] = useState<AvailableSlot[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<string | null>(null);
  const [bookingLoading, setBookingLoading] = useState(false);
  const [bookingSuccess, setBookingSuccess] = useState(false);

  // Browser Voice State
  const [showPreCallIntakeModal, setShowPreCallIntakeModal] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<VoiceSessionStatus>('idle');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceRemainingSeconds, setVoiceRemainingSeconds] = useState<number | null>(null);
  const [voiceExpiryWarning, setVoiceExpiryWarning] = useState<string | null>(null);
  const [sessionClosingNotice, setSessionClosingNotice] = useState<string | null>(null);
  const voiceSessionRef = useRef<BrowserVoiceSession | null>(null);
  const isVoiceStartingRef = useRef<boolean>(false);

  const handleOpenVoiceIntake = () => {
    if (!orgSlug) return;
    if (
      voiceStatus === 'connecting' ||
      voiceStatus === 'active' ||
      voiceStatus === 'listening' ||
      voiceStatus === 'speaking' ||
      voiceStatus === 'ready' ||
      voiceStatus === 'requesting_microphone'
    ) {
      return;
    }
    setVoiceError(null);
    setSessionClosingNotice(null);
    setShowPreCallIntakeModal(true);
  };

  const handleStartVoiceCall = async (validatedIntake: PreCallIntakeInput) => {
    if (!orgSlug) return;

    // PART 2: Atomic synchronous mutex check before ANY asynchronous operation
    if (isVoiceStartingRef.current) {
      console.warn('[HostedChat] Voice start already in progress — rejecting concurrent request');
      return;
    }

    // Reject start request when existing session is connecting, active, listening, or speaking
    if (
      voiceStatus === 'connecting' ||
      voiceStatus === 'active' ||
      voiceStatus === 'listening' ||
      voiceStatus === 'speaking' ||
      voiceStatus === 'ready' ||
      voiceStatus === 'requesting_microphone'
    ) {
      return;
    }

    isVoiceStartingRef.current = true;

    try {
      // Clean up previous voice session completely before creating a replacement
      if (voiceSessionRef.current) {
        voiceSessionRef.current.stop('RESTART_NEW_SESSION');
        voiceSessionRef.current = null;
      }

      setVoiceError(null);
      setVoiceExpiryWarning(null);
      setSessionClosingNotice(null);
      setVoiceRemainingSeconds(null);

      // Server-side validation & session creation BEFORE microphone permission request
      const session = await api.getPublicVoiceSession(orgSlug, validatedIntake);

      // PART 3: Deepgram Only — require valid deepgramToken and settings
      if (!session?.deepgramToken || !session?.settings) {
        throw new Error('Deepgram voice receptionist is currently unavailable for this business.');
      }

      // Sync normalized customer info into HostedChat state and close popup
      setCustomerName(validatedIntake.customerName);
      if (validatedIntake.customerEmail) setCustomerEmail(validatedIntake.customerEmail);
      if (validatedIntake.customerPhone) setCustomerPhone(validatedIntake.customerPhone);
      setShowPreCallIntakeModal(false);

      const voice = new BrowserVoiceSession({
        provider: 'modular_voice',
        sessionTicket: session.sessionTicket,
        deepgramToken: session.deepgramToken,
        sttWsUrl: session.sttWsUrl,
        fallbackSttWsUrl: session.fallbackSttWsUrl,
        voiceTurnUrl: session.voiceTurnUrl || `/api/public/org/${orgSlug}/voice/turn`,
        pipeline: session.pipeline || 'modular_stt_server_tts',
        greetingText: session.greetingText,
        greetingAudioBase64: session.greetingAudioBase64,
        greetingSampleRate: session.greetingSampleRate,
        greetingResponseId: session.greetingResponseId,
        deepgramWsUrl: session.deepgramWsUrl,
        settings: session.settings,
        toolEndpointUrl: `/api/public/org/${orgSlug}/tools/execute`,
        sessionEndUrl: `/api/public/org/${orgSlug}/session/end`,
        maxDurationSeconds: session.maxDurationSeconds || 420,
        appointmentReminderSeconds: session.appointmentReminderSeconds || 120,
        callbacks: {
          onStatusChange: (status, err) => {
            setVoiceStatus(status);
            if (err) setVoiceError(err);
            // Close booking modal if voice becomes active (voice takes over booking flow)
            if (status !== 'idle' && status !== 'ended' && status !== 'error') {
              setShowBookingModal(false);
            }
            if (status === 'ended' || status === 'error' || status === 'idle') {
              setVoiceRemainingSeconds(null);
              setVoiceExpiryWarning(null);
            }
          },
          onTimerTick: (_elapsedSeconds, remainingSeconds) => {
            setVoiceRemainingSeconds(remainingSeconds);
          },
          onExpiryWarning: (remainingSeconds) => {
            setVoiceExpiryWarning(`Session ending soon — ${remainingSeconds}s remaining`);
          },
          onSessionFinalized: (result: SessionFinalizedPayload) => {
            if (result?.closingMessage) {
              setSessionClosingNotice(result.closingMessage);
              setMessages((prev) => [
                ...prev,
                {
                  id: `voice_end_${Date.now()}`,
                  conversationId: conversationId || '',
                  organizationId: orgData?.organization?.id || '',
                  role: 'AI' as any,
                  content: result.closingMessage!,
                  status: 'DELIVERED',
                  grounded: true,
                  handoffRequired: false,
                  createdAt: new Date().toISOString(),
                },
              ]);
            }
          },
          onAppointmentReminder: () => {
            // Keep reminder as an internal signal without injecting synthetic AI chat text
          },
          onTranscript: (role, text, turnId) => {
            const cleanText = text?.trim();
            if (!cleanText) return;

            setMessages((prev) => {
              const expectedRole = role === 'user' ? 'CUSTOMER' : 'AI';

              // PART 9: Greeting deduplication — only deduplicate when text matches initial welcome greeting
              if (role === 'assistant') {
                const isGreetingMatch = prev.some((m) => {
                  if (m.role !== 'AI') return false;
                  const mText = m.content.toLowerCase().trim();
                  const inText = cleanText.toLowerCase();
                  return (
                    mText === inText ||
                    (mText.length > 15 && inText.includes(mText)) ||
                    (inText.length > 15 && mText.includes(inText))
                  );
                });
                if (isGreetingMatch && prev.some((m) => m.id === 'init_welcome')) {
                  return prev;
                }
              }

              // 2. Stable turn-based update (if this turn was already rendered)
              const effectiveTurnId = turnId || `voice_${role}_${Date.now()}`;
              const existingIndex = prev.findIndex((m) => m.id === effectiveTurnId);

              if (existingIndex >= 0) {
                const updated = [...prev];
                updated[existingIndex] = {
                  ...updated[existingIndex],
                  content: cleanText,
                };
                return updated;
              }

              // 3. Refinement of last message if same role and extending text
              const lastMsg = prev[prev.length - 1];
              if (lastMsg && lastMsg.role === expectedRole) {
                const lastContent = lastMsg.content.trim();
                if (lastContent === cleanText) {
                  return prev; // exact duplicate, drop
                }
                if (cleanText.startsWith(lastContent) || lastContent.startsWith(cleanText)) {
                  const updated = [...prev];
                  updated[updated.length - 1] = {
                    ...lastMsg,
                    content: cleanText,
                  };
                  return updated;
                }
              }

              // 4. Distinct new turn
              return [
                ...prev,
                {
                  id: effectiveTurnId,
                  conversationId: conversationId || '',
                  organizationId: orgData?.organization?.id || '',
                  role: expectedRole as any,
                  content: cleanText,
                  status: 'DELIVERED',
                  grounded: true,
                  handoffRequired: false,
                  createdAt: new Date().toISOString(),
                },
              ];
            });
          },
        },
      });

      voiceSessionRef.current = voice;
      await voice.start();
    } catch (err: any) {
      setVoiceError(err.message || 'Failed to start browser voice session.');
    } finally {
      // Release start mutex in finally block
      isVoiceStartingRef.current = false;
    }
  };

  const handleEndVoiceCall = () => {
    if (voiceSessionRef.current) {
      voiceSessionRef.current.stop('USER_HANGUP');
      voiceSessionRef.current = null;
    }
    setVoiceStatus('ended');
  };

  // Clean up voice call when leaving or unmounting
  useEffect(() => {
    return () => {
      if (voiceSessionRef.current) {
        voiceSessionRef.current.stop('COMPONENT_UNMOUNT');
        voiceSessionRef.current = null;
      }
      isVoiceStartingRef.current = false;
    };
  }, []);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, sending]);

  // Load public organization profile & initialize session
  useEffect(() => {
    const targetSlug = orgSlug;
    if (!targetSlug) return;

    async function init(slug: string) {
      try {
        const data = await api.getPublicOrg(slug);
        setOrgData(data);

        if (data?.websiteChatEnabled === false) {
          setError('Website chat is currently disabled for this business.');
          return;
        }

        // Resume or create chat session
        const sessionRes = await api.startPublicChatSession({
          orgSlug: slug,
          customerName: customerName || undefined,
          customerEmail: customerEmail || undefined,
        });

        setSessionToken(sessionRes.sessionToken);
        setConversationId(sessionRes.conversationId);

        if (sessionRes.messages && sessionRes.messages.length > 0) {
          setMessages(sessionRes.messages);
        } else {
          const welcomeText =
            data?.widgetSettings?.welcomeMessage ||
            data?.aiEmployee?.greetingMessage ||
            `Hi! Welcome to ${data?.organization?.name || 'our business'}. How can I assist you today?`;
          // Add default welcome greeting
          setMessages([
            {
              id: 'init_welcome',
              conversationId: sessionRes.conversationId,
              organizationId: sessionRes.organizationId,
              role: 'AI' as any,
              content: welcomeText,
              status: 'DELIVERED',
              grounded: true,
              handoffRequired: false,
              createdAt: new Date().toISOString(),
            },
          ]);
        }
      } catch (err: any) {
        console.error('[HostedChat] Init failed:', err);
        setError(err.message || 'Failed to connect to business chat.');
      } finally {
        setLoading(false);
      }
    }

    init(targetSlug);
  }, [orgSlug]);

  const isVoiceActive =
    voiceStatus !== 'idle' && voiceStatus !== 'ended' && voiceStatus !== 'error';

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    // PART 4: Handler-level guard — Gemini text pipeline blocked while voice session is active
    if (isVoiceActive) {
      console.warn('[HostedChat] Voice call active — text messaging is disabled');
      return;
    }
    if (!inputMessage.trim() || !sessionToken || sending) return;

    const userText = inputMessage;
    const clientMessageId = `msg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    setInputMessage('');
    setSending(true);

    // Optimistic user message
    const tempUserMsg: ConversationMessage = {
      id: `temp_${Date.now()}`,
      conversationId: conversationId || '',
      organizationId: orgData?.organization?.id || '',
      role: 'CUSTOMER' as any,
      content: userText,
      clientMessageId,
      status: 'SENT',
      grounded: true,
      handoffRequired: false,
      createdAt: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, tempUserMsg]);

    try {
      const response = await api.sendPublicChatMessage({
        sessionToken,
        content: userText,
        clientMessageId,
        customerName: customerName || undefined,
        customerEmail: customerEmail || undefined,
        customerPhone: customerPhone || undefined,
      });

      if (response.aiMessage) {
        setMessages((prev) => [...prev, response.aiMessage!]);
      }
    } catch (err: any) {
      console.error('[HostedChat] Send failed:', err);
      // Fallback message if AI unavailable
      setMessages((prev) => [
        ...prev,
        {
          id: `err_${Date.now()}`,
          conversationId: conversationId || '',
          organizationId: orgData?.organization?.id || '',
          role: 'AI' as any,
          content:
            err.message ||
            'I am currently unable to process your request. Please try again shortly.',
          status: 'DELIVERED',
          grounded: false,
          handoffRequired: true,
          createdAt: new Date().toISOString(),
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const isRestaurantOrg = () => {
    const bType = (orgData?.organization?.businessType || '').toLowerCase();
    return bType.includes('restaurant') || bType.includes('cafe') || bType.includes('dining') || bType.includes('food');
  };

  const fetchModalSlots = async (dateStr: string, svcName: string, guests: number) => {
    if (!orgSlug) return;
    setBookingLoading(true);
    setSelectedSlot(null);
    try {
      const slots = await api.getPublicAppointmentSlots(orgSlug, dateStr, {
        serviceName: svcName || undefined,
        partySize: isRestaurantOrg() ? guests : undefined,
      });
      setAvailableSlots(slots);
    } catch (err) {
      console.error('[HostedChat] Slots fetch failed:', err);
      setAvailableSlots([]);
    } finally {
      setBookingLoading(false);
    }
  };

  // Query available booking slots
  const handleOpenBooking = async () => {
    if (!orgSlug) return;
    setShowBookingModal(true);
    setBookingSuccess(false);
    const activeServices = Array.isArray(orgData?.services)
      ? orgData.services.filter((s: any) => s && s.isActive !== false)
      : [];
    const effectiveService = selectedService || activeServices[0]?.name || '';
    if (!selectedService && effectiveService) {
      setSelectedService(effectiveService);
    }
    await fetchModalSlots(bookingDate, effectiveService, partySize);
  };

  const handleDateChange = async (newDate: string) => {
    setBookingDate(newDate);
    await fetchModalSlots(newDate, selectedService, partySize);
  };

  const handleConfirmBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSlot || !customerName || !customerEmail || !orgSlug) return;
    setBookingLoading(true);

    const isRest = isRestaurantOrg();
    try {
      const appt = await api.bookPublicAppointment({
        orgSlug,
        serviceName: selectedService || (isRest ? 'Table Reservation' : 'Consultation'),
        customerName,
        customerEmail,
        customerPhone,
        startTime: selectedSlot,
        partySize: isRest ? partySize : undefined,
        notes: isRest ? `Party size: ${partySize} guests` : undefined,
        conversationId: conversationId || undefined,
      });

      setBookingSuccess(true);

      // Add confirmation message to chat
      const confirmMsg: ConversationMessage = {
        id: `book_confirm_${Date.now()}`,
        conversationId: conversationId || '',
        organizationId: orgData?.organization?.id || '',
        role: 'AI' as any,
        content: `🎉 Your appointment for "${appt.serviceName}" has been confirmed for ${new Date(
          appt.startTime
        ).toLocaleDateString()} at ${new Date(appt.startTime).toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        })}! A confirmation has been recorded for ${customerEmail}.`,
        status: 'DELIVERED',
        grounded: true,
        handoffRequired: false,
        createdAt: new Date().toISOString(),
      };

      setMessages((prev) => [...prev, confirmMsg]);
      setTimeout(() => setShowBookingModal(false), 2500);
    } catch (err: any) {
      alert(err.message || 'Failed to book appointment.');
    } finally {
      setBookingLoading(false);
    }
  };

  const isEmbed = typeof window !== 'undefined' && window.location.search.includes('embed=true');

  if (loading) {
    return (
      <div className={`w-full ${isEmbed ? 'h-full' : 'min-h-screen'} bg-slate-950 flex items-center justify-center`}>
        <div className="w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (error) {
    return (
      <div className={`w-full ${isEmbed ? 'h-full' : 'min-h-screen'} bg-slate-950 flex flex-col items-center justify-center p-4 text-center`}>
        <AlertTriangle className="w-12 h-12 text-amber-400 mb-4" />
        <h2 className="text-xl font-bold text-white mb-2">Business Chat Unavailable</h2>
        <p className="text-xs text-slate-400 max-w-sm">{error}</p>
      </div>
    );
  }

  const ws = orgData?.widgetSettings || {};
  const themePrimary = ws.primaryColor || '#10b981';
  const themeSecondary = ws.secondaryColor || '#059669';
  const themeBackground = ws.backgroundColor || '#0f172a';
  const themeText = ws.textColor || '#f8fafc';
  const themeButton = ws.buttonColor || themePrimary;
  const themeAccent = ws.accentColor || '#34d399';
  const themeLogoUrl = ws.logoUrl || '';
  const themeTitle = ws.widgetTitle || orgData?.organization?.name || 'Business Chat';
  const showPoweredBy = ws.showPoweredBy !== false;

  return (
    <div
      className={`w-full ${isEmbed ? 'h-full' : 'min-h-screen p-2 sm:p-6 lg:p-10'} flex flex-col justify-center items-center`}
      style={{ backgroundColor: isEmbed ? themeBackground : '#020617', color: themeText }}
    >
      <div
        className={`w-full ${isEmbed ? 'h-full max-w-none rounded-none border-0' : 'max-w-2xl rounded-2xl sm:rounded-3xl border h-[94dvh] sm:h-[90vh] max-h-[800px] shadow-2xl'} flex flex-col overflow-hidden min-w-0`}
        style={{
          backgroundColor: themeBackground,
          color: themeText,
          borderColor: `${themeAccent}33`,
        }}
      >
        {/* Chat Topbar */}
        <div
          className="p-3.5 sm:p-5 border-b flex items-center justify-between gap-2 min-w-0"
          style={{
            background: `linear-gradient(135deg, ${themeSecondary}30, ${themePrimary}20)`,
            borderColor: `${themeAccent}33`,
          }}
        >
          <div className="flex items-center space-x-2.5 sm:space-x-3 min-w-0">
            <div
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-2xl flex items-center justify-center text-white shadow-md overflow-hidden shrink-0"
              style={{
                background: `linear-gradient(135deg, ${themeSecondary}, ${themePrimary})`,
              }}
            >
              {themeLogoUrl ? (
                <img src={themeLogoUrl} alt={themeTitle} className="w-full h-full object-cover" />
              ) : (
                <Bot className="w-4 h-4 sm:w-5 sm:h-5 stroke-[2.5]" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="text-xs sm:text-sm font-bold flex items-center space-x-2" style={{ color: themeText }}>
                <span className="truncate">{themeTitle}</span>
                <span className="w-2 h-2 rounded-full animate-pulse shrink-0" style={{ backgroundColor: themeAccent }} />
              </h2>
              <p className="text-[10px] sm:text-[11px] opacity-75 truncate" style={{ color: themeText }}>
                {orgData?.aiEmployee?.name || 'Luna'} &bull; {orgData?.aiEmployee?.roleTitle || 'AI Receptionist'}
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2 shrink-0">
            {orgData?.voiceAssistant?.enabled && (
              voiceStatus !== 'idle' && voiceStatus !== 'ended' && voiceStatus !== 'error' ? (
                <button
                  onClick={handleEndVoiceCall}
                  className="inline-flex items-center space-x-1.5 px-2.5 py-1.5 sm:px-3 sm:py-1.5 rounded-xl bg-rose-500 hover:bg-rose-600 text-white font-bold text-[11px] sm:text-xs transition shadow-md shadow-rose-500/20 shrink-0"
                >
                  <PhoneOff className="w-3.5 h-3.5" />
                  <span>End Call</span>
                </button>
              ) : (
                <button
                  onClick={handleOpenVoiceIntake}
                  className="inline-flex items-center space-x-1.5 px-2.5 py-1.5 sm:px-3 sm:py-1.5 rounded-xl text-slate-950 font-bold text-[11px] sm:text-xs transition shadow-md shrink-0"
                  style={{ backgroundColor: themeAccent }}
                  title="Speak with AI Receptionist through your browser"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Talk to {orgData?.voiceAssistant?.agentName || orgData?.aiEmployee?.name || 'Luna'}</span>
                  <span className="sm:hidden">Talk</span>
                </button>
              )
            )}

            <button
              onClick={handleOpenBooking}
              disabled={voiceStatus !== 'idle' && voiceStatus !== 'ended' && voiceStatus !== 'error'}
              className={`inline-flex items-center space-x-1.5 px-3 py-1.5 sm:px-3.5 sm:py-1.5 rounded-xl text-white font-bold text-[11px] sm:text-xs transition shadow-md shrink-0 ${
                voiceStatus !== 'idle' && voiceStatus !== 'ended' && voiceStatus !== 'error'
                  ? 'opacity-30 cursor-not-allowed'
                  : ''
              }`}
              style={{ backgroundColor: themeButton }}
              title={
                voiceStatus !== 'idle' && voiceStatus !== 'ended' && voiceStatus !== 'error'
                  ? 'Book via voice — just ask the receptionist'
                  : undefined
              }
            >
              <Calendar className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {orgData?.organization?.businessType?.toLowerCase().includes('restaurant')
                  ? 'Reserve a Table'
                  : orgData?.organization?.businessType?.toLowerCase().includes('salon')
                  ? 'Book a Service'
                  : 'Book Appointment'}
              </span>
              <span className="sm:hidden">
                {orgData?.organization?.businessType?.toLowerCase().includes('restaurant')
                  ? 'Reserve'
                  : 'Book'}
              </span>
            </button>
          </div>
        </div>

        {/* Active Browser Voice Banner */}
        {voiceStatus !== 'idle' && voiceStatus !== 'ended' && voiceStatus !== 'error' && (
          <div className="bg-gradient-to-r from-sky-950/80 via-emerald-950/60 to-slate-950 border-b border-sky-500/30 px-4 py-2.5 flex items-center justify-between text-xs">
            <div className="flex items-center space-x-2">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping" />
              <span className="font-semibold text-white">
                {voiceStatus === 'requesting_microphone' && 'Requesting microphone permission...'}
                {voiceStatus === 'connecting' && `Connecting to ${orgData?.voiceAssistant?.agentName || 'Luna'}...`}
                {voiceStatus === 'waiting_for_gemini' && `Waiting for ${orgData?.voiceAssistant?.agentName || 'Luna'}...`}
                {voiceStatus === 'ready' && 'Ready — speak now'}
                {voiceStatus === 'speaking' && `${orgData?.voiceAssistant?.agentName || 'Luna'} is speaking...`}
                {voiceStatus === 'listening' && 'Listening (speak now)...'}
                {voiceStatus === 'active' && 'Ready — speak now'}
                {voiceStatus === 'reconnecting' && 'Reconnecting...'}
                {voiceStatus === 'loading_sdk' && 'Connecting audio...'}
              </span>
              {voiceRemainingSeconds !== null && (
                <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                  voiceRemainingSeconds <= 30
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 font-bold'
                    : 'bg-slate-800 text-slate-300'
                }`}>
                  {Math.floor(voiceRemainingSeconds / 60)}:{String(voiceRemainingSeconds % 60).padStart(2, '0')} left
                </span>
              )}
            </div>
            <button
              onClick={handleEndVoiceCall}
              className="text-xs text-rose-400 hover:text-rose-300 font-semibold underline flex items-center space-x-1"
            >
              <span>Disconnect</span>
            </button>
          </div>
        )}
        {voiceExpiryWarning && isVoiceActive && (
          <div className="bg-amber-950/70 border-b border-amber-500/40 px-4 py-1.5 flex items-center justify-between text-[11px] text-amber-200">
            <span>{voiceExpiryWarning} — please confirm your appointment time soon.</span>
          </div>
        )}
        {sessionClosingNotice && !isVoiceActive && (
          <div className="bg-slate-900/90 border-b border-emerald-500/30 px-4 py-2 flex items-center justify-between text-xs text-slate-200">
            <span>{sessionClosingNotice}</span>
            <button onClick={() => setSessionClosingNotice(null)} className="text-slate-400 hover:text-white">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {voiceError && (
          <div className="bg-rose-950/60 border-b border-rose-500/30 px-4 py-2 flex items-center justify-between text-xs text-rose-300">
            <span>{voiceError}</span>
            <button onClick={() => setVoiceError(null)} className="text-slate-400 hover:text-white">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Message Stream */}
        <div className="flex-1 p-3.5 sm:p-5 overflow-y-auto space-y-4 min-w-0">
          {messages.map((m) => {
            const isCustomer = m.role === 'CUSTOMER';

            return (
              <div
                key={m.id}
                className={`flex flex-col ${isCustomer ? 'items-end' : 'items-start'} min-w-0`}
              >
                <div className="flex items-center space-x-1.5 text-[10px] text-slate-400 mb-1 px-1">
                  <span>{isCustomer ? customerName || 'You' : orgData?.aiEmployee?.name || 'Luna'}</span>
                  <span>&bull;</span>
                  <span className="font-mono">
                    {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>

                <div
                  className="max-w-[85%] rounded-2xl px-3.5 sm:px-4 py-2.5 sm:py-3 text-xs sm:text-sm leading-relaxed break-words [overflow-wrap:anywhere] min-w-0 border"
                  style={
                    isCustomer
                      ? {
                          backgroundColor: themePrimary,
                          color: '#ffffff',
                          borderColor: `${themePrimary}88`,
                          fontWeight: 500,
                        }
                      : {
                          backgroundColor: 'rgba(255,255,255,0.07)',
                          color: themeText,
                          borderColor: `${themeAccent}33`,
                        }
                  }
                >
                  <p className="whitespace-pre-wrap">{m.content}</p>
                </div>
              </div>
            );
          })}

          {sending && (
            <div className="flex items-center space-x-2 text-xs text-slate-400 italic py-2">
              <div className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
              <span>{orgData?.aiEmployee?.name || 'Luna'} is typing...</span>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Customer Quick Info (optional inputs) */}
        {!customerEmail && (
          <div className="px-3.5 sm:px-4 py-2 bg-slate-950/60 border-t border-slate-800/80 flex flex-wrap gap-2 text-xs min-w-0">
            <input
              type="text"
              placeholder="Your Name (optional)"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              className="flex-1 min-w-[120px] bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1 text-[11px] text-white focus:outline-none focus:border-emerald-500"
            />
            <input
              type="email"
              placeholder="Your Email (for updates)"
              value={customerEmail}
              onChange={(e) => setCustomerEmail(e.target.value)}
              className="flex-1 min-w-[140px] bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1 text-[11px] text-white focus:outline-none focus:border-emerald-500"
            />
          </div>
        )}

        {/* Chat Input Bar */}
        <form onSubmit={handleSendMessage} className="p-3 sm:p-4 border-t border-slate-800 bg-slate-950/90 min-w-0">
          <div className="flex items-center space-x-2">
            <input
              type="text"
              value={inputMessage}
              onChange={(e) => setInputMessage(e.target.value)}
              disabled={isVoiceActive}
              placeholder={
                isVoiceActive
                  ? 'Voice call active — speak to Luna'
                  : 'Ask a question or request a booking...'
              }
              className={`flex-1 bg-slate-900 border border-slate-800 rounded-xl px-3.5 py-2.5 sm:px-4 sm:py-3 text-xs sm:text-sm text-white focus:outline-none focus:border-emerald-500 min-w-0 ${
                isVoiceActive ? 'opacity-50 cursor-not-allowed' : ''
              }`}
            />
            <button
              type="submit"
              disabled={sending || !inputMessage.trim() || isVoiceActive}
              className="p-2.5 sm:p-3 text-white rounded-xl transition font-bold disabled:opacity-50 shrink-0"
              style={{ backgroundColor: themeButton }}
              title={isVoiceActive ? 'Voice call active — speak to Luna' : undefined}
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
          {(showPoweredBy || isVoiceActive) && (
            <div className="mt-2 text-center text-[10px] opacity-65 truncate">
              {isVoiceActive ? (
                <span className="font-medium" style={{ color: themeAccent }}>
                  ● Voice call active — speak to {orgData?.aiEmployee?.name || 'Luna'} directly
                </span>
              ) : (
                <>Powered by <span className="font-semibold">ONCEClic.com</span> &bull; 24/7 AI Receptionist</>
              )}
            </div>
          )}
        </form>
      </div>

      {/* Pre-Call Customer Intake Popup (must complete before microphone/voice session starts) */}
      <PreCallIntakeModal
        isOpen={showPreCallIntakeModal}
        onClose={() => setShowPreCallIntakeModal(false)}
        onSubmitIntake={handleStartVoiceCall}
        businessName={orgData?.organization?.name || themeTitle}
        agentName={orgData?.voiceAssistant?.agentName || orgData?.aiEmployee?.name || 'Luna'}
        services={Array.isArray(orgData?.services) ? orgData.services : []}
        timezone={orgData?.organization?.timezone}
        widgetSettings={orgData?.widgetSettings}
        initialName={customerName}
        initialPhone={customerPhone}
        initialEmail={customerEmail}
      />

      {/* Appointment / Reservation Booking Modal */}
      {showBookingModal && (() => {
        const bType = (orgData?.organization?.businessType || 'services').toLowerCase();
        const isRestaurant = bType.includes('restaurant') || bType.includes('cafe') || bType.includes('dining') || bType.includes('food');
        const isSalon = bType.includes('salon') || bType.includes('spa') || bType.includes('beauty') || bType.includes('hair');
        const isClinic = bType.includes('clinic') || bType.includes('doctor') || bType.includes('medical') || bType.includes('dental');

        const currentServiceObj = orgData?.services?.find((s: any) => s.name === selectedService);
        const resSettings = orgData?.reservationSettings;

        const modalTitle = isRestaurant ? 'Reserve a Table' : isSalon ? 'Book a Service' : 'Book Appointment';
        const confirmBtnLabel = isRestaurant ? 'Confirm Reservation' : isSalon ? 'Confirm Booking' : 'Confirm Appointment';
        const nameLabel = isRestaurant ? 'Lead Guest Name' : isSalon ? 'Client Name' : isClinic ? 'Patient Name' : 'Your Name';

        return (
          <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl sm:rounded-3xl max-w-md w-full p-5 sm:p-6 space-y-4 sm:space-y-5 shadow-2xl relative max-h-[90vh] overflow-y-auto">
              <button
                onClick={() => setShowBookingModal(false)}
                className="absolute top-4 right-4 text-slate-400 hover:text-white p-1"
              >
                <X className="w-4 h-4" />
              </button>

              <h3 className="text-base font-bold text-white flex items-center space-x-2">
                <Calendar className="w-5 h-5 text-emerald-400" />
                <span>{modalTitle}</span>
              </h3>

              {bookingSuccess ? (
                <div className="text-center py-6 space-y-2">
                  <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto" />
                  <h4 className="text-base font-bold text-white">
                    {isRestaurant ? 'Reservation Confirmed!' : isSalon ? 'Booking Confirmed!' : 'Appointment Confirmed!'}
                  </h4>
                  <p className="text-xs text-slate-400">
                    Your details have been confirmed and recorded.
                  </p>
                </div>
              ) : (
                <form onSubmit={handleConfirmBooking} className="space-y-4">
                  {/* Service or Reservation selection */}
                  {orgData?.services?.length > 0 ? (
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">
                        {isRestaurant ? 'Select Table / Seating Option' : isSalon ? 'Select Service' : 'Select Consultation / Service'}
                      </label>
                      <select
                        value={selectedService}
                        onChange={(e) => {
                          const nextSvc = e.target.value;
                          setSelectedService(nextSvc);
                          void fetchModalSlots(bookingDate, nextSvc, partySize);
                        }}
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                      >
                        {orgData.services
                          .filter((s: any) => s && s.isActive !== false)
                          .map((srv: any) => {
                          const priceStr = srv.price !== undefined ? (srv.price === 0 ? 'Free' : `$${srv.price}`) : '';
                          const durationStr = srv.durationMinutes ? `${srv.durationMinutes} min` : '';
                          const extra = [durationStr, priceStr].filter(Boolean).join(' — ');
                          return (
                            <option key={srv.id || srv.name} value={srv.name}>
                              {srv.name} {extra ? `(${extra})` : ''}
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  ) : null}

                  {isRestaurant && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">Party Size</label>
                      <select
                        value={partySize}
                        onChange={(e) => {
                          const nextSize = parseInt(e.target.value, 10) || 2;
                          setPartySize(nextSize);
                          void fetchModalSlots(bookingDate, selectedService, nextSize);
                        }}
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                      >
                        {[1, 2, 3, 4, 5, 6, 8].map((sz) => (
                          <option key={sz} value={sz}>
                            {sz} {sz === 1 ? 'Guest' : 'Guests'}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {/* Transparent Upfront Price Display Before Slot Picking */}
                  <div className="bg-slate-950 p-3 rounded-xl border border-slate-800/80 flex items-center justify-between text-xs">
                    <span className="text-slate-400 font-medium">
                      {isRestaurant ? 'Reservation Fee / Spend:' : isSalon ? 'Service Price:' : 'Appointment Price:'}
                    </span>
                    <span className="text-emerald-400 font-bold">
                      {currentServiceObj?.price !== undefined
                        ? currentServiceObj.price === 0
                          ? 'Free'
                          : `$${currentServiceObj.price}`
                        : resSettings?.reservationFee
                        ? `$${resSettings.reservationFee}`
                        : resSettings?.minimumSpend
                        ? `Min Spend $${resSettings.minimumSpend}`
                        : resSettings?.depositAmount
                        ? `Deposit $${resSettings.depositAmount}`
                        : isRestaurant
                        ? 'Reservation: Free'
                        : 'Price: Contact Business'}
                    </span>
                  </div>

                  {/* Date Picker */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Choose Date</label>
                    <input
                      type="date"
                      min={new Date().toISOString().split('T')[0]}
                      value={bookingDate}
                      onChange={(e) => handleDateChange(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  {/* Time Slots */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                      Choose Time ({bookingDate})
                    </label>
                    {bookingLoading ? (
                      <div className="py-4 text-center text-xs text-slate-400">Loading slots...</div>
                    ) : availableSlots.filter((s) => s.available).length === 0 ? (
                      <p className="text-xs text-amber-400 bg-amber-500/10 p-2.5 rounded-lg border border-amber-500/20">
                        No available slots on this date. Please pick another day.
                      </p>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-36 overflow-y-auto p-1">
                        {availableSlots
                          .filter((s) => s.available)
                          .map((slot) => {
                            const isSelected = selectedSlot === slot.startTime;
                            const timeStr = new Date(slot.startTime).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            });

                            return (
                              <button
                                key={slot.startTime}
                                type="button"
                                onClick={() => setSelectedSlot(slot.startTime)}
                                className={`p-2 rounded-lg text-xs font-mono font-medium border transition ${
                                  isSelected
                                    ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-bold'
                                    : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                                }`}
                              >
                                {timeStr}
                              </button>
                            );
                          })}
                      </div>
                    )}
                  </div>

                  {/* Contact details */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-300 mb-1">{nameLabel}</label>
                      <input
                        type="text"
                        required
                        placeholder="Full Name"
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-300 mb-1">Email</label>
                      <input
                        type="email"
                        required
                        placeholder="email@example.com"
                        value={customerEmail}
                        onChange={(e) => setCustomerEmail(e.target.value)}
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                  </div>

                  {/* Final Summary Before Confirmation */}
                  {selectedSlot && (
                    <div className="bg-slate-950/80 p-3 rounded-xl border border-slate-800 text-xs space-y-1">
                      <div className="flex justify-between text-slate-400">
                        <span>Selected Slot:</span>
                        <span className="text-white font-mono">
                          {new Date(selectedSlot).toLocaleDateString()} at{' '}
                          {new Date(selectedSlot).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-400">
                        <span>
                          {isRestaurant ? 'Reservation Total:' : isSalon ? 'Booking Total:' : 'Appointment Price:'}
                        </span>
                        <span className="text-emerald-400 font-bold">
                          {currentServiceObj?.price !== undefined
                            ? currentServiceObj.price === 0
                              ? 'Free'
                              : `$${currentServiceObj.price}`
                            : isRestaurant
                            ? 'Free'
                            : 'Confirmed upon visit'}
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="pt-2">
                    <button
                      type="submit"
                      disabled={!selectedSlot || !customerName || !customerEmail || bookingLoading}
                      className="w-full py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs rounded-xl transition shadow-md disabled:opacity-50"
                    >
                      {bookingLoading ? 'Processing...' : confirmBtnLabel}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        );
      })()}
    </div>
  );
};

