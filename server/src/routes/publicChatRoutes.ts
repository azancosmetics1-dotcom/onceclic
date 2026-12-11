import { Router, Request, Response } from 'express';
import { db } from '../db';
import { ConversationService } from '../services/ConversationService';
import { AppointmentService } from '../services/AppointmentService';
import { SalonService } from '../services/SalonService';
import { VoiceService } from '../services/voice/VoiceService';
import { DeepgramVoiceAgentService } from '../services/voice/DeepgramVoiceAgentService';
import { ModularVoiceService } from '../services/voice/ModularVoiceService';
import { rateLimit } from '../middleware/rateLimitMiddleware';
import { validateAndNormalizeWidgetSettings } from '../utils/widgetSettings';
import { ConversationChannel, SubscriptionStatus } from '@onceclic/shared';
import jwt from 'jsonwebtoken';
import { config } from '../config';

const router = Router();

// Apply public rate limiting: 60 requests per minute per IP
router.use(rateLimit({ windowMs: 60 * 1000, maxRequests: 60 }));

// Get public organization profile for chat widget and public booking
router.get('/org/:slug', async (req: Request, res: Response, next) => {
  try {
    const { slug } = req.params;

    const org = await db.getOne(
      'SELECT id, name, slug, business_type, phone, email, website, address, timezone FROM organizations WHERE (slug = $1 OR id = $1) AND is_active = TRUE',
      [slug]
    );

    if (!org) {
      return res.status(404).json({ success: false, error: 'Business not found.' });
    }

    const settings = await db.getOne(
      'SELECT services, business_hours, website_chat_enabled, contact_instructions, reservation_settings, widget_settings FROM business_settings WHERE organization_id = $1',
      [org.id]
    );

    const aiEmployee = await db.getOne(
      "SELECT name, role_title, greeting_message FROM ai_employees WHERE organization_id = $1 AND status = 'ACTIVE' LIMIT 1",
      [org.id]
    );

    const widgetSettings = validateAndNormalizeWidgetSettings(settings?.widget_settings, {
      orgName: org.name,
      defaultGreeting: aiEmployee?.greeting_message || `Hi! Welcome to ${org.name}. How can I assist you today?`,
      websiteChatEnabled: settings?.website_chat_enabled ?? true,
      strict: false,
    });
    const websiteChatEnabled =
      settings?.website_chat_enabled === false ? false : widgetSettings.websiteChatEnabled !== false;

    const assistantRow = await db.getOne<{
      vapi_assistant_id: string | null;
      provisioning_status: string;
    }>(
      'SELECT vapi_assistant_id, provisioning_status FROM organization_voice_assistants WHERE organization_id = $1',
      [org.id]
    );

    // Gemini Live works without a Vapi assistant ID — enable voice if provisioning_status = 'READY'
    // OR if the org is active (Gemini Live bridge handles voice natively via WebSocket)
    let voiceAssistant: { enabled: boolean; assistantId?: string; agentName?: string } | null = null;
    if (assistantRow?.provisioning_status === 'READY') {
      voiceAssistant = {
        enabled: true,
        agentName: aiEmployee?.name || 'Luna',
        ...(assistantRow.vapi_assistant_id ? { assistantId: assistantRow.vapi_assistant_id } : {}),
      };
    } else if (org.id) {
      // Fallback: Gemini Live is always available for active orgs
      voiceAssistant = { enabled: true, agentName: aiEmployee?.name || 'Luna' };
    }

    const activeServices = await AppointmentService.listTenantActiveServices(org.id);

    res.json({
      success: true,
      data: {
        organization: {
          id: org.id,
          name: org.name,
          slug: org.slug,
          businessType: org.business_type,
          phone: org.phone,
          email: org.email,
          website: org.website,
          address: org.address,
          timezone: org.timezone,
        },
        aiEmployee: {
          name: aiEmployee?.name || 'Luna',
          roleTitle: aiEmployee?.role_title || 'AI Receptionist',
          greetingMessage:
            widgetSettings.welcomeMessage ||
            aiEmployee?.greeting_message ||
            `Hi! Welcome to ${org.name}. How can I assist you today?`,
        },
        websiteChatEnabled,
        widgetSettings,
        voiceAssistant,
        services: activeServices,
        businessHours: settings?.business_hours ? (typeof settings.business_hours === 'string' ? JSON.parse(settings.business_hours) : settings.business_hours) : [],
        reservationSettings: settings?.reservation_settings ? (typeof settings.reservation_settings === 'string' ? JSON.parse(settings.reservation_settings) : settings.reservation_settings) : null,
      },
    });
  } catch (err) {
    next(err);
  }
});

