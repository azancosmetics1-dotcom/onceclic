import dotenv from 'dotenv';
dotenv.config();

// Detect production environment: explicit NODE_ENV=production OR any Railway / Render deployment signal
const isProduction =
  process.env.NODE_ENV === 'production' ||
  !!process.env.RAILWAY_ENVIRONMENT ||
  !!process.env.RAILWAY_PUBLIC_DOMAIN ||
  !!process.env.RAILWAY_SERVICE_NAME ||
  !!process.env.RENDER ||
  !!process.env.RENDER_SERVICE_ID;

const rawPaddleEnv = process.env.PADDLE_ENVIRONMENT?.toLowerCase().trim();
const paddleEnvironment: 'sandbox' | 'production' = rawPaddleEnv === 'production'
  ? 'production'
  : rawPaddleEnv === 'sandbox'
    ? 'sandbox'
    : (isProduction ? 'production' : 'sandbox');

const defaultSandboxProPrice = paddleEnvironment === 'sandbox' ? 'pri_01j7onceclic_pro_19m_sandbox' : '';

const rawCreemEnv = process.env.CREEM_ENVIRONMENT?.toLowerCase().trim();
const rawCreemKey = (process.env.CREEM_API_KEY || '').trim();
const creemEnvironment: 'test' | 'prod' =
  rawCreemEnv === 'test' || rawCreemEnv === 'sandbox' || rawCreemKey.startsWith('creem_sk_test_') || rawCreemKey.startsWith('test_')
    ? 'test'
    : rawCreemEnv === 'production' || rawCreemEnv === 'prod' || rawCreemKey.startsWith('creem_sk_live_') || rawCreemKey.startsWith('creem_sk_prod_')
      ? 'prod'
      : (isProduction ? 'prod' : 'test');

const cleanCreemProductId = (raw?: string): string => {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('placeholder') || trimmed.includes('your_') || trimmed === 'prod_') {
    return '';
  }
  return trimmed;
};

