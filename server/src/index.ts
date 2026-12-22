import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import dotenv from 'dotenv';
import { config } from './config';
import { getDatabase } from './db';
import { errorHandler } from './middleware/errorHandler';
import { AppointmentService } from './services/AppointmentService';

import authRoutes from './routes/authRoutes';
import organizationRoutes from './routes/organizationRoutes';
import aiEmployeeRoutes from './routes/aiEmployeeRoutes';
import knowledgeRoutes from './routes/knowledgeRoutes';
import appointmentRoutes from './routes/appointmentRoutes';
import conversationRoutes from './routes/conversationRoutes';
import emailRoutes from './routes/emailRoutes';
import billingRoutes from './routes/billingRoutes';
import publicChatRoutes from './routes/publicChatRoutes';
import analyticsRoutes from './routes/analyticsRoutes';
import integrationRoutes from './routes/integrationRoutes';
import webhookRoutes from './routes/webhookRoutes';
import voiceRoutes from './routes/voiceRoutes';
import voiceWebhookRoutes from './routes/voiceWebhookRoutes';
import salonRoutes from './routes/salonRoutes';
import voiceRecordingRoutes from './routes/voiceRecordingRoutes';
import adminRoutes from './routes/adminRoutes';
import websiteRoutes from './routes/websiteRoutes';
import publicSiteRoutes from './routes/publicSiteRoutes';
import { GeminiLiveBridgeService } from './services/voice/GeminiLiveBridgeService';

dotenv.config();

const app = express();

// Security Headers & CORS
app.use(
  helmet({
    contentSecurityPolicy: false, // Allow chat widget embed and inline scripts
    crossOriginEmbedderPolicy: false,
  })
);

const allowedOrigins = [
  'https://onceclic.com',
  'https://www.onceclic.com',
  'https://api.onceclic.com',
  'http://localhost:3000',
  'http://localhost:5173',
  'http://localhost:5000',
];

if (config.app.corsOrigin && config.app.corsOrigin !== '*') {
  const extraOrigins = config.app.corsOrigin.split(',').map((s) => s.trim()).filter(Boolean);
  allowedOrigins.push(...extraOrigins);
}

if (process.env.FRONTEND_PREVIEW_ORIGINS) {
  const previewOrigins = process.env.FRONTEND_PREVIEW_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean);
  allowedOrigins.push(...previewOrigins);
}

export const isTrustedAppOrigin = (origin: string): boolean => {
  if (allowedOrigins.includes(origin)) return true;
  if (origin === 'https://onceclic.netlify.app') return true;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol === 'https:' && parsed.hostname.endsWith('.onceclic.com')) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
};

const corsMethods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
const corsAllowedHeaders = [
  'Content-Type',
  'Authorization',
  'x-organization-id',
  'x-webhook-token',
  'paddle-signature',
  'creem-signature',
  'x-creem-signature',
  'webhook-signature',
  'webhook-id',
  'webhook-timestamp',
];

app.use(
  cors((req, callback) => {
    const origin = req.headers.origin;
    // Allow requests with no origin (mobile apps, curl, server-to-server, health checks)
    if (!origin) {
      return callback(null, { origin: true, credentials: true, methods: corsMethods, allowedHeaders: corsAllowedHeaders });
    }
    if (isTrustedAppOrigin(origin)) {
      return callback(null, { origin: true, credentials: true, methods: corsMethods, allowedHeaders: corsAllowedHeaders });
    }
    // Public widget & anonymous public chat endpoints must work on arbitrary customer websites without credentials
    const reqPath = req.path || req.originalUrl || '';
    if (reqPath.startsWith('/api/public') || reqPath === '/widget.js' || reqPath.startsWith('/api/webhooks')) {
      return callback(null, { origin: true, credentials: false, methods: corsMethods, allowedHeaders: corsAllowedHeaders });
    }
    // Reject untrusted cross-origin browser requests to authenticated dashboard/builder APIs
    return callback(null, { origin: false, credentials: false });
  })
);

// Capture raw body for Creem & Paddle webhook HMAC signature verification
app.use(
  express.json({
    verify: (req: any, _res, buf) => {
      req.rawBody = buf.toString();
    },
  })
);
app.use(express.urlencoded({ extended: true }));