// Public widget configuration endpoint consumed by widget.js
const handlePublicWidgetConfig = async (req: Request, res: Response, next: any) => {
  try {
    const { slug } = req.params;
    const org = await db.getOne<{ id: string; name: string; slug: string }>(
      'SELECT id, name, slug FROM organizations WHERE (slug = $1 OR id = $1) AND is_active = TRUE',
      [slug]
    );
    if (!org) {
      return res.status(404).json({ success: false, error: 'Business not found.' });
    }
    const settings = await db.getOne<{ widget_settings?: any; website_chat_enabled?: boolean }>(
      'SELECT widget_settings, website_chat_enabled FROM business_settings WHERE organization_id = $1',
      [org.id]
    );
    const aiEmployee = await db.getOne<{ greeting_message?: string }>(
      "SELECT greeting_message FROM ai_employees WHERE organization_id = $1 AND status = 'ACTIVE' LIMIT 1",
      [org.id]
    );
    const widgetSettings = validateAndNormalizeWidgetSettings(settings?.widget_settings, {
      orgName: org.name,
      defaultGreeting: aiEmployee?.greeting_message || `Hi! Welcome to ${org.name}. How can I assist you today?`,
      websiteChatEnabled: settings?.website_chat_enabled ?? true,
      strict: false,
    });
    const websiteChatEnabled =
      settings?.website_chat_enabled === false ? false : widgetSettings.websiteChatEnabled !== false;

    res.json({
      success: true,
      data: {
        orgSlug: org.slug,
        orgName: org.name,
        websiteChatEnabled,
        widgetSettings,
      },
    });
  } catch (err) {
    next(err);
  }
};

router.get('/widget-config/:slug', handlePublicWidgetConfig);
router.get('/org/:slug/widget-config', handlePublicWidgetConfig);

/**
 * Start or verify browser voice receptionist session for website visitors
 */
const handlePublicVoiceSession = async (req: Request, res: Response, next: any) => {
  try {
    const { slug } = req.params;
    const org = await db.getOne<{ id: string; name: string }>(
      'SELECT id, name FROM organizations WHERE (slug = $1 OR id = $1) AND is_active = TRUE',
      [slug]
    );

    if (!org) {
      return res.status(404).json({ success: false, error: 'Business not found or inactive.' });
    }

    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    if (body.requireIntake !== true || !body.intake || typeof body.intake !== 'object' || Array.isArray(body.intake)) {
      return res.status(400).json({
        success: false,
        error: 'Pre-call customer intake with requireIntake: true and valid intake details is required before starting a voice session.',
        fieldErrors: {
          intake: 'Please complete the pre-call intake form (full name, phone or email, service, and consent) before calling Luna.',
        },
      });
    }

    const intakeCheck = await AppointmentService.validatePreCallIntake(org.id, body.intake);
    if (!intakeCheck.ok) {
      return res.status(400).json({
        success: false,
        error: intakeCheck.error,
        fieldErrors: intakeCheck.fieldErrors,
      });
    }

    const session = await VoiceService.startBrowserVoiceSession(org.id, {
      isGuest: true,
      intake: intakeCheck.intake,
      organizationTimezone: intakeCheck.organizationTimezone,
    });
    if (!session.allowed) {
      return res.status(403).json({
        success: false,
        error: session.reason || 'AI voice is currently unavailable for this business.',
      });
    }

    const sttWsUrl =
      session.sttWsUrl ||
      'wss://api.deepgram.com/v2/listen?model=flux-general-en&encoding=linear16&sample_rate=16000';
    const fallbackSttWsUrl =
      session.fallbackSttWsUrl ||
      'wss://api.deepgram.com/v1/listen?encoding=linear16&sample_rate=16000&model=nova-2&smart_format=true&interim_results=true&endpointing=300&utterance_end_ms=1000&vad_events=true';
    const voiceTurnUrl = `/api/public/org/${slug}/voice/turn`;

    res.json({
      success: true,
      data: {
        allowed: true,
        provider: 'modular_voice',
        pipeline: 'modular_stt_server_tts',
        voiceEngine: 'Deepgram Flux STT + ONCEClic Server Orchestrator + Deepgram Aura TTS',
        intelligenceEngine: 'ONCEClic Multi-Tenant Receptionist (Luna)',
        sessionTicket: session.sessionTicket,
        deepgramToken: session.deepgramToken,
        sttWsUrl,
        fallbackSttWsUrl,
        voiceTurnUrl,
        greetingText: session.greetingText,
        greetingAudioBase64: session.greetingAudioBase64,
        greetingSampleRate: session.greetingSampleRate,
        greetingResponseId: session.greetingResponseId,
        deepgramWsUrl: session.deepgramWsUrl,
        settings: session.settings,
        wsUrl: session.wsUrl,
        callId: session.callId,
        assistantId: session.assistantId,
        vapiPublicKey: session.vapiPublicKey,
        remainingMinutes: session.remainingMinutes,
        maxDurationSeconds: session.maxDurationSeconds,
        maxConversationSeconds: session.maxConversationSeconds || 300,
        appointmentReminderSeconds: session.appointmentReminderSeconds || 120,
        isMock: session.isMock,
        intakeApplied: session.intakeApplied,
      },
    });
  } catch (err) {
    next(err);
  }
};