export const config = {
  port: parseInt(process.env.PORT || '5000', 10),
  nodeEnv: process.env.NODE_ENV || (isProduction ? 'production' : 'development'),
  jwtSecret: process.env.AUTH_SECRET || process.env.JWT_SECRET || 'onceclic_super_secret_jwt_key_2026_dev_mode_only',
  jwtExpiresIn: '7d',
  
  database: {
    url: process.env.DATABASE_URL || '',
  },

  encryption: {
    emailKey: process.env.EMAIL_ENCRYPTION_KEY || '',
    isConfigured: !!process.env.EMAIL_ENCRYPTION_KEY && !process.env.EMAIL_ENCRYPTION_KEY.includes('placeholder'),
  },

  ai: {
    provider: (process.env.AI_PROVIDER || 'gemini').toLowerCase().trim(),
  },

  openai: {
    apiKey: process.env.OPENAI_API_KEY || '',
    chatModel: process.env.OPENAI_CHAT_MODEL || 'gpt-4o-mini',
    embeddingModel: process.env.OPENAI_EMBEDDING_MODEL || 'text-embedding-3-small',
    isAvailable: !!process.env.OPENAI_API_KEY && !process.env.OPENAI_API_KEY.includes('placeholder'),
  },

  gemini: {
    apiKey: process.env.GEMINI_API_KEY || '',
    model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    liveModel: process.env.GEMINI_LIVE_MODEL || 'models/gemini-3.8-live',
    liveVoice: process.env.GEMINI_LIVE_VOICE || 'Aoede',
    embeddingModel: process.env.GEMINI_EMBEDDING_MODEL || 'text-embedding-004',
    embeddingDimension: parseInt(process.env.GEMINI_EMBEDDING_DIMENSION || '768', 10),
    isAvailable: !!process.env.GEMINI_API_KEY && !process.env.GEMINI_API_KEY.includes('placeholder'),
  },

  deepgram: {
    apiKey: (process.env.DEEPGRAM_API_KEY || '').trim(),
    isAvailable: !!process.env.DEEPGRAM_API_KEY && !process.env.DEEPGRAM_API_KEY.includes('placeholder'),
    sttModel: process.env.DEEPGRAM_STT_MODEL || 'flux-general-en',
    ttsVoice: process.env.DEEPGRAM_TTS_VOICE || 'aura-2-thalia-en',
    thinkProvider: process.env.DEEPGRAM_THINK_PROVIDER || 'open_ai',
    thinkModel: process.env.DEEPGRAM_THINK_MODEL || 'gpt-4o-mini',
  },

  creem: {
    apiKey: process.env.CREEM_API_KEY || '',
    webhookSecret: process.env.CREEM_WEBHOOK_SECRET || '',
    environment: creemEnvironment,
    isConfigured: !!process.env.CREEM_API_KEY && !process.env.CREEM_API_KEY.includes('placeholder') && !process.env.CREEM_API_KEY.includes('your_'),
    isWebhookConfigured: !!process.env.CREEM_WEBHOOK_SECRET && !process.env.CREEM_WEBHOOK_SECRET.includes('placeholder') && !process.env.CREEM_WEBHOOK_SECRET.includes('your_'),
    phoneNumberProductId: cleanCreemProductId(process.env.CREEM_PHONE_NUMBER_PRODUCT_ID),
    phoneNumberMonthlyPriceUsd: 3,
    phoneTrialProductId: cleanCreemProductId(process.env.CREEM_PHONE_TRIAL_PRODUCT_ID),
    phoneTrialOneTimePriceUsd: 3,
    phoneTrialRentalDays: 14,
    phoneRetentionDays: 30,
    plans: {
      STARTER: {
        id: 'STARTER' as const,
        name: 'Starter',
        priceUsd: 19,
        productId: cleanCreemProductId(process.env.CREEM_STARTER_PRODUCT_ID),
        voiceMinutes: 199,
      },
      PRO: {
        id: 'PRO' as const,
        name: 'Pro',
        priceUsd: 49,
        productId: cleanCreemProductId(process.env.CREEM_PRO_PRODUCT_ID),
        voiceMinutes: 399,
      },
      BUSINESS: {
        id: 'BUSINESS' as const,
        name: 'Business',
        priceUsd: 99,
        productId: cleanCreemProductId(process.env.CREEM_BUSINESS_PRODUCT_ID),
        voiceMinutes: 699,
      },
    },
    websitePlans: {
      WEBSITE_PAID: {
        tier: 'WEBSITE_PAID' as const,
        productFamily: 'WEBSITE_ONLY' as const,
        productId: cleanCreemProductId(process.env.CREEM_WEBSITE_PAID_PRODUCT_ID),
      },
      COMBINED: {
        tier: 'COMBINED' as const,
        productFamily: 'COMBINED' as const,
        productId: cleanCreemProductId(process.env.CREEM_COMBINED_PRODUCT_ID),
      },
    },
  },

  paddle: {
    apiKey: process.env.PADDLE_API_KEY || '',
    clientToken: process.env.PADDLE_CLIENT_TOKEN || process.env.VITE_PADDLE_CLIENT_TOKEN || '',
    webhookSecret: process.env.PADDLE_WEBHOOK_SECRET || '',
    priceId: process.env.PADDLE_PRO_PRICE_ID || process.env.VITE_PADDLE_PRO_PRICE_ID || process.env.PADDLE_PRICE_ID || process.env.VITE_PADDLE_PRICE_ID || defaultSandboxProPrice,
    proMonthlyPriceId: process.env.PADDLE_PRO_PRICE_ID || process.env.VITE_PADDLE_PRO_PRICE_ID || process.env.PADDLE_PRICE_ID || process.env.VITE_PADDLE_PRICE_ID || defaultSandboxProPrice,
    environment: paddleEnvironment,
    isConfigured: !!process.env.PADDLE_WEBHOOK_SECRET && !process.env.PADDLE_WEBHOOK_SECRET.includes('placeholder'),
    plans: {
      STARTER: {
        id: 'STARTER' as const,
        name: 'Starter',
        priceUsd: 19,
        priceId: process.env.PADDLE_STARTER_PRICE_ID || process.env.VITE_PADDLE_STARTER_PRICE_ID || '',
        voiceMinutes: 199,
      },
      PRO: {
        id: 'PRO' as const,
        name: 'Pro',
        priceUsd: 49,
        priceId: process.env.PADDLE_PRO_PRICE_ID || process.env.VITE_PADDLE_PRO_PRICE_ID || process.env.PADDLE_PRICE_ID || process.env.VITE_PADDLE_PRICE_ID || defaultSandboxProPrice,
        voiceMinutes: 399,
      },
      BUSINESS: {
        id: 'BUSINESS' as const,
        name: 'Business',
        priceUsd: 99,
        priceId: process.env.PADDLE_BUSINESS_PRICE_ID || process.env.VITE_PADDLE_BUSINESS_PRICE_ID || '',
        voiceMinutes: 699,
      },
    },
  },

  composio: {
    apiKey: process.env.COMPOSIO_API_KEY || '',
    webhookSecret: process.env.COMPOSIO_WEBHOOK_SECRET || '',
    isConfigured: !!process.env.COMPOSIO_API_KEY && !process.env.COMPOSIO_API_KEY.includes('placeholder'),
    isWebhookConfigured: !!process.env.COMPOSIO_WEBHOOK_SECRET && !process.env.COMPOSIO_WEBHOOK_SECRET.includes('placeholder'),
    baseUrl: process.env.COMPOSIO_BASE_URL || 'https://backend.composio.dev/api',
  },

  google: {
    clientId: process.env.GOOGLE_CLIENT_ID || '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
    callbackUrl: process.env.GOOGLE_CALLBACK_URL || `${process.env.API_URL || (isProduction ? 'https://api.onceclic.com' : 'http://localhost:5000')}/api/auth/google/callback`,
    calendarCallbackUrl: process.env.GOOGLE_CALENDAR_CALLBACK_URL || `${process.env.API_URL || (isProduction ? 'https://api.onceclic.com' : 'http://localhost:5000')}/api/integrations/google-calendar/callback`,
    emailCallbackUrl: process.env.GOOGLE_EMAIL_CALLBACK_URL || `${process.env.API_URL || (isProduction ? 'https://api.onceclic.com' : 'http://localhost:5000')}/api/integrations/google-email/callback`,
    isProduction,
    isConfigured: !!process.env.GOOGLE_CLIENT_ID && !process.env.GOOGLE_CLIENT_ID.includes('placeholder') && !!process.env.GOOGLE_CLIENT_SECRET && !process.env.GOOGLE_CLIENT_SECRET.includes('placeholder'),
  },

  resend: {
    apiKey: process.env.RESEND_API_KEY || '',
    fromEmail: process.env.RESEND_FROM_EMAIL || 'ONCEClic <notifications@onceclic.com>',
    isConfigured: !!process.env.RESEND_API_KEY && !process.env.RESEND_API_KEY.includes('placeholder'),
  },

  app: {
    url: (process.env.FRONTEND_URL || process.env.APP_URL || (isProduction ? 'https://onceclic.com' : 'http://localhost:3000')).replace(/\/+$/, ''),
    frontendUrl: (process.env.FRONTEND_URL || process.env.APP_URL || (isProduction ? 'https://onceclic.com' : 'http://localhost:3000')).replace(/\/+$/, ''),
    apiUrl: (process.env.API_URL || (isProduction ? 'https://api.onceclic.com' : 'http://localhost:5000')).replace(/\/+$/, ''),
    corsOrigin: process.env.CORS_ORIGIN || '*',
    isProduction,
  },
  admin: {
    emails: (process.env.PLATFORM_ADMIN_EMAILS || process.env.ADMIN_EMAILS || '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  },
  frontendUrl: (process.env.FRONTEND_URL || process.env.APP_URL || (isProduction ? 'https://onceclic.com' : 'http://localhost:3000')).replace(/\/+$/, ''),
  isProduction,

  billing: {
    planName: 'ONCEClic Pro',
    monthlyPriceUsd: 19,
    trialPeriodDays: 14,
    trialPriceUsd: 0,
    trialAiBudgetUsd: parseFloat(process.env.TRIAL_AI_BUDGET_USD || '0.50'),
    proAiBudgetUsd: parseFloat(process.env.PRO_AI_BUDGET_USD || '10.00'),
  },

  voice: {
    provider: (process.env.VOICE_PROVIDER || 'mock').toLowerCase().trim(),
    telephonyProvider: (process.env.TELEPHONY_PROVIDER || 'signalwire').toLowerCase().trim(),
    signalwireProjectId: process.env.SIGNALWIRE_PROJECT_ID || '',
    signalwireApiToken: process.env.SIGNALWIRE_API_TOKEN || '',
    signalwireSpaceUrl: (process.env.SIGNALWIRE_SPACE_URL || '').replace(/^https?:\/\//, '').replace(/\/+$/, ''),
    retellApiKey: process.env.RETELL_API_KEY || '',
    retellAgentId: process.env.RETELL_AGENT_ID || '',
    retellWebhookSecret: process.env.RETELL_WEBHOOK_SECRET || '',
    vapiApiKey: process.env.VAPI_API_KEY || '',
    vapiAssistantId: process.env.VAPI_ASSISTANT_ID || '',
    vapiWebhookSecret: process.env.VAPI_WEBHOOK_SECRET || '',
    vapiSipCredentialId: process.env.VAPI_SIP_CREDENTIAL_ID || '',
    isVapiConfigured: !!process.env.VAPI_API_KEY && !process.env.VAPI_API_KEY.includes('placeholder'),
    telnyxApiKey: process.env.TELNYX_API_KEY || '',
    telnyxPublicKey: process.env.TELNYX_PUBLIC_KEY || '',
    telnyxConnectionId: process.env.TELNYX_CONNECTION_ID || '',
    isTelnyxConfigured: !!process.env.TELNYX_API_KEY && !process.env.TELNYX_API_KEY.includes('placeholder'),
    isSignalWireConfigured: !!process.env.SIGNALWIRE_PROJECT_ID && !process.env.SIGNALWIRE_PROJECT_ID.includes('placeholder') && !!process.env.SIGNALWIRE_API_TOKEN && !process.env.SIGNALWIRE_API_TOKEN.includes('placeholder'),
    isConfigured: (!!process.env.VAPI_API_KEY && !process.env.VAPI_API_KEY.includes('placeholder')) || (!!process.env.RETELL_API_KEY && !process.env.RETELL_API_KEY.includes('placeholder')),
    maxCallDurationSeconds: (() => {
      const parsed = parseInt(process.env.VOICE_MAX_CALL_DURATION_SECONDS || '420', 10);
      return isNaN(parsed) || !isFinite(parsed) || parsed <= 0 ? 420 : Math.min(parsed, 420);
    })(),
    planLimits: {
      FREE: parseInt(process.env.VOICE_FREE_LIMIT_MINUTES || '0', 10),
      TRIAL: parseInt(process.env.VOICE_TRIAL_LIMIT_MINUTES || '199', 10),
      STARTER: parseInt(process.env.VOICE_STARTER_LIMIT_MINUTES || '199', 10),
      PRO: parseInt(process.env.VOICE_PRO_LIMIT_MINUTES || '399', 10),
      BUSINESS: parseInt(process.env.VOICE_BUSINESS_LIMIT_MINUTES || '699', 10),
    },
  },

  signalwire: {
    projectId: process.env.SIGNALWIRE_PROJECT_ID || '',
    apiToken: process.env.SIGNALWIRE_API_TOKEN || '',
    spaceUrl: (process.env.SIGNALWIRE_SPACE_URL || '').replace(/^https?:\/\//, '').replace(/\/+$/, ''),
    sipDomain: process.env.SIGNALWIRE_SIP_DOMAIN || '',
    sipUsername: process.env.SIGNALWIRE_SIP_USERNAME || '',
    sipPassword: process.env.SIGNALWIRE_SIP_PASSWORD || '',
    isConfigured: !!process.env.SIGNALWIRE_PROJECT_ID && !process.env.SIGNALWIRE_PROJECT_ID.includes('placeholder') && !!process.env.SIGNALWIRE_API_TOKEN && !process.env.SIGNALWIRE_API_TOKEN.includes('placeholder'),
  },

  telnyx: {
    apiKey: process.env.TELNYX_API_KEY || '',
    publicKey: process.env.TELNYX_PUBLIC_KEY || '',
    connectionId: process.env.TELNYX_CONNECTION_ID || '',
    isConfigured: !!process.env.TELNYX_API_KEY && !process.env.TELNYX_API_KEY.includes('placeholder'),
  },

  vapi: {
    apiKey: process.env.VAPI_API_KEY || '',
    publicKey: process.env.VAPI_PUBLIC_KEY || process.env.VITE_VAPI_PUBLIC_KEY || '',
    assistantId: process.env.VAPI_ASSISTANT_ID || '',
    webhookSecret: process.env.VAPI_WEBHOOK_SECRET || '',
    sipCredentialId: process.env.VAPI_SIP_CREDENTIAL_ID || '',
    isConfigured: !!process.env.VAPI_API_KEY && !process.env.VAPI_API_KEY.includes('placeholder'),
    // Gemini 2.5 Flash-Lite LLM used by Vapi for ONCEClic voice assistant
    voiceGeminiModel: process.env.VAPI_GEMINI_MODEL || 'gemini-2.5-flash-lite',
    voiceName: 'Clara',
    maxCallDurationSeconds: (() => {
      const parsed = parseInt(process.env.VOICE_MAX_CALL_DURATION_SECONDS || '420', 10);
      return isNaN(parsed) || !isFinite(parsed) || parsed <= 0 ? 420 : Math.min(parsed, 420);
    })(),
  },
};