// Health check endpoints (root /health and /api/health for cloud load balancers and monitors)
app.get(['/health', '/api/health'], (req, res) => {
  res.json({
    status: 'ok',
    service: 'ONCEClic API',
    version: '1.0.1',
    commit: process.env.RAILWAY_GIT_COMMIT_SHA || process.env.GIT_COMMIT_SHA || 'adc093f',
    timestamp: new Date().toISOString(),
    env: config.nodeEnv,
    aiProvider: config.ai.provider,
    aiAvailable: config.ai.provider === 'gemini' ? config.gemini.isAvailable : config.openai.isAvailable,
    creemConfigured: config.creem.isConfigured,
    paddleConfigured: config.paddle.isConfigured,
    composioConfigured: config.composio.isConfigured,
    composioWebhookConfigured: config.composio.isWebhookConfigured,
  });
});

// Dynamic Public Website Chat Widget Script
app.get(['/widget.js', '/api/public/widget.js'], (req, res) => {
  res.setHeader('Content-Type', 'application/javascript');
  res.setHeader('Cache-Control', 'no-cache');
  res.send(`(function() {
  var script = document.currentScript || document.querySelector('script[data-org]') || document.querySelector('script[src*="widget.js"]');
  var cfg = window.ONCECLIC_CONFIG || {};
  var orgSlug = cfg.orgSlug || (script && script.getAttribute('data-org'));
  if (!orgSlug) return;

  var appUrl = "${config.app.url}";
  var apiUrl = cfg.apiUrl || cfg.apiBase || "${config.app.apiUrl}";
  var chatUrl = appUrl + "/chat/" + encodeURIComponent(orgSlug) + "?embed=true";
  var configUrl = apiUrl + "/api/public/widget-config/" + encodeURIComponent(orgSlug);

  var container = document.createElement('div');
  container.id = 'onceclic-widget-container';
  container.innerHTML = [
    '<div id="onceclic-chat-modal" style="display:none;position:fixed;bottom:90px;right:24px;width:380px;height:600px;max-width:calc(100vw - 32px);max-height:calc(100vh - 120px);box-shadow:0 20px 40px rgba(0,0,0,0.35);border-radius:16px;overflow:hidden;z-index:999999;border:1px solid rgba(255,255,255,0.12);background:#0f172a;transition:all 0.25s ease;">',
    '  <iframe src="' + chatUrl + '" style="width:100%;height:100%;border:none;" allow="microphone"></iframe>',
    '</div>',
    '<button id="onceclic-launcher-btn" aria-label="Open chat widget" style="position:fixed;bottom:24px;right:24px;min-width:60px;height:60px;padding:0;border-radius:50%;background:linear-gradient(135deg,#059669,#10b981);color:#ffffff;border:none;box-shadow:0 8px 24px rgba(16,185,129,0.35);cursor:pointer;z-index:999999;display:flex;align-items:center;justify-content:center;gap:8px;transition:transform 0.2s ease,background 0.2s ease;">',
    '  <span id="onceclic-launcher-icon" style="display:flex;align-items:center;justify-content:center;">',
    '    <svg id="onceclic-icon-chat" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>',
    '  </span>',
    '  <span id="onceclic-launcher-label" style="display:none;font-family:system-ui,-apple-system,sans-serif;font-size:13px;font-weight:700;padding-right:4px;"></span>',
    '  <svg id="onceclic-icon-close" style="display:none;" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>',
    '</button>'
  ].join('');

  document.body.appendChild(container);

  var modal = document.getElementById('onceclic-chat-modal');
  var btn = document.getElementById('onceclic-launcher-btn');
  var iconWrap = document.getElementById('onceclic-launcher-icon');
  var labelEl = document.getElementById('onceclic-launcher-label');
  var iconClose = document.getElementById('onceclic-icon-close');
  var isOpen = false;

  function applyTheme(payload) {
    if (!payload) return;
    if (payload.websiteChatEnabled === false) {
      container.style.display = 'none';
      return;
    }
    var ws = payload.widgetSettings;
    if (!ws) return;
    var isLeft = ws.position === 'bottom-left';
    modal.style.left = isLeft ? '24px' : 'auto';
    modal.style.right = isLeft ? 'auto' : '24px';
    btn.style.left = isLeft ? '24px' : 'auto';
    btn.style.right = isLeft ? 'auto' : '24px';
    if (ws.backgroundColor) modal.style.background = ws.backgroundColor;
    if (ws.accentColor) modal.style.borderColor = ws.accentColor;

    var btnBg = ws.buttonColor || ws.primaryColor || '#10b981';
    var secBg = ws.secondaryColor || btnBg;
    btn.style.background = 'linear-gradient(135deg,' + secBg + ',' + btnBg + ')';
    btn.style.color = ws.textColor || '#ffffff';
    if (ws.widgetTitle) btn.setAttribute('title', ws.widgetTitle);

    if (ws.launcherShape === 'pill') {
      btn.style.borderRadius = '9999px';
      btn.style.padding = '0 18px';
      btn.style.height = '52px';
      if (ws.buttonLabel) {
        labelEl.textContent = ws.buttonLabel;
        labelEl.style.display = isOpen ? 'none' : 'inline';
      }
    } else if (ws.launcherShape === 'rounded') {
      btn.style.borderRadius = '16px';
    }

    if (ws.logoUrl) {
      var img = document.createElement('img');
      img.src = ws.logoUrl;
      img.alt = ws.widgetTitle || 'Logo';
      img.style.width = '30px';
      img.style.height = '30px';
      img.style.borderRadius = '50%';
      img.style.objectFit = 'cover';
      iconWrap.innerHTML = '';
      iconWrap.appendChild(img);
    }
  }

  if (typeof fetch === 'function') {
    fetch(configUrl).then(function(r) { return r.ok ? r.json() : null; }).then(function(json) {
      if (json && json.success && json.data) applyTheme(json.data);
    }).catch(function() {});
  }

  btn.addEventListener('click', function() {
    isOpen = !isOpen;
    if (isOpen) {
      modal.style.display = 'block';
      iconWrap.style.display = 'none';
      labelEl.style.display = 'none';
      iconClose.style.display = 'block';
    } else {
      modal.style.display = 'none';
      iconWrap.style.display = 'flex';
      if (labelEl.textContent) labelEl.style.display = 'inline';
      iconClose.style.display = 'none';
    }
  });
})();`);
});