router.post('/org/:slug/voice-session', handlePublicVoiceSession);
router.post('/chat/org/:slug/voice-session', handlePublicVoiceSession);

/**
 * Handle Finalized Voice Turn from Customer
 * Executes ONCEClic business logic, KB retrieval, tools, and returns Aura TTS audio with responseId.
 */
const handlePublicVoiceTurn = async (req: Request, res: Response, next: any) => {
  try {
    const { sessionTicket, userTranscript, conversationId, clientTurnId, recoverOnly } = req.body;
    if (!sessionTicket || (!recoverOnly && typeof userTranscript !== 'string')) {
      return res.status(400).json({ success: false, error: 'sessionTicket and userTranscript are required' });
    }

    const result = await ModularVoiceService.handleVoiceTurn({
      sessionTicket,
      userTranscript: typeof userTranscript === 'string' ? userTranscript : '',
      clientTurnId,
      conversationId,
      orgSlug: req.params.slug,
      recoverOnly: Boolean(recoverOnly),
    });

    if (!result.success) {
      const status = result.error?.toLowerCase().includes('invalid organization slug') ? 403 : 400;
      return res.status(status).json(result);
    }

    res.json(result);
  } catch (err) {
    next(err);
  }
};

router.post('/org/:slug/voice/turn', handlePublicVoiceTurn);
router.post('/chat/org/:slug/voice/turn', handlePublicVoiceTurn);

/**
 * Execute Voice Tool securely for public website visitors
 */
const handlePublicToolExecution = async (req: Request, res: Response, next: any) => {
  try {
    const { sessionTicket, toolName, args, toolCallId } = req.body;
    if (!sessionTicket || !toolName) {
      return res.status(400).json({ success: false, error: 'sessionTicket and toolName are required' });
    }

    const execResult = await DeepgramVoiceAgentService.executeTool({
      sessionTicket,
      toolName,
      args: args || {},
      toolCallId,
      orgSlug: req.params.slug,
    });

    if (!execResult.success) {
      return res.status(execResult.statusCode || 400).json({ success: false, error: execResult.error });
    }

    res.json({ success: true, result: execResult.result });
  } catch (err) {
    next(err);
  }
};

router.post('/org/:slug/tools/execute', handlePublicToolExecution);
router.post('/chat/org/:slug/tools/execute', handlePublicToolExecution);

/**
 * Finalize Voice Session Duration & Usage for public website visitors
 */
