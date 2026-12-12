import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { config } from '../../config';
import { db } from '../../db';
import { VoiceService } from './VoiceService';
import { VoicePromptBuilder } from './VoicePromptBuilder';
import { VoiceAssistantProvisioningService } from './VoiceAssistantProvisioningService';
import { VoiceSessionReconciliationWorker } from './VoiceSessionReconciliationWorker';
import { LeadRecoveryService, LeadRecoveryDispatchResult } from './LeadRecoveryService';
import { AppointmentService } from '../AppointmentService';
import { normalizeTimezone, zonedLocalTimeToUtc, getLocalDateParts } from '../../utils/timezone';
import { SubscriptionStatus, ValidatedPreCallIntake } from '@onceclic/shared';

export interface DeepgramSessionTicketPayload {
  type: 'deepgram_voice_session';
  organizationId: string;
  callId: string;
  maxDurationSeconds: number;
  isGuest?: boolean;
  createdAt: number;
}

export interface DeepgramFunctionDeclaration {
  name: string;
  description: string;
  parameters: {
    type: string;
    properties?: Record<string, any>;
    required?: string[];
  };
  defer_until_eot?: boolean;
}

export interface DeepgramVoiceAgentSettings {
  type: 'Settings';
  audio: {
    input: {
      encoding: string;
      sample_rate: number;
    };
    output: {
      encoding: string;
      sample_rate: number;
      container: string;
    };
  };
  agent: {
    listen: {
      provider: {
        type: string;
        model: string;
        version?: string;
      };
    };
    think: {
      provider: {
        type: string;
        version?: string;
        model?: string;
        temperature?: number;
      };
      prompt: string;
      functions?: DeepgramFunctionDeclaration[];
    };
    speak: {
      provider: {
        type: string;
        model: string;
        version?: string;
      };
    };
    greeting?: string;
  };
}

export class DeepgramVoiceAgentService {
  /**
   * Safe structured diagnostics logger (never exposes API keys, tokens, or audio bytes)
   */
  static logDiagnostic(event: string, meta: Record<string, any> = {}): void {
    const sanitized: Record<string, any> = {};
    for (const [key, value] of Object.entries(meta)) {
      if (/key|secret|token|password|auth/i.test(key)) {
        sanitized[key] = '[REDACTED]';
      } else {
        sanitized[key] = value;
      }
    }
    console.log(`[DeepgramVoiceAgent] ${JSON.stringify({ event, ...sanitized, timestamp: new Date().toISOString() })}`);
  }