// Mount Routes
app.use('/api/auth', authRoutes);
app.use('/api/orgs', organizationRoutes);
app.use('/api/ai', aiEmployeeRoutes);
app.use('/api/knowledge', knowledgeRoutes);
app.use('/api/appointments', appointmentRoutes);
app.use('/api/conversations', conversationRoutes);
app.use('/api/email', emailRoutes);
app.use('/api/billing', billingRoutes);
app.use('/api/public/chat', publicChatRoutes);
app.use('/api/public', publicChatRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/integrations', integrationRoutes);
app.use('/api/webhooks/voice', voiceWebhookRoutes);
app.use('/api/voice/webhooks', voiceWebhookRoutes);
app.use('/api/voice/webhook', voiceWebhookRoutes);
app.use('/api/webhooks', webhookRoutes);
app.use('/api/voice', voiceRoutes);
app.use('/api/salon', salonRoutes);
app.use('/api/voice/recordings', voiceRecordingRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/websites', websiteRoutes);
app.use('/api/public/sites', publicSiteRoutes);

// Fallback JSON 404 handler for API routes
app.use('/api', (req, res) => {
  res.status(404).json({
    success: false,
    error: `API endpoint not found: ${req.method} ${req.originalUrl}`,
    code: 'NOT_FOUND',
  });
});

// Fallback JSON 404 handler for all other unhandled requests
app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: `Not found: ${req.method} ${req.originalUrl}`,
    code: 'NOT_FOUND',
  });
});

// Error Handler
app.use(errorHandler);