const handlePublicSessionEnd = async (req: Request, res: Response, next: any) => {
  try {
    const { sessionTicket, durationSeconds, transcript, reason } = req.body;
    if (!sessionTicket) {
      return res.status(400).json({ success: false, error: 'sessionTicket is required' });
    }

    const endResult = await DeepgramVoiceAgentService.endSession({
      sessionTicket,
      durationSeconds: Number(durationSeconds) || 0,
      transcript,
      reason,
      orgSlug: req.params.slug,
    });

    if (!endResult.success && endResult.statusCode === 403) {
      return res.status(403).json({ success: false, error: endResult.error });
    }

    res.json({
      success: true,
      recordedDurationSeconds: endResult.recordedDurationSeconds,
      booked: endResult.booked,
      appointmentId: endResult.appointmentId,
      closingMessage: endResult.closingMessage,
      leadRecovery: endResult.leadRecovery,
    });
  } catch (err) {
    next(err);
  }
};

router.post('/org/:slug/session/end', handlePublicSessionEnd);
router.post('/chat/org/:slug/session/end', handlePublicSessionEnd);

// Start or resume a public customer chat session
router.post('/session', async (req: Request, res: Response, next) => {
  try {
    const { orgSlug, customerName, customerEmail, customerPhone, conversationId } = req.body;

    const org = await db.getOne('SELECT id, name, slug FROM organizations WHERE (slug = $1 OR id = $1) AND is_active = TRUE', [orgSlug]);
    if (!org) {
      return res.status(404).json({ success: false, error: 'Organization not found.' });
    }

    const chatSetting = await db.getOne<{ website_chat_enabled?: boolean }>(
      'SELECT website_chat_enabled FROM business_settings WHERE organization_id = $1',
      [org.id]
    );
    if (chatSetting?.website_chat_enabled === false) {
      return res.status(403).json({ success: false, error: 'Website chat is currently disabled for this business.' });
    }

    const conversation = await ConversationService.getOrCreateConversation({
      organizationId: org.id,
      channel: ConversationChannel.WEB,
      customerName,
      customerEmail,
      customerPhone,
      conversationId,
    });

    // Create a public session token scoped to this conversation
    const sessionToken = jwt.sign(
      { conversationId: conversation.id, organizationId: org.id },
      config.jwtSecret,
      { expiresIn: '30d' }
    );

    const messages = await ConversationService.getMessages(org.id, conversation.id);

    res.json({
      success: true,
      data: {
        conversationId: conversation.id,
        sessionToken,
        organizationId: org.id,
        messages,
      },
    });
  } catch (err) {
    next(err);
  }
});