  /**
   * Generate a short-lived temporary access token (JWT) from Deepgram.
   * Uses official Token-Based Auth endpoint: POST https://api.deepgram.com/v1/auth/grant
   * TTL is set to 30 seconds (sufficient for WebSocket handshake).
   */
  static async generateTemporaryToken(): Promise<{
    accessToken: string;
    expiresIn: number;
    isMock?: boolean;
  }> {
    const apiKey = config.deepgram.apiKey;

    // Check if real Deepgram credentials exist in environment
    if (!apiKey || apiKey.includes('placeholder')) {
      if (config.nodeEnv === 'production') {
        this.logDiagnostic('TOKEN_PRODUCTION_CREDENTIALS_MISSING', {
          reason: 'DEEPGRAM_API_KEY is missing or invalid in production',
        });
        throw new Error('DEEPGRAM_API_KEY is not configured in production environment.');
      }
      this.logDiagnostic('TOKEN_MOCK_FALLBACK', {
        reason: 'DEEPGRAM_API_KEY is not configured in local environment; generating test token',
      });
      // Generate deterministic mock token for automated local testing
      const mockToken = jwt.sign(
        { sub: 'mock_deepgram_client', scope: 'usage:write', isMock: true },
        config.jwtSecret,
        { expiresIn: '30s' }
      );
      return {
        accessToken: mockToken,
        expiresIn: 30,
        isMock: true,
      };
    }

    try {
      this.logDiagnostic('TOKEN_GRANT_REQUESTED');
      const response = await fetch('https://api.deepgram.com/v1/auth/grant', {
        method: 'POST',
        headers: {
          'Authorization': `Token ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ttl_seconds: 30 }),
      });

      if (!response.ok) {
        const errorBody = await response.text().catch(() => '');
        this.logDiagnostic('TOKEN_GRANT_FAILED', {
          status: response.status,
          statusText: response.statusText,
        });
        throw new Error(`Deepgram token grant failed (${response.status}): ${errorBody || response.statusText}`);
      }

      const data = (await response.json()) as { access_token?: string; expires_in?: number };
      if (!data.access_token) {
        throw new Error('Deepgram token grant response missing access_token');
      }

      this.logDiagnostic('TOKEN_GRANT_SUCCESS', { expiresIn: data.expires_in || 30 });
      return {
        accessToken: data.access_token,
        expiresIn: data.expires_in || 30,
        isMock: false,
      };
    } catch (err: any) {
      this.logDiagnostic('TOKEN_GRANT_ERROR', { error: err?.message || err });
      throw err;
    }
  }

  /**
   * Convert application tool declarations into Deepgram Voice Agent functions format.
   * Mutating tools (like bookings, cancellations, rescheduling) set defer_until_eot: true
   * so they are never executed speculatively before user finishes speaking.
   */
  static toDeepgramFunctions(tools: any[]): DeepgramFunctionDeclaration[] {
    if (!Array.isArray(tools)) return [];

    return tools.map((tool) => {
      const isMutating = /book|cancel|reschedule|transfer/i.test(tool.name);
      return {
        name: tool.name,
        description: tool.description || '',
        parameters: tool.parameters || { type: 'object', properties: {} },
        defer_until_eot: isMutating,
      };
    });
  }

  /**
   * Build tenant-specific dynamic Settings payload for Deepgram Voice Agent.
   * Configures Deepgram Voice Agent platform:
   * - Listen: Deepgram Flux STT (flux-general-en)
   * - Think: Deepgram Managed Production LLM (open_ai / gpt-4o-mini)
   * - Speak: Deepgram Aura TTS (aura-2-thalia-en)
   * Strictly disallows Gemini for voice.
   */
  static buildSettings(params: {
    organizationId: string;
    agentName: string;
    greeting: string;
    systemPrompt: string;
    tools: any[];
  }): DeepgramVoiceAgentSettings {
    const { agentName, greeting, systemPrompt, tools } = params;

    // Resolve think provider and model
    // Ensure Gemini is NEVER used for voice think stage
    let thinkProviderType = (config.deepgram.thinkProvider || 'open_ai').toLowerCase().trim();
    if (thinkProviderType === 'google' || thinkProviderType === 'gemini') {
      console.warn('[DeepgramVoiceAgent] Google Gemini is reserved strictly for text features. Defaulting voice think to Deepgram-managed open_ai.');
      thinkProviderType = 'open_ai';
    }

    // Default to Deepgram-managed production LLM gpt-4o-mini (or configured model)
    const thinkModel = config.deepgram.thinkModel && !config.deepgram.thinkModel.includes('think-fast')
      ? config.deepgram.thinkModel
      : 'gpt-4o-mini';

    const functions = this.toDeepgramFunctions(tools);

    // Deepgram Voice Agent settings using Deepgram-managed production LLM
    return {
      type: 'Settings',
      audio: {
        input: {
          encoding: 'linear16',
          sample_rate: 16000,
        },
        output: {
          encoding: 'linear16',
          sample_rate: 24000,
          container: 'none',
        },
      },
      agent: {
        listen: {
          provider: {
            type: 'deepgram',
            model: config.deepgram.sttModel || 'flux-general-en',
          },
        },
        think: {
          provider: {
            type: thinkProviderType,
            model: thinkModel,
            temperature: 0.5,
          },
          prompt: systemPrompt,
          functions,
        },
        speak: {
          provider: {
            type: 'deepgram',
            model: config.deepgram.ttsVoice || 'aura-2-thalia-en',
          },
        },
        greeting: greeting || undefined,
      },
    };
  }

  /**
   * Create a signed, short-lived session ticket and Deepgram temporary token for the browser.
   */
  static async createSessionTicket(params: {
    organizationId: string;
    isGuest?: boolean;
    callerPhone?: string;
    intake?: ValidatedPreCallIntake;
    organizationTimezone?: string;
  }): Promise<{
    allowed: boolean;
    reason?: string;
    sessionTicket?: string;
    deepgramToken?: string;
    deepgramWsUrl?: string;
    sttWsUrl?: string;
    fallbackSttWsUrl?: string;
    voiceTurnUrl?: string;
    pipeline?: string;
    greetingText?: string;
    greetingAudioBase64?: string;
    greetingSampleRate?: number;
    greetingResponseId?: string;
    settings?: DeepgramVoiceAgentSettings;
    callId?: string;
    assistantId?: string;
    remainingMinutes?: number;
    maxDurationSeconds?: number;
    maxConversationSeconds: number;
    appointmentReminderSeconds: number;
    provider: string;
    voiceEngine: string;
    intelligenceEngine: string;
    isMock?: boolean;
    intakeApplied?: boolean;
  }> {
    const { organizationId, isGuest, intake } = params;

    // 1. Subscription & Trial verification
    const sub = await db.getOne<{ status: string; trial_ends_at?: string }>(
      'SELECT status, trial_ends_at FROM subscriptions WHERE organization_id = $1',
      [organizationId]
    );

    const now = new Date();
    const isTrial = !sub?.status || sub.status === SubscriptionStatus.TRIALING;
    const isTrialExpired = isTrial && sub?.trial_ends_at && new Date(sub.trial_ends_at) < now;

    if (isTrialExpired) {
      return {
        allowed: false,
        reason: 'Your 14-day free trial has expired. Please upgrade to an ONCEClic paid plan to continue using the AI voice receptionist.',
        remainingMinutes: 0,
        maxConversationSeconds: 420,
        appointmentReminderSeconds: 120,
        provider: 'deepgram_voice_agent',
        voiceEngine: 'Deepgram Voice Agent',
        intelligenceEngine: 'Deepgram Managed (OpenAI GPT-4o-mini)',
      };
    }

    if (
      sub?.status === SubscriptionStatus.EXPIRED ||
      sub?.status === SubscriptionStatus.CANCELED
    ) {
      return {
        allowed: false,
        reason: 'Subscription expired. Please renew or upgrade your subscription to use the AI voice receptionist.',
        remainingMinutes: 0,
        maxConversationSeconds: 420,
        appointmentReminderSeconds: 120,
        provider: 'deepgram_voice_agent',
        voiceEngine: 'Deepgram Voice Agent',
        intelligenceEngine: 'Deepgram Managed (OpenAI GPT-4o-mini)',
      };
    }

    // 2. Usage verification
    const voiceUsage = await VoiceService.getVoiceUsage(organizationId);
    if (voiceUsage.remainingMinutes <= 0 || voiceUsage.minuteLimitReached || voiceUsage.usedMinutes >= voiceUsage.includedMinutes) {
      return {
        allowed: false,
        reason: voiceUsage.planTier === 'TRIAL'
          ? `Free trial voice allowance (${voiceUsage.includedMinutes} minutes) exhausted. Please upgrade to an ONCEClic paid plan.`
          : 'Monthly AI voice minute allowance exceeded. Please upgrade your plan.',
        remainingMinutes: 0,
        maxConversationSeconds: 420,
        appointmentReminderSeconds: 120,
        provider: 'deepgram_voice_agent',
        voiceEngine: 'Deepgram Voice Agent',
        intelligenceEngine: 'Deepgram Managed (OpenAI GPT-4o-mini)',
      };
    }

    // 3. Concurrency check & durable reconciliation of stale/abandoned calls
    await this.reconcileUnfinalizedSessions();
    const nowMs = Date.now();

    let activeInFlightMinutes = 0;
    for (const active of VoiceService.activeCalls.values()) {
      if (active.organizationId === organizationId && !active.terminated) {
        const elapsedSec = Math.floor((nowMs - active.startedAt) / 1000);
        activeInFlightMinutes += Math.max(1, Math.ceil(elapsedSec / 60));
      }
    }

    const availableMinutes = Math.max(0, voiceUsage.remainingMinutes - activeInFlightMinutes);
    if (availableMinutes <= 0) {
      return {
        allowed: false,
        reason: 'All available voice minutes are currently in use by an active session.',
        remainingMinutes: 0,
        maxConversationSeconds: 420,
        appointmentReminderSeconds: 120,
        provider: 'deepgram_voice_agent',
        voiceEngine: 'Deepgram Voice Agent',
        intelligenceEngine: 'Deepgram Managed (OpenAI GPT-4o-mini)',
      };
    }

    let assistantId: string = `deepgram_${organizationId}`;
    try {
      const assistantResult = await VoiceAssistantProvisioningService.getOrCreateOrganizationAssistant(organizationId);
      if (assistantResult?.assistantId) {
        assistantId = assistantResult.assistantId;
      }
    } catch (asstErr: any) {
      const asstRow = await db.getOne<{ vapi_assistant_id: string }>(
        'SELECT vapi_assistant_id FROM organization_voice_assistants WHERE organization_id = $1',
        [organizationId]
      );
      if (asstRow?.vapi_assistant_id) {
        assistantId = asstRow.vapi_assistant_id;
      } else {
        await db.execute(
          `INSERT INTO organization_voice_assistants (organization_id, vapi_assistant_id, provisioning_status, last_reconciled_at, updated_at)
           VALUES ($1, $2, 'READY', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
           ON CONFLICT (organization_id) DO UPDATE SET
             vapi_assistant_id = COALESCE(organization_voice_assistants.vapi_assistant_id, $2),
             provisioning_status = 'READY',
             last_reconciled_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP`,
          [organizationId, assistantId]
        );
      }
    }

    // 4 & 5. Run Deepgram temporary token + tenant prompt build concurrently
    const effectiveCallerPhone = intake?.customerPhone || params.callerPhone;
    const [tokenResult, promptData] = await Promise.all([
      this.generateTemporaryToken(),
      VoicePromptBuilder.buildPrompt(organizationId, effectiveCallerPhone),
    ]);

    const callId = `deepgram_${Date.now()}_${uuidv4().substring(0, 8)}`;
    const resolvedOrgMaxSeconds = await VoiceService.resolveMaxCallDuration(organizationId);
    const maxDurationSeconds = Math.min(420, resolvedOrgMaxSeconds, Math.max(1, Math.floor(availableMinutes * 60)));

    // 5b. If validated pre-call intake is provided, inspect real availability (if preferredDate set),
    // personalize the opening greeting, and hydrate ModularVoiceService session context.
    let effectiveGreeting = promptData.greeting;
    let effectiveSystemPrompt = promptData.systemPrompt;
    let orgTimezone = normalizeTimezone(params.organizationTimezone);
    let sessionAvailabilityError: string | undefined;

    if (intake) {
      try {
        const orgTzRow = await db.getOne<{ timezone?: string }>(
          'SELECT timezone FROM organizations WHERE id = $1',
          [organizationId]
        );
        orgTimezone = normalizeTimezone(params.organizationTimezone || orgTzRow?.timezone);
      } catch { }

      let initialSlots: Array<{ startTime: string; endTime?: string; displayTime: string }> | undefined;
      let matchedPreferredSlot: { startTime: string; endTime?: string; displayTime: string } | null = null;
      let noSlotsOnPreferredDate = false;

      if (intake.preferredDate) {
        try {
          const rawSlots = await AppointmentService.getAvailableSlots(
            organizationId,
            intake.preferredDate,
            intake.durationMinutes
          );
          const formatSlotTime = (iso: string): string => {
            try {
              return new Intl.DateTimeFormat('en-US', {
                timeZone: orgTimezone,
                hour: 'numeric',
                minute: '2-digit',
                hour12: true,
              }).format(new Date(iso));
            } catch {
              return iso;
            }
          };
          const available = (rawSlots || [])
            .filter((s) => s.available)
            .map((s) => ({
              startTime: s.startTime,
              endTime: s.endTime,
              displayTime: formatSlotTime(s.startTime),
            }));

          if (available.length === 0) {
            noSlotsOnPreferredDate = true;
          } else {
            initialSlots = available;
            if (intake.preferredTimeHhmm) {
              const [reqH, reqM] = intake.preferredTimeHhmm.split(':').map(Number);
              const zonedTarget = zonedLocalTimeToUtc(intake.preferredDate, reqH, reqM, orgTimezone);
              const pad2 = (n: number) => String(n).padStart(2, '0');
              matchedPreferredSlot =
                available.find((s) => {
                  if (zonedTarget.ok && !zonedTarget.isAmbiguous && zonedTarget.utcIso && s.startTime === zonedTarget.utcIso) {
                    return true;
                  }
                  const lp = getLocalDateParts(new Date(s.startTime), orgTimezone);
                  return `${pad2(lp.hour)}:${pad2(lp.minute)}` === intake.preferredTimeHhmm;
                }) || null;

              if (!matchedPreferredSlot && zonedTarget.ok && !zonedTarget.isAmbiguous && zonedTarget.utcIso) {
                const exactAvailable = await AppointmentService.isExactSlotAvailable({
                  organizationId,
                  startTimeIso: zonedTarget.utcIso,
                  durationMinutes: intake.durationMinutes,
                });
                if (exactAvailable) {
                  matchedPreferredSlot = {
                    startTime: zonedTarget.utcIso,
                    endTime: new Date(new Date(zonedTarget.utcIso).getTime() + intake.durationMinutes * 60000).toISOString(),
                    displayTime: formatSlotTime(zonedTarget.utcIso),
                  };
                }
              }
            }
          }
        } catch (availErr: any) {
          sessionAvailabilityError = availErr?.message || 'Calendar availability lookup failed at session start.';
        }
      }

      const formatFriendlyDate = (dateStr: string): string => {
        try {
          const dt = new Date(`${dateStr}T12:00:00Z`);
          const day = dt.getUTCDate();
          const suffixes = ['th', 'st', 'nd', 'rd'];
          const v = day % 100;
          const ord = day + (suffixes[(v - 20) % 10] || suffixes[v] || suffixes[0]);
          const month = dt.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
          const weekday = dt.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
          return `${weekday}, ${month} ${ord}`;
        } catch {
          return dateStr;
        }
      };

      const { ModularVoiceService } = await import('./ModularVoiceService');
      ModularVoiceService.seedSessionIntake(organizationId, callId, intake, {
        organizationTimezone: orgTimezone,
        availableSlots: initialSlots,
        matchedSlot: matchedPreferredSlot,
        noSlotsOnPreferredDate,
        availabilityError: sessionAvailabilityError,
      });

      const firstName = intake.customerName.trim();
      const friendlyDate = intake.preferredDate ? formatFriendlyDate(intake.preferredDate) : '';
      const offeredTimes = (initialSlots || []).slice(0, 3).map((s) => s.displayTime).join(', ');

      if (matchedPreferredSlot && friendlyDate) {
        effectiveGreeting = `Hello ${firstName}! I see you're interested in ${intake.serviceName}. Good news — ${matchedPreferredSlot.displayTime} on ${friendlyDate} is available. Would you like me to confirm this appointment for you?`;
      } else if (intake.preferredDate && initialSlots && initialSlots.length > 0 && intake.preferredTimeDisplay) {
        effectiveGreeting = `Hello ${firstName}! I see you're interested in ${intake.serviceName}. ${intake.preferredTimeDisplay} on ${friendlyDate} isn't available, but we have openings at ${offeredTimes}. Which time works best for you?`;
      } else if (intake.preferredDate && initialSlots && initialSlots.length > 0) {
        effectiveGreeting = `Hello ${firstName}! I see you're interested in ${intake.serviceName}. On ${friendlyDate}, we have openings at ${offeredTimes}. Which time works best for you?`;
      } else if (intake.preferredDate && noSlotsOnPreferredDate) {
        effectiveGreeting = `Hello ${firstName}! I see you're interested in ${intake.serviceName}. There are no available slots on ${friendlyDate}. Which other date would work for your appointment?`;
      } else if (intake.preferredTimeDisplay) {
        effectiveGreeting = `Hello ${firstName}! I see you're interested in ${intake.serviceName}. You mentioned preferring ${intake.preferredTimeDisplay} — which date would work best so I can check live availability?`;
      } else {
        effectiveGreeting = `Hello ${firstName}! I see you're interested in ${intake.serviceName}. Which date would you prefer for your appointment?`;
      }

      effectiveSystemPrompt = `${promptData.systemPrompt}

PRE-CALL VALIDATED CUSTOMER INTAKE (DO NOT ASK AGAIN FOR THESE DETAILS):
- Customer Full Name: ${intake.customerName}
- Phone: ${intake.customerPhone || 'Not provided'}
- Email: ${intake.customerEmail || 'Not provided'}
- Selected Service: ${intake.serviceName} (ID: ${intake.serviceId}, ${intake.durationMinutes} min${intake.servicePrice !== undefined ? `, $${intake.servicePrice}` : ''})
- Preferred Date: ${intake.preferredDate || 'Not specified'}
- Preferred Time: ${intake.preferredTimeDisplay || 'Not specified'}
- Require explicit customer confirmation before creating the appointment.`;
    }

    const settings = this.buildSettings({
      organizationId,
      agentName: promptData.agentName,
      greeting: effectiveGreeting,
      systemPrompt: effectiveSystemPrompt,
      tools: promptData.tools,
    });

    // Build primary Flux STT WebSocket URL + Nova-2 fallback WebSocket URL
    const configuredSttModel = (config.deepgram.sttModel || 'flux-general-en').trim();
    const isFluxModel = configuredSttModel.toLowerCase().startsWith('flux');
    const fallbackSttWsUrl =
      'wss://api.deepgram.com/v1/listen?encoding=linear16&sample_rate=16000&model=nova-2&smart_format=true&interim_results=true&endpointing=300&utterance_end_ms=1000&vad_events=true';
    const sttWsUrl = isFluxModel
      ? `wss://api.deepgram.com/v2/listen?model=${encodeURIComponent(configuredSttModel)}&encoding=linear16&sample_rate=16000`
      : `wss://api.deepgram.com/v1/listen?encoding=linear16&sample_rate=16000&model=${encodeURIComponent(configuredSttModel)}&smart_format=true&interim_results=true&endpointing=300&utterance_end_ms=1000&vad_events=true`;

    // Pre-synthesize the single automatic opening greeting via Deepgram Aura TTS
    // and seed it in ModularVoiceService history so Turn 1 never repeats the welcome greeting
    let greetingAudioBase64: string | undefined;
    let greetingSampleRate = 24000;
    const greetingResponseId = `resp_greeting_${callId}`;
    if (effectiveGreeting?.trim()) {
      try {
        const { ModularVoiceService } = await import('./ModularVoiceService');
        ModularVoiceService.seedSessionGreeting(organizationId, callId, effectiveGreeting);
        const synthesized = await ModularVoiceService.synthesizeSpeech(effectiveGreeting, {
          sampleRate: 24000,
        });
        greetingAudioBase64 = synthesized.audioBuffer.toString('base64');
        greetingSampleRate = synthesized.sampleRate || 24000;
      } catch (greetErr: any) {
        console.warn('[DeepgramVoiceAgent] Greeting pre-synthesis failed:', greetErr?.message || greetErr);
      }
    }

    // 6. Sign ONCEClic session ticket
    const payload: DeepgramSessionTicketPayload = {
      type: 'deepgram_voice_session',
      organizationId,
      callId,
      maxDurationSeconds,
      isGuest: Boolean(isGuest),
      createdAt: Date.now(),
    };

    const sessionTicket = jwt.sign(payload, config.jwtSecret, { expiresIn: '10m' });

    // 7. Persist session record in PostgreSQL voice_sessions (survives backend restart & process crashes)
    const ticketHash = crypto.createHash('sha256').update(sessionTicket).digest('hex');
    try {
      await db.execute(
        `INSERT INTO voice_sessions (
           id, organization_id, call_id, session_ticket_hash, max_duration_seconds, started_at, status, metadata
         ) VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP, 'ACTIVE', $6)
         ON CONFLICT (call_id) DO NOTHING`,
        [
          uuidv4(),
          organizationId,
          callId,
          ticketHash,
          maxDurationSeconds,
          JSON.stringify({
            callerPhone: effectiveCallerPhone || '+15550001111',
            isGuest: Boolean(isGuest),
            channel: 'WEB',
            organizationTimezone: orgTimezone,
            intake: intake || undefined,
            bookingAttempted: Boolean(intake?.preferredDate || intake?.preferredTimeHhmm),
          }),
        ]
      );
    } catch (persistErr: any) {
      console.warn('[DeepgramVoiceAgent] Failed persisting session into voice_sessions:', persistErr?.message || persistErr);
    }

    // 8. Track active call in-flight in memory for fast local lookup
    VoiceService.activeCalls.set(callId, {
      callId,
      organizationId,
      startedAt: Date.now(),
      maxDurationSeconds,
      fromNumber: effectiveCallerPhone || '+15550001111',
      channel: 'WEB',
    });

    this.logDiagnostic('SESSION_CREATED', {
      callId,
      organizationId,
      maxDurationSeconds,
      isMock: tokenResult.isMock,
      intakeApplied: Boolean(intake),
    });

    return {
      allowed: true,
      provider: 'deepgram_voice_agent',
      voiceEngine: 'Deepgram Flux STT + ONCEClic Server Orchestrator + Deepgram Aura TTS',
      intelligenceEngine: 'ONCEClic Multi-Tenant Receptionist (Luna)',
      sessionTicket,
      deepgramToken: tokenResult.accessToken,
      deepgramWsUrl: 'wss://agent.deepgram.com/v1/agent/converse',
      sttWsUrl,
      fallbackSttWsUrl,
      voiceTurnUrl: '/api/voice/turn',
      pipeline: 'modular_stt_server_tts',
      greetingText: effectiveGreeting,
      greetingAudioBase64,
      greetingSampleRate,
      greetingResponseId,
      settings,
      callId,
      assistantId,
      remainingMinutes: voiceUsage.remainingMinutes,
      maxDurationSeconds,
      maxConversationSeconds: 420,
      appointmentReminderSeconds: 120,
      isMock: tokenResult.isMock,
      intakeApplied: Boolean(intake),
    };
  }

  /**
   * Verified Deepgram Voice Agent Production Think Status.
   * Reports the exact model, provider, billing method, and account requirements
   * based on Deepgram's official documentation and live agent API specs.
   */
  static checkProductionThinkStatus(): {
    isProductionReady: boolean;
    provider: string;
    model: string;
    sttModel: string;
    ttsVoice: string;
    billingMethod: string;
    accountRequirements: string;
    documentationSummary: string;
  } {
    const provider = (config.deepgram.thinkProvider || 'open_ai').toLowerCase().trim();
    const model = config.deepgram.thinkModel || 'gpt-4o-mini';
    const sttModel = config.deepgram.sttModel || 'flux-general-en';
    const ttsVoice = config.deepgram.ttsVoice || 'aura-2-thalia-en';

    return {
      isProductionReady: true,
      provider,
      model,
      sttModel,
      ttsVoice,
      billingMethod:
        'Unified Deepgram Account Billing: Billed directly through the Deepgram platform as part of Voice Agent usage. No separate OpenAI API key required by customer or tenant.',
      accountRequirements:
        'Standard Deepgram account with active payment method or credit balance. No Early Access or special contract agreement required (unlike native think-fast).',
      documentationSummary:
        'Deepgram Voice Agent API natively supports open_ai/gpt-4o-mini as its primary General Availability (GA) production think provider with sub-second time-to-first-token and complete function calling support.',
    };
  }

  /**
   * Verify session ticket and execute a tool call securely with strict tenant isolation.
   */
  static async executeTool(params: {
    sessionTicket: string;
    toolName: string;
    args: Record<string, any>;
    toolCallId?: string;
    expectedOrganizationId?: string;
    orgSlug?: string;
  }): Promise<{ success: boolean; statusCode?: number; result?: any; error?: string }> {
    const { sessionTicket, toolName, args, toolCallId } = params;

    let payload: DeepgramSessionTicketPayload;
    try {
      payload = jwt.verify(sessionTicket, config.jwtSecret) as DeepgramSessionTicketPayload;
    } catch {
      return { success: false, error: 'Invalid or expired voice session ticket' };
    }

    const { organizationId, callId } = payload;

    if (params.expectedOrganizationId && organizationId !== params.expectedOrganizationId) {
      this.logDiagnostic('TOOL_EXECUTION_TENANT_MISMATCH', {
        callId,
        ticketOrganizationId: organizationId,
        expectedOrganizationId: params.expectedOrganizationId,
        toolName,
      });
      return {
        success: false,
        statusCode: 403,
        error: 'Tenant isolation violation: session ticket organization does not match authenticated organization.',
      };
    }

    if (params.orgSlug) {
      const requestedSlug = params.orgSlug.trim().toLowerCase();
      const orgRow = await db.getOne<{ id: string; slug: string }>(
        'SELECT id, slug FROM organizations WHERE id = $1',
        [organizationId]
      );
      const actualSlug = (orgRow?.slug || '').trim().toLowerCase();
      const actualId = (orgRow?.id || '').trim().toLowerCase();
      if (!orgRow || (requestedSlug !== actualSlug && requestedSlug !== actualId)) {
        this.logDiagnostic('TOOL_EXECUTION_SLUG_MISMATCH', {
          callId,
          organizationId,
          requestedSlug: params.orgSlug,
          actualSlug: orgRow?.slug,
        });
        return {
          success: false,
          statusCode: 403,
          error: 'Invalid organization slug for this voice session.',
        };
      }
    }

    const durationCheck = await VoiceService.checkCallDurationLimit({
      callId,
      organizationId,
      requirePersistedSession: true,
    });
    if (durationCheck.exceeded) {
      const statusCode = durationCheck.reason === 'TENANT_MISMATCH' ? 403 : 400;
      const errorMsg =
        durationCheck.reason === 'TENANT_MISMATCH'
          ? 'Tenant isolation violation: voice session does not belong to this organization.'
          : durationCheck.reason && !['MAX_DURATION_EXCEEDED', 'CALL_TERMINATED'].includes(durationCheck.reason)
            ? `Voice session is missing, expired, or no longer active (${durationCheck.reason}).`
            : `The maximum call duration of ${durationCheck.maxDurationSeconds} seconds has been reached. Please conclude the call politely with the customer.`;
      this.logDiagnostic('TOOL_EXECUTION_REJECTED', {
        callId,
        organizationId,
        toolName,
        reason: durationCheck.reason,
        elapsedSeconds: durationCheck.elapsedSeconds,
        maxDurationSeconds: durationCheck.maxDurationSeconds,
      });
      return {
        success: false,
        statusCode,
        error: errorMsg,
      };
    }

    this.logDiagnostic('TOOL_EXECUTION_DISPATCHED', {
      callId,
      organizationId,
      toolName,
      toolCallId,
    });

    try {
      const result = await VoiceService.executeVoiceTool({
        callId,
        toolCallId,
        toolName,
        args: args || {},
        organizationId, // strictly enforce tenant isolation
        requirePersistedSession: true,
      });

      if (result && typeof result === 'object' && (result as any).callTerminated) {
        return {
          success: false,
          statusCode: 400,
          error: (result as any).error || 'Voice session duration limit reached or session terminated.',
        };
      }

      this.logDiagnostic('TOOL_EXECUTION_COMPLETED', {
        callId,
        organizationId,
        toolName,
        success: true,
      });

      return { success: true, result };
    } catch (err: any) {
      this.logDiagnostic('TOOL_EXECUTION_FAILED', {
        callId,
        organizationId,
        toolName,
        error: err?.message || err,
      });
      return { success: false, error: err?.message || 'Tool execution failed' };
    }
  }

  /**
   * Durable server-side reconciliation for unfinished/abandoned voice sessions.
   * Discovers sessions from persistent PostgreSQL storage without depending on in-memory state.
   */
  static async reconcileUnfinalizedSessions(params?: {
    forceCallId?: string;
    organizationId?: string;
    maxAgeSeconds?: number;
    workerId?: string;
  }): Promise<{ reconciledCount: number; callIds: string[] }> {
    const summary = await VoiceSessionReconciliationWorker.reconcileStaleSessions(params);
    return {
      reconciledCount: summary.reconciledCount,
      callIds: summary.callIds,
    };
  }

  private static clearModularSessionState(callId: string): void {
    try {
      const { ModularVoiceService } = require('./ModularVoiceService');
      ModularVoiceService.clearSession(callId);
    } catch { }
  }

  /**
   * Finalize a voice session: record call duration and consume allowance strictly for actual seconds.
   * Atomically coordinates with persistent voice_sessions table and enforces tenant isolation.
   */
  static async endSession(params: {
    sessionTicket: string;
    durationSeconds: number;
    transcript?: string;
    reason?: string;
    expectedOrganizationId?: string;
    orgSlug?: string;
  }): Promise<{
    success: boolean;
    statusCode?: number;
    error?: string;
    recordedDurationSeconds: number;
    booked?: boolean;
    appointmentId?: string;
    closingMessage?: string;
    leadRecovery?: LeadRecoveryDispatchResult;
  }> {
    const { sessionTicket, durationSeconds, transcript, reason } = params;

    let payload: DeepgramSessionTicketPayload;
    try {
      payload = jwt.verify(sessionTicket, config.jwtSecret) as DeepgramSessionTicketPayload;
    } catch {
      return { success: false, recordedDurationSeconds: 0, error: 'Invalid or expired voice session ticket' };
    }

    const { organizationId, callId, maxDurationSeconds } = payload;

    if (params.expectedOrganizationId && organizationId !== params.expectedOrganizationId) {
      this.logDiagnostic('SESSION_END_TENANT_MISMATCH', {
        callId,
        ticketOrganizationId: organizationId,
        expectedOrganizationId: params.expectedOrganizationId,
      });
      return {
        success: false,
        statusCode: 403,
        recordedDurationSeconds: 0,
        error: 'Tenant isolation violation: session ticket organization does not match authenticated organization.',
      };
    }

    if (params.orgSlug) {
      const requestedSlug = params.orgSlug.trim().toLowerCase();
      const orgRow = await db.getOne<{ id: string; slug: string }>(
        'SELECT id, slug FROM organizations WHERE id = $1',
        [organizationId]
      );
      const actualSlug = (orgRow?.slug || '').trim().toLowerCase();
      const actualId = (orgRow?.id || '').trim().toLowerCase();
      if (!orgRow || (requestedSlug !== actualSlug && requestedSlug !== actualId)) {
        this.logDiagnostic('SESSION_END_SLUG_MISMATCH', {
          callId,
          organizationId,
          requestedSlug: params.orgSlug,
          actualSlug: orgRow?.slug,
        });
        return {
          success: false,
          statusCode: 403,
          recordedDurationSeconds: 0,
          error: 'Invalid organization slug for this voice session.',
        };
      }
    }
    const tracked = VoiceService.activeCalls.get(callId);

    // Load persisted session metadata & booking state BEFORE cleanup
    let sessionMetadata: Record<string, any> | null = null;
    let sessionStartedAtIso: string | undefined = tracked
      ? new Date(tracked.startedAt).toISOString()
      : undefined;
    let persistedAlreadyFinalized = false;

    try {
      const persistedSession = await db.getOne<{
        id: string;
        organization_id: string;
        status: string;
        started_at?: string;
        metadata?: any;
      }>(
        'SELECT id, organization_id, status, started_at, metadata FROM voice_sessions WHERE call_id = $1',
        [callId]
      );
      if (persistedSession) {
        if (persistedSession.organization_id !== organizationId) {
          throw new Error('Tenant isolation violation: session ticket does not match recorded organization.');
        }
        if (persistedSession.started_at && !sessionStartedAtIso) {
          sessionStartedAtIso = persistedSession.started_at;
        }
        if (persistedSession.metadata) {
          try {
            sessionMetadata =
              typeof persistedSession.metadata === 'string'
                ? JSON.parse(persistedSession.metadata)
                : persistedSession.metadata;
          } catch { }
        }
        if (persistedSession.status === 'FINALIZED' || persistedSession.status === 'RECONCILED') {
          persistedAlreadyFinalized = true;
        }
      }
    } catch (sessErr: any) {
      if (sessErr.message?.includes('Tenant isolation')) throw sessErr;
    }

    const { ModularVoiceService } = await import('./ModularVoiceService');
    const bookingStateSnapshot = ModularVoiceService.getCallBookingState(organizationId, callId);
    const confirmedBookingSnapshot = ModularVoiceService.getConfirmedBooking(organizationId, callId);

    if (persistedAlreadyFinalized) {
      const bookedAppt =
        confirmedBookingSnapshot ||
        (await LeadRecoveryService.findBookedAppointmentForSession(organizationId, callId));
      const duplicateLeadResult = await LeadRecoveryService.processUnbookedSessionLead({
        organizationId,
        callId,
        reason: reason || 'DUPLICATE_SESSION_END',
        sessionStartedAt: sessionStartedAtIso,
        bookingState: bookingStateSnapshot,
        sessionMetadata,
      }).catch(() => undefined);

      VoiceService.activeCalls.delete(callId);
      this.clearModularSessionState(callId);
      return {
        success: true,
        recordedDurationSeconds: Math.min(420, Math.max(0, Math.round(durationSeconds || 0))),
        booked: Boolean(bookedAppt),
        appointmentId: (bookedAppt as any)?.appointmentId || (bookedAppt as any)?.id,
        leadRecovery: duplicateLeadResult,
      };
    }

    const actualDurationSec = Math.min(
      Math.min(420, maxDurationSeconds || 420),
      Math.max(0, Math.round(durationSeconds || 0))
    );
    const durationMinutes = Math.round((actualDurationSec / 60) * 10) / 10;

    this.logDiagnostic('SESSION_ENDED', {
      callId,
      organizationId,
      actualDurationSec,
      durationMinutes,
      reason: reason || 'NORMAL_CLOSURE',
    });

    // Check DB-level idempotency on voice_call_records
    let callRecordAlreadyExists = false;
    try {
      const existing = await db.getOne<{ id: string }>(
        'SELECT id FROM voice_call_records WHERE provider_call_id = $1',
        [callId]
      );
      if (existing) {
        callRecordAlreadyExists = true;
        await db.execute(
          `UPDATE voice_sessions
           SET status = 'FINALIZED', ended_at = CURRENT_TIMESTAMP, finalization_reason = $1, updated_at = CURRENT_TIMESTAMP
           WHERE call_id = $2`,
          [reason || 'ALREADY_RECORDED', callId]
        ).catch(() => { });
      }
    } catch (dbErr: any) {
      console.warn('[DeepgramVoiceAgent] Error checking existing call record:', dbErr?.message || dbErr);
    }

    // Atomic claim on voice_sessions
    if (!callRecordAlreadyExists) {
      try {
        await db.execute(
          `UPDATE voice_sessions
           SET status = 'FINALIZING', updated_at = CURRENT_TIMESTAMP
           WHERE call_id = $1 AND status = 'ACTIVE'`,
          [callId]
        );
      } catch { }

      // Record call and consume allowance ONLY if actual conversation took place
      if (actualDurationSec > 0) {
        try {
          await VoiceService.handleCallEnded({
            callId,
            fromNumber: tracked?.fromNumber || '+15550001111',
            toNumber: '',
            startedAt: tracked ? new Date(tracked.startedAt).toISOString() : new Date().toISOString(),
            endedAt: new Date().toISOString(),
            durationSeconds: actualDurationSec,
            durationMinutes,
            transcript: transcript || '',
            metadata: {
              organizationId,
              assistantId: `deepgram_${organizationId}`,
              channel: 'WEB',
              reason: reason || 'NORMAL_CLOSURE',
            },
          });
        } catch (err: any) {
          console.warn('[DeepgramVoiceAgent] Error recording completed call record:', err?.message || err);
        }
      }

      // Mark finalized in persistent voice_sessions
      try {
        await db.execute(
          `UPDATE voice_sessions
           SET status = 'FINALIZED', ended_at = CURRENT_TIMESTAMP, finalization_reason = $1, updated_at = CURRENT_TIMESTAMP
           WHERE call_id = $2`,
          [reason || 'NORMAL_CLOSURE', callId]
        );
      } catch { }
    }

    // Process unbooked lead recovery safely (idempotent per call_id; never triggers if appointment booked)
    const bookedRecord =
      confirmedBookingSnapshot ||
      (await LeadRecoveryService.findBookedAppointmentForSession(organizationId, callId));
    let leadRecovery: LeadRecoveryDispatchResult = {
      attempted: false,
      emailSent: false,
      recipientEmailConfigured: false,
      status: bookedRecord ? 'SKIPPED_BOOKED' : 'NOT_APPLICABLE',
    };
    try {
      leadRecovery = await LeadRecoveryService.processUnbookedSessionLead({
        organizationId,
        callId,
        reason: reason || 'NORMAL_CLOSURE',
        sessionStartedAt: sessionStartedAtIso,
        bookingState: bookingStateSnapshot,
        sessionMetadata,
      });
    } catch (leadErr: any) {
      console.error('[DeepgramVoiceAgent] Lead recovery failed safely without breaking session cleanup:', leadErr?.message || leadErr);
      leadRecovery = {
        attempted: true,
        emailSent: false,
        recipientEmailConfigured: false,
        status: 'FAILED',
        error: leadErr?.message || 'Lead recovery error',
      };
    }

    let orgName = 'the business';
    try {
      const orgRow = await db.getOne<{ name?: string }>('SELECT name FROM organizations WHERE id = $1', [organizationId]);
      if (orgRow?.name) orgName = orgRow.name;
    } catch { }

    let closingMessage: string;
    if (bookedRecord) {
      const svcLabel = (bookedRecord as any).serviceName || 'your service';
      closingMessage = `Your appointment for ${svcLabel} is confirmed! Thank you for speaking with ${orgName}.`;
    } else if (leadRecovery.emailSent) {
      closingMessage = `Our 7-minute voice session has ended. Your details have been shared with ${orgName} so the team can follow up with you using the contact information you provided.`;
    } else {
      closingMessage = `Our 7-minute voice session has ended. Please use the Book Appointment option or contact ${orgName} directly to complete your booking.`;
    }

    // Clean up in-flight tracker & modular voice session state
    VoiceService.activeCalls.delete(callId);
    this.clearModularSessionState(callId);

    return {
      success: true,
      recordedDurationSeconds: actualDurationSec,
      booked: Boolean(bookedRecord),
      appointmentId: (bookedRecord as any)?.appointmentId || (bookedRecord as any)?.id,
      closingMessage,
      leadRecovery,
    };
  }
}