export function validateProductionConfig() {
  if (config.nodeEnv === 'production') {
    const missing: string[] = [];
    if (!config.database.url || config.database.url.includes('placeholder')) {
      missing.push('DATABASE_URL');
    }
    if (!config.jwtSecret || config.jwtSecret.includes('dev_mode_only') || config.jwtSecret.includes('placeholder')) {
      missing.push('AUTH_SECRET');
    }
    if (missing.length > 0) {
      throw new Error(
        `[Config] Production startup validation failed. Missing required production environment variables: ${missing.join(', ')}`
      );
    }
  }
}

export interface GracefulShutdownOptions {
  server?: {
    close: (cb?: (err?: Error) => void) => any;
    closeIdleConnections?: () => void;
    closeAllConnections?: () => void;
  } | null;
  timeoutMs?: number;
  flushDispatches?: () => Promise<void>;
  stopWorkers?: () => void;
  closeDatabase?: () => Promise<void>;
  onExit?: (code: number) => void;
  targetProcess?: Pick<NodeJS.Process, 'on' | 'removeListener' | 'exit'>;
}

const DEFAULT_SHUTDOWN_TIMEOUT_MS = 10000;

function stopBackgroundWorkers(): void {
  const stopSafe = (label: string, fn: () => void) => {
    try {
      fn();
    } catch (err: any) {
      console.warn(`[Shutdown] Failed to stop ${label}:`, err?.message || err);
    }
  };
  stopSafe('EmailSyncService', () => {
    const { EmailSyncService } = require('./services/EmailSyncService');
    EmailSyncService?.stopPolling?.();
  });
  stopSafe('SocialSyncService', () => {
    const { SocialSyncService } = require('./services/SocialSyncService');
    SocialSyncService?.stopPolling?.();
  });
  stopSafe('TrialNotificationService', () => {
    const { TrialNotificationService } = require('./services/TrialNotificationService');
    TrialNotificationService?.stopScheduledChecks?.();
  });
  stopSafe('VoiceRecordingSyncWorker', () => {
    const { VoiceRecordingSyncWorker } = require('./services/voice/VoiceRecordingSyncWorker');
    (VoiceRecordingSyncWorker as any)?.stopPolling?.();
  });
  stopSafe('PhoneDeprovisioningWorker', () => {
    const { PhoneDeprovisioningWorker } = require('./services/voice/PhoneDeprovisioningWorker');
    PhoneDeprovisioningWorker?.stopPolling?.();
  });
  stopSafe('VoiceSessionReconciliationWorker', () => {
    const { VoiceSessionReconciliationWorker } = require('./services/voice/VoiceSessionReconciliationWorker');
    VoiceSessionReconciliationWorker?.stop?.();
  });
}

/**
 * Registers idempotent SIGTERM/SIGINT graceful shutdown handling.
 * Flushes tracked in-memory post-booking side effects with a bounded timeout before closing DB/process.
 * Note: An abrupt SIGKILL or process crash can still lose in-memory tasks; a durable PostgreSQL outbox remains a future improvement.
 */