// Send a message from public customer chat widget
router.post('/message', async (req: Request, res: Response, next) => {
  try {
    const { sessionToken, content, clientMessageId, customerName, customerEmail, customerPhone } = req.body;

    if (!sessionToken || !content) {
      return res.status(400).json({ success: false, error: 'sessionToken and content are required.' });
    }

    let decoded: any;
    try {
      decoded = jwt.verify(sessionToken, config.jwtSecret);
    } catch {
      return res.status(401).json({ success: false, error: 'Invalid or expired chat session token.' });
    }

    const { organizationId, conversationId } = decoded;

    // Check organization subscription status and reconcile if needed for legacy accounts
    let sub = await db.getOne<{
      status: string;
      trial_ends_at: string;
      paddle_subscription_id?: string;
    }>('SELECT status, trial_ends_at, paddle_subscription_id FROM subscriptions WHERE organization_id = $1', [
      organizationId,
    ]);

    if (!sub) {
      const org = await db.getOne('SELECT id FROM organizations WHERE id = $1 AND is_active = TRUE', [organizationId]);
      if (org) {
        try {
          const { CreemBillingService } = await import('../services/CreemBillingService');
          const createdSub = await CreemBillingService.createTrialSubscription(organizationId);
          sub = {
            status: createdSub.status,
            trial_ends_at: createdSub.trialEndsAt,
            paddle_subscription_id: createdSub.paddleSubscriptionId,
          };
        } catch {}
      }
    }

    const subStatus = (sub?.status || '').toUpperCase();
    const isSubActive =
      sub &&
      (subStatus === SubscriptionStatus.ACTIVE ||
        subStatus === SubscriptionStatus.PAST_DUE ||
        (subStatus === SubscriptionStatus.TRIALING &&
          (Boolean(sub.paddle_subscription_id) || new Date(sub.trial_ends_at).getTime() > Date.now())));

    if (!isSubActive) {
      return res.status(402).json({
        success: false,
        error: 'This business chat service is currently undergoing renewal. Please try again later.',
      });
    }

    const result = await ConversationService.handleCustomerMessage({
      organizationId,
      conversationId,
      content,
      clientMessageId,
      customerName,
      customerEmail,
      customerPhone,
    });

    // Update website last active timestamp
    await db.execute(
      'UPDATE business_settings SET website_last_active_at = CURRENT_TIMESTAMP WHERE organization_id = $1',
      [organizationId]
    );

    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

// Public appointment available slots (resolves configured service duration strictly from org catalog)
router.get('/slots', async (req: Request, res: Response, next) => {
  try {
    const orgSlug = req.query.orgSlug as string;
    const date = req.query.date as string;
    const serviceId = typeof req.query.serviceId === 'string' ? req.query.serviceId.trim() : undefined;
    const serviceName = typeof req.query.serviceName === 'string' ? req.query.serviceName.trim() : undefined;
    const rawPartySize = req.query.partySize;
    let parsedPartySize: number | undefined;
    if (rawPartySize !== undefined && rawPartySize !== '') {
      const n = Number(rawPartySize);
      if (!Number.isInteger(n) || n < 1) {
        return res.status(400).json({ success: false, error: 'partySize must be a positive integer.' });
      }
      parsedPartySize = n;
    }

    if (!orgSlug || !date) {
      return res.status(400).json({ success: false, error: 'orgSlug and date are required.' });
    }

    const org = await db.getOne('SELECT id FROM organizations WHERE (slug = $1 OR id = $1) AND is_active = TRUE', [orgSlug]);
    if (!org) {
      return res.status(404).json({ success: false, error: 'Organization not found.' });
    }

    let resolvedDuration = 30;
    if (serviceId || serviceName) {
      try {
        const serviceMeta = await AppointmentService.validateServiceForBookingOrAvailability({
          organizationId: org.id,
          serviceName,
          serviceId,
        });
        resolvedDuration = serviceMeta.durationMinutes;
      } catch (svcErr: any) {
        return res.status(400).json({
          success: false,
          error: svcErr?.message || 'Requested service was not found for this organization.',
        });
      }
    } else {
      const serviceMeta = await AppointmentService.resolveServiceMetadata(org.id, undefined, undefined);
      if (serviceMeta.catalogError) {
        return res.status(400).json({ success: false, error: serviceMeta.catalogError });
      }
      if (serviceMeta.hasConfiguredServices) {
      // Do not allow client-supplied ?duration to override organization's configured services
      const settingsRow = await db.getOne<{ services: any }>(
        'SELECT services FROM business_settings WHERE organization_id = $1',
        [org.id]
      );
      let firstConfiguredDuration: number | undefined;
      try {
        const list = typeof settingsRow?.services === 'string' ? JSON.parse(settingsRow.services) : settingsRow?.services;
        const firstActive = Array.isArray(list)
          ? list.find((s: any) => s && s.isActive !== false && Number(s.durationMinutes) > 0)
          : undefined;
        if (firstActive && Number(firstActive.durationMinutes) > 0) {
          firstConfiguredDuration = Math.round(Number(firstActive.durationMinutes));
        }
      } catch {}
      if (!firstConfiguredDuration) {
        try {
          const salonFirst = await db.getOne<{ duration_minutes: number }>(
            'SELECT duration_minutes FROM salon_services WHERE organization_id = $1 AND is_active = TRUE LIMIT 1',
            [org.id]
          );
          if (salonFirst?.duration_minutes && Number(salonFirst.duration_minutes) > 0) {
            firstConfiguredDuration = Math.round(Number(salonFirst.duration_minutes));
          }
        } catch {}
      }
      resolvedDuration = firstConfiguredDuration ?? 30;
      }
    }

    const slots = await AppointmentService.getAvailableSlots(org.id, date, resolvedDuration, parsedPartySize);
    res.json({ success: true, data: slots, durationMinutes: resolvedDuration });
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (/invalid date|party size/i.test(msg)) {
      return res.status(400).json({ success: false, error: msg });
    }
    if (/unable to verify|calendar.*failed|access token could not be refreshed/i.test(msg)) {
      return res.status(503).json({ success: false, error: msg });
    }
    next(err);
  }
});

// Public appointment booking
router.post('/book', async (req: Request, res: Response, next) => {
  try {
    const {
      orgSlug,
      serviceId,
      serviceName,
      customerName,
      customerEmail,
      customerPhone,
      startTime,
      notes,
      conversationId,
      partySize,
      seatingPreference,
    } = req.body;

    if (!orgSlug || (!serviceName && !serviceId) || !customerName || (!customerEmail && !customerPhone) || !startTime) {
      return res.status(400).json({
        success: false,
        error: 'orgSlug, serviceName or serviceId, customerName, customerEmail or customerPhone, and startTime are required.',
      });
    }

    const org = await db.getOne<{ id: string; business_type?: string }>(
      'SELECT id, business_type FROM organizations WHERE (slug = $1 OR id = $1) AND is_active = TRUE',
      [orgSlug]
    );
    if (!org) {
      return res.status(404).json({ success: false, error: 'Organization not found.' });
    }

    const settingsRow = await db.getOne<{ industry_type?: string }>(
      'SELECT industry_type FROM business_settings WHERE organization_id = $1',
      [org.id]
    );
    const effectiveType = `${org.business_type || ''} ${settingsRow?.industry_type || ''}`.toLowerCase();
    const isRestaurant = effectiveType.includes('restaurant');

    let resolvedPartySize: number | undefined;
    if (partySize !== undefined && partySize !== null && partySize !== '') {
      const parsed = Number(partySize);
      if (!Number.isInteger(parsed) || parsed < 1) {
        return res.status(400).json({ success: false, error: 'Invalid party size.' });
      }
      resolvedPartySize = parsed;
    } else if (isRestaurant) {
      const notesMatch = typeof notes === 'string' ? notes.match(/party\s*size\s*:\s*(\d+)/i) : null;
      resolvedPartySize = notesMatch ? Math.max(1, parseInt(notesMatch[1], 10)) : 2;
    }

    const cleanPhone = typeof customerPhone === 'string' ? customerPhone.trim() : '';
    const cleanEmail = typeof customerEmail === 'string' ? customerEmail.trim() : '';
    const effectiveEmail =
      cleanEmail || `${cleanPhone.replace(/[^\d]/g, '') || 'guest'}@public-visitor.onceclic.com`;

    const appointment =
      isRestaurant || resolvedPartySize !== undefined
        ? await SalonService.bookSalonAppointment({
            organizationId: org.id,
            serviceId,
            serviceName: serviceName || serviceId,
            customerName: String(customerName).trim(),
            customerEmail: effectiveEmail,
            customerPhone: cleanPhone || undefined,
            startTime,
            verifyAvailabilityBeforeInsert: true,
            requireConfiguredService: true,
            partySize: resolvedPartySize,
            seatingPreference: typeof seatingPreference === 'string' ? seatingPreference.trim() : undefined,
            source: 'AI',
            notes,
            conversationId,
            dispatchPostBookingSideEffects: true,
          })
        : await AppointmentService.bookAppointment({
            organizationId: org.id,
            serviceId,
            serviceName: serviceName || serviceId,
            customerName: String(customerName).trim(),
            customerEmail: effectiveEmail,
            customerPhone: cleanPhone || undefined,
            startTime,
            verifyAvailabilityBeforeInsert: true,
            requireConfiguredService: true,
            source: 'AI',
            notes,
            conversationId,
          });

    res.status(201).json({ success: true, data: appointment });
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (/already been booked|conflicts with a calendar block|conflicts with an external calendar|staff member is already booked|not available|don't have capacity|seats reserved/i.test(msg)) {
      return res.status(409).json({ success: false, error: msg });
    }
    if (/unable to verify|calendar.*failed|access token could not be refreshed/i.test(msg)) {
      return res.status(503).json({ success: false, error: msg });
    }
    if (/outside business|outside staff|in the past|not configured|not found|invalid|after start time|maximum party size/i.test(msg)) {
      return res.status(400).json({ success: false, error: msg });
    }
    next(err);
  }
});

export default router;