export function registerGracefulShutdown(options: GracefulShutdownOptions = {}) {
  const timeoutMs =
    typeof options.timeoutMs === 'number' && options.timeoutMs > 0
      ? options.timeoutMs
      : DEFAULT_SHUTDOWN_TIMEOUT_MS;
  const flushDispatches = options.flushDispatches || (() => AppointmentService.flushPostBookingDispatches());
  const stopWorkers = options.stopWorkers || stopBackgroundWorkers;
  const closeDatabase = options.closeDatabase || (() => getDatabase().close());
  const targetProcess = options.targetProcess || process;
  const onExit = options.onExit || ((code: number) => targetProcess.exit(code));

  let activeShutdown: Promise<void> | null = null;

  const shutdown = (signal: string): Promise<void> => {
    if (activeShutdown) {
      return activeShutdown;
    }

    activeShutdown = (async () => {
      console.log(`[Shutdown] Received ${signal}. Starting graceful shutdown (timeout: ${timeoutMs}ms)...`);
      let timedOut = false;
      let timer: NodeJS.Timeout | null = null;

      const serverClosePromise = new Promise<void>((resolve) => {
        if (!options.server || typeof options.server.close !== 'function') {
          resolve();
          return;
        }
        try {
          options.server.close((err?: Error) => {
            if (err) {
              console.warn('[Shutdown] HTTP server close error:', err?.message || err);
            }
            resolve();
          });
          options.server.closeIdleConnections?.();
        } catch (err: any) {
          console.warn('[Shutdown] Failed initiating HTTP server close:', err?.message || err);
          resolve();
        }
      });

      const drainSequence = (async () => {
        stopWorkers();
        try {
          await flushDispatches();
        } catch (err: any) {
          console.error('[Shutdown] Error flushing post-booking dispatches:', err?.message || err);
        }
        options.server?.closeAllConnections?.();
        await serverClosePromise;
        try {
          await closeDatabase();
        } catch (err: any) {
          console.warn('[Shutdown] Database pool close error:', err?.message || err);
        }
      })();

      const timeoutPromise = new Promise<void>((resolve) => {
        timer = setTimeout(() => {
          timedOut = true;
          console.error(`[Shutdown] Graceful shutdown timed out after ${timeoutMs}ms; forcing termination.`);
          resolve();
        }, timeoutMs);
        timer.unref?.();
      });

      try {
        await Promise.race([drainSequence, timeoutPromise]);
      } finally {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        onExit(timedOut ? 1 : 0);
      }
    })();

    return activeShutdown;
  };

  const onSigTerm = () => {
    void shutdown('SIGTERM');
  };
  const onSigInt = () => {
    void shutdown('SIGINT');
  };

  targetProcess.on('SIGTERM', onSigTerm);
  targetProcess.on('SIGINT', onSigInt);

  return {
    shutdown,
    dispose: () => {
      targetProcess.removeListener('SIGTERM', onSigTerm);
      targetProcess.removeListener('SIGINT', onSigInt);
    },
  };
}

// Database initialization and server startup
export async function startServer() {
  validateProductionConfig();
  const db = getDatabase();
  await db.runMigrations();

  const server = app.listen(config.port, '0.0.0.0', () => {
    console.log(`==================================================`);
    console.log(`  ONCEClic Server running on 0.0.0.0:${config.port}`);
    console.log(`  Environment: ${config.nodeEnv}`);
    const isAiReady = config.ai.provider === 'gemini' ? config.gemini.isAvailable : config.openai.isAvailable;
    console.log(`  AI Provider: ${config.ai.provider.toUpperCase()} (${isAiReady ? 'Ready' : 'Requires API Key'})`);
    console.log(`  Creem Billing: ${config.creem.isConfigured ? 'Ready' : 'Requires CREEM_API_KEY & CREEM_WEBHOOK_SECRET'}`);
    console.log(`==================================================`);
  });

  // Attach Gemini Live Audio WebSocket Bridge
  GeminiLiveBridgeService.init(server);

  // Register bounded SIGTERM/SIGINT graceful shutdown with post-booking dispatch flush
  registerGracefulShutdown({ server });

  // Start background workers (Gmail Sync, Social Channels Sync & Trial Notifications)
  if (config.google.isConfigured || config.nodeEnv !== 'test') {
    const { EmailSyncService } = require('./services/EmailSyncService');
    EmailSyncService.startPolling(30000);

    const { SocialSyncService } = require('./services/SocialSyncService');
    SocialSyncService.startPolling(30000);

    const { TrialNotificationService } = require('./services/TrialNotificationService');
    TrialNotificationService.startScheduledChecks(3600000); // Check hourly

    // Start Voice Recording Sync Worker (60s poll)
    const { VoiceRecordingSyncWorker } = require('./services/voice/VoiceRecordingSyncWorker');
    VoiceRecordingSyncWorker.startPolling(60000);

    // Start Durable Phone Deprovisioning Worker (60s poll)
    const { PhoneDeprovisioningWorker } = require('./services/voice/PhoneDeprovisioningWorker');
    PhoneDeprovisioningWorker.startPolling(60000);

    // Start Voice Session Reconciliation Worker (30s poll)
    const { VoiceSessionReconciliationWorker } = require('./services/voice/VoiceSessionReconciliationWorker');
    VoiceSessionReconciliationWorker.start(30000);
  }

  return { app, server };
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error('[Server Startup Error]', err);
    process.exit(1);
  });
}

export default app;
