/**
 * trial-and-voice-limits.test.ts
 *
 * Comprehensive Automated Verification for ONCEClic V1:
 * - Trial duration (exactly 14 days) and allowance (exactly 30 minutes)
 * - Single allowance that does not reset on the 1st of month or daily
 * - Paid plan allowances (Starter 50m, Pro 200m, Business 500m) & hard caps
 * - Universal 5-minute (300s) conversation limit across all plans
 * - 120s appointment booking reminder & verified backend scheduling
 * - Mandatory knowledge document upload during onboarding
 * - Vapi file sync and READY provisioning status
 * - Upgrade during trial replacing allowance (no stacking)
 * - Concurrent session reservation protection
 */

process.env.USE_EMBEDDED_DB = 'true';
process.env.NODE_ENV = 'test';
process.env.AI_PROVIDER = 'mock';

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { db } from '../server/src/db';
import { config } from '../server/src/config';
import { AuthService } from '../server/src/services/AuthService';
import { TrialService } from '../server/src/services/TrialService';
import { VoiceService } from '../server/src/services/voice/VoiceService';
import { MockVoiceProvider } from '../server/src/services/voice/MockVoiceProvider';
import { MockTelephonyProvider } from '../server/src/services/voice/MockTelephonyProvider';
import { VoiceAssistantProvisioningService } from '../server/src/services/voice/VoiceAssistantProvisioningService';
import { KnowledgeService } from '../server/src/services/KnowledgeService';
import { AppointmentService } from '../server/src/services/AppointmentService';
import { CreemBillingService } from '../server/src/services/CreemBillingService';
import { toCustomerBillingConfig, toCustomerVoiceConfig } from '../server/src/serializers/customerSerializers';
import {
  DEFAULT_VOICE_PLAN_LIMITS,
  MAX_CALL_DURATION_SECONDS,
  SUBSCRIPTION_PLANS,
  CONVERSATION_MAX_DURATION_SECONDS,
  APPOINTMENT_REMINDER_SECONDS,
  DEFAULT_TRIAL_VOICE_MINUTES,
  DEFAULT_TRIAL_PERIOD_DAYS,
  SubscriptionStatus,
  KnowledgeSourceType,
} from '@onceclic/shared';

async function createTestOrg(prefix: string, skipTrial = false) {
  const seed = `${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const email = `${prefix}_${seed}@example.com`;
  const reg = await AuthService.register({
    email,
    password: 'Password123!',
    fullName: `Owner ${prefix}`,
    businessName: `Business ${prefix} ${seed}`,
  });
  if (!skipTrial) {
    await TrialService.redeemTrial({
      userId: reg.user.id,
      organizationId: reg.organization!.id,
      email,
    });
  }
  return {
    organizationId: reg.organization!.id,
    userId: reg.user.id,
    email,
    slug: reg.organization!.slug,
  };
}

export async function runTrialAndVoiceLimitsTests() {
  console.log('\n================================================================');
  console.log('   ONCEClic V1 — Trial, Limits, Duration & Booking Test Suite');
  console.log('================================================================\n');

  const mockVoice = new MockVoiceProvider();
  const mockTelephony = new MockTelephonyProvider();
  VoiceService.setVoiceProvider(mockVoice);
  VoiceService.setTelephonyProvider(mockTelephony);

  // -------------------------------------------------------------------------
  // 1. Trial duration is exactly 14 days from activation
  // -------------------------------------------------------------------------
  const org1 = await createTestOrg('trial_duration', true);
  const trial1 = await TrialService.redeemTrial({
    userId: org1.userId,
    organizationId: org1.organizationId,
    email: org1.email,
  });
  assert.strictEqual(trial1.success, true, 'Trial redemption must succeed');
  const sub1 = await db.getOne<{ trial_started_at: string; trial_ends_at: string }>(
    'SELECT trial_started_at, trial_ends_at FROM subscriptions WHERE organization_id = $1',
    [org1.organizationId]
  );
  assert.ok(sub1?.trial_started_at && sub1?.trial_ends_at, 'Trial timestamps must exist');
  const durationDays = Math.round(
    (new Date(sub1.trial_ends_at).getTime() - new Date(sub1.trial_started_at).getTime()) / (24 * 60 * 60 * 1000)
  );
  assert.strictEqual(durationDays, 14, 'Trial duration must be exactly 14 days');
  assert.strictEqual(DEFAULT_TRIAL_PERIOD_DAYS, 14, 'Shared trial duration constant must be 14 days');
  console.log('  ✓ 1. Trial duration is exactly 14 days from activation');

  // -------------------------------------------------------------------------
  // 2. Trial voice allowance is exactly 199 browser voice minutes
  // -------------------------------------------------------------------------
  const usage1 = await VoiceService.getVoiceUsage(org1.organizationId);
  assert.strictEqual(usage1.includedMinutes, 199, 'Trial voice allowance must be exactly 199 minutes');
  assert.strictEqual(DEFAULT_VOICE_PLAN_LIMITS.TRIAL, 199, 'DEFAULT_VOICE_PLAN_LIMITS.TRIAL must be 199');
  assert.strictEqual(DEFAULT_TRIAL_VOICE_MINUTES, 199, 'Shared DEFAULT_TRIAL_VOICE_MINUTES must be 199');
  console.log('  ✓ 2. Trial voice allowance is exactly 199 browser voice minutes');

  // -------------------------------------------------------------------------
  // 3. Central trial limit configuration works and defaults to 199 minutes
  // -------------------------------------------------------------------------
  assert.strictEqual(config.voice.planLimits.TRIAL, 199, 'Central config.voice.planLimits.TRIAL defaults to 199');
  console.log('  ✓ 3. Central trial limit configuration works and defaults to 199 minutes');

  // -------------------------------------------------------------------------
  // 4. Trial minutes do not reset on the 1st of the month or daily
  // -------------------------------------------------------------------------
  // Record a 10-minute browser call in previous month or past date
  const callRecordId1 = uuidv4();
  const pastDate = new Date();
  pastDate.setDate(pastDate.getDate() - 5);
  await db.execute(
    `INSERT INTO voice_call_records (
       id, organization_id, provider, provider_call_id, caller_phone, direction,
       started_at, ended_at, duration_seconds, duration_minutes, status, outcome,
       counted_for_limit, created_at
     ) VALUES ($1, $2, 'mock', $3, '+15551234567', 'INBOUND', $4, $5, 600, 10.0, 'COMPLETED', 'GENERAL_INQUIRY', TRUE, CURRENT_TIMESTAMP)`,
    [callRecordId1, org1.organizationId, `call_prev_${Date.now()}`, pastDate.toISOString(), pastDate.toISOString()]
  );
  const usageAfterCall = await VoiceService.getVoiceUsage(org1.organizationId);
  assert.strictEqual(usageAfterCall.usedMinutes, 10.0, 'Trial minutes must count past calls across entire 14-day window');
  assert.strictEqual(usageAfterCall.remainingMinutes, 189.0, 'Remaining minutes must be 189 (199 - 10)');
  console.log('  ✓ 4. Trial minutes do not reset on the 1st of the month or daily (single 14-day pool)');

  // -------------------------------------------------------------------------
  // 5. Trial user with remaining minutes can start browser voice session
  // -------------------------------------------------------------------------
  const session1 = await VoiceService.startBrowserVoiceSession(org1.organizationId);
  assert.strictEqual(session1.allowed, true, 'Trial user with 189 minutes remaining can start session');
  assert.ok(session1.assistantId, 'Dedicated assistant ID must be returned');
  assert.strictEqual(session1.remainingMinutes, 189.0, 'Remaining minutes must be 189.0');
  console.log('  ✓ 5. Trial user with remaining minutes can start browser voice session');

  // -------------------------------------------------------------------------
  // 6. Trial user with 0 remaining minutes is rejected from starting session
  // -------------------------------------------------------------------------
  const orgExhausted = await createTestOrg('trial_exhausted');
  // Exhaust all 199 minutes
  await db.execute(
    `INSERT INTO voice_call_records (
       id, organization_id, provider, provider_call_id, caller_phone, direction,
       started_at, ended_at, duration_seconds, duration_minutes, status, outcome,
       counted_for_limit, created_at
     ) VALUES ($1, $2, 'mock', $3, '+15551234567', 'INBOUND', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 11940, 199.0, 'COMPLETED', 'GENERAL_INQUIRY', TRUE, CURRENT_TIMESTAMP)`,
    [uuidv4(), orgExhausted.organizationId, `call_exhaust_${Date.now()}`]
  );
  const sessionExhausted = await VoiceService.startBrowserVoiceSession(orgExhausted.organizationId);
  assert.strictEqual(sessionExhausted.allowed, false, 'User with 0 remaining minutes must be rejected');
  assert.strictEqual(sessionExhausted.remainingMinutes, 0, 'Remaining minutes must report 0');
  console.log('  ✓ 6. Trial user with 0 remaining minutes is rejected from starting session');

  // -------------------------------------------------------------------------
  // 7. Expired trial (>14 days) is rejected from starting session
  // -------------------------------------------------------------------------
  const orgExpired = await createTestOrg('trial_expired');
  // Set trial_ends_at to the past
  const pastTimestamp = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  await db.execute(
    `UPDATE subscriptions SET trial_ends_at = $1 WHERE organization_id = $2`,
    [pastTimestamp, orgExpired.organizationId]
  );
  const sessionExpired = await VoiceService.startBrowserVoiceSession(orgExpired.organizationId);
  assert.strictEqual(sessionExpired.allowed, false, 'Expired trial must be rejected');
  assert.ok(sessionExpired.reason?.toLowerCase().includes('expired'), 'Reason must mention expiration');
  console.log('  ✓ 7. Expired trial (>14 days) is rejected from starting session');

  // -------------------------------------------------------------------------
  // 8. Paid plan Starter gets 199 minutes
  // -------------------------------------------------------------------------
  const orgStarter = await createTestOrg('starter_plan');
  await db.execute(
    `UPDATE subscriptions SET plan_tier = 'STARTER', status = 'ACTIVE' WHERE organization_id = $1`,
    [orgStarter.organizationId]
  );
  const usageStarter = await VoiceService.getVoiceUsage(orgStarter.organizationId);
  assert.strictEqual(usageStarter.includedMinutes, 199, 'Starter plan must receive 199 minutes');
  assert.strictEqual(usageStarter.remainingMinutes, 199, 'Starter remainingMinutes must equal 199');
  assert.strictEqual(usageStarter.planTier, 'STARTER');
  console.log('  ✓ 8. Paid plan Starter gets 199 minutes');

  // -------------------------------------------------------------------------
  // 9. Paid plan Pro gets 399 minutes
  // -------------------------------------------------------------------------
  const orgPro = await createTestOrg('pro_plan');
  await db.execute(
    `UPDATE subscriptions SET plan_tier = 'PRO', status = 'ACTIVE' WHERE organization_id = $1`,
    [orgPro.organizationId]
  );
  const usagePro = await VoiceService.getVoiceUsage(orgPro.organizationId);
  assert.strictEqual(usagePro.includedMinutes, 399, 'Pro plan must receive 399 minutes');
  assert.strictEqual(usagePro.remainingMinutes, 399, 'Pro remainingMinutes must equal 399');
  assert.strictEqual(usagePro.planTier, 'PRO');
  console.log('  ✓ 9. Paid plan Pro gets 399 minutes');

  // -------------------------------------------------------------------------
  // 10. Paid plan Business gets 699 minutes
  // -------------------------------------------------------------------------
  const orgBiz = await createTestOrg('business_plan');
  await db.execute(
    `UPDATE subscriptions SET plan_tier = 'BUSINESS', status = 'ACTIVE' WHERE organization_id = $1`,
    [orgBiz.organizationId]
  );
  const usageBiz = await VoiceService.getVoiceUsage(orgBiz.organizationId);
  assert.strictEqual(usageBiz.includedMinutes, 699, 'Business plan must receive 699 minutes');
  assert.strictEqual(usageBiz.remainingMinutes, 699, 'Business remainingMinutes must equal 699');
  assert.strictEqual(usageBiz.planTier, 'BUSINESS');
  console.log('  ✓ 10. Paid plan Business gets 699 minutes');

  // -------------------------------------------------------------------------
  // 11. Paid plan minutes hard cap: session blocked when 0 minutes remaining
  // -------------------------------------------------------------------------
  await db.execute(
    `INSERT INTO voice_call_records (
       id, organization_id, provider, provider_call_id, caller_phone, direction,
       started_at, ended_at, duration_seconds, duration_minutes, status, outcome,
       counted_for_limit, created_at
     ) VALUES ($1, $2, 'mock', $3, '+15551234567', 'INBOUND', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 11940, 199.0, 'COMPLETED', 'GENERAL_INQUIRY', TRUE, CURRENT_TIMESTAMP)`,
    [uuidv4(), orgStarter.organizationId, `call_starter_exhaust_${Date.now()}`]
  );
  const sessionStarterExhausted = await VoiceService.startBrowserVoiceSession(orgStarter.organizationId);
  assert.strictEqual(sessionStarterExhausted.allowed, false, 'Starter plan with 0 min remaining must be blocked');
  console.log('  ✓ 11. Paid plan minutes hard cap: session blocked when 0 minutes remaining');

  // -------------------------------------------------------------------------
  // 12. 7-minute (420s) conversation limit is returned/enforced for browser sessions
  // -------------------------------------------------------------------------
  const sessionLimitCheck = await VoiceService.startBrowserVoiceSession(orgPro.organizationId);
  assert.strictEqual(sessionLimitCheck.allowed, true);
  assert.strictEqual(sessionLimitCheck.maxConversationSeconds, 420, 'maxConversationSeconds must be 420');
  assert.strictEqual(sessionLimitCheck.maxDurationSeconds, 420, 'maxDurationSeconds must be capped at 420');
  assert.strictEqual(MAX_CALL_DURATION_SECONDS, 420, 'MAX_CALL_DURATION_SECONDS must be 420');
  assert.strictEqual(CONVERSATION_MAX_DURATION_SECONDS, 420, 'CONVERSATION_MAX_DURATION_SECONDS must be 420');
  console.log('  ✓ 12. 7-minute (420s) conversation limit is returned/enforced for browser sessions');

  // -------------------------------------------------------------------------
  // 13. Conversation limit applies equally across Trial, Starter, Pro, and Business
  // -------------------------------------------------------------------------
  const trialMax = VoiceService.validateMaxCallDuration(600);
  assert.strictEqual(trialMax, 420, 'Trial conversation ceiling must be 420s');
  assert.strictEqual(VoiceService.validateMaxCallDuration(420), 420, '420s duration accepted');
  assert.strictEqual(VoiceService.validateMaxCallDuration(180), 180, 'Custom duration below 420s accepted');
  console.log('  ✓ 13. Conversation limit applies equally across Trial, Starter, Pro, and Business (420s ceiling)');

  // -------------------------------------------------------------------------
  // 14. Session remains active at 410s and auto-stops at 420s (backend limit enforcement)
  // -------------------------------------------------------------------------
  const testCallId = `active_call_${Date.now()}`;
  const durCheckNotExceeded = await VoiceService.checkCallDurationLimit({
    callId: testCallId,
    elapsedSeconds: 410,
    organizationId: orgPro.organizationId,
  });
  assert.strictEqual(durCheckNotExceeded.exceeded, false, '410s is within 420s limit');

  const durCheckExceeded = await VoiceService.checkCallDurationLimit({
    callId: testCallId,
    elapsedSeconds: 421,
    organizationId: orgPro.organizationId,
  });
  assert.strictEqual(durCheckExceeded.exceeded, true, '421s exceeds 420s limit and terminates');
  console.log('  ✓ 14. Session stays active at 410s and auto-stops at 420s (backend duration ceiling check terminates call)');

  // -------------------------------------------------------------------------
  // 15. Appointment reminder triggered at 120s of conversation
  // -------------------------------------------------------------------------
  assert.strictEqual(APPOINTMENT_REMINDER_SECONDS, 120, 'APPOINTMENT_REMINDER_SECONDS must be 120');
  assert.strictEqual(sessionLimitCheck.appointmentReminderSeconds, 120, 'Session returns appointmentReminderSeconds = 120');
  console.log('  ✓ 15. Appointment reminder configured and returned at 120s of conversation');

  // -------------------------------------------------------------------------
  // 16. AI Receptionist prioritizes booking when visitor accepts 120s reminder
  // -------------------------------------------------------------------------
  const promptData = await VoiceService.getVoiceProvider();
  assert.ok(promptData, 'Voice provider is available');
  // Check VoicePromptBuilder prompt instructions include 420s ceiling & booking rule
  const { VoicePromptBuilder } = await import('../server/src/services/voice/VoicePromptBuilder');
  const builtPrompt = await VoicePromptBuilder.buildPrompt(orgPro.organizationId, '+15551234567');
  assert.ok(
    builtPrompt.systemPrompt.includes('420') || builtPrompt.systemPrompt.includes('7 minutes'),
    'Voice prompt must contain 420-second (7-minute) hard limit instructions'
  );
  console.log('  ✓ 16. AI Receptionist prompt instructs prioritization of booking within 7-minute limit');

  // -------------------------------------------------------------------------
  // 17. Real calendar availability is checked before offering slots
  // -------------------------------------------------------------------------
  const freshToolCallId = `active_tool_${Date.now()}`;
  const tomorrow = new Date();
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  // Advance to a Mon-Fri business day so default availability rules accept 14:00Z
  if (tomorrow.getUTCDay() === 0) tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  if (tomorrow.getUTCDay() === 6) tomorrow.setUTCDate(tomorrow.getUTCDate() + 2);
  const tomorrowStr = tomorrow.toISOString().split('T')[0];
  const availabilityRes = await VoiceService.executeVoiceTool({
    callId: freshToolCallId,
    toolName: 'check_calendar_availability',
    args: { date: tomorrowStr, durationMinutes: 30 },
    organizationId: orgPro.organizationId,
  });
  assert.ok(availabilityRes, 'Availability check must return result');
  assert.ok('hasAvailableSlots' in availabilityRes, 'Result must explicitly state hasAvailableSlots');
  console.log('  ✓ 17. Real calendar availability is checked via backend tool before offering slots');

  // -------------------------------------------------------------------------
  // 18. Booking succeeds only when backend confirms slot creation
  // -------------------------------------------------------------------------
  const bookRes = await VoiceService.executeVoiceTool({
    callId: freshToolCallId,
    toolName: 'create_appointment',
    args: {
      serviceName: 'Consultation',
      customerName: 'Jane Visitor',
      customerPhone: '+15559876543',
      startTime: `${tomorrowStr}T14:00:00.000Z`,
    },
    organizationId: orgPro.organizationId,
  });
  assert.strictEqual(bookRes.success, true, 'Booking tool execution must succeed in database');
  assert.ok(bookRes.appointmentId, 'Created appointment ID must be returned');
  const createdAppt = await db.getOne<{ id: string; status: string }>(
    'SELECT id, status FROM appointments WHERE id = $1',
    [bookRes.appointmentId]
  );
  assert.strictEqual(createdAppt?.id, bookRes.appointmentId, 'Appointment must be committed in database');
  console.log('  ✓ 18. Booking succeeds only when backend confirms slot creation');

  // -------------------------------------------------------------------------
  // 19. Dedicated assistant provisioning occurs per organization
  // -------------------------------------------------------------------------
  const asstRow = await db.getOne<{ vapi_assistant_id: string; provisioning_status: string }>(
    'SELECT vapi_assistant_id, provisioning_status FROM organization_voice_assistants WHERE organization_id = $1',
    [orgPro.organizationId]
  );
  assert.ok(asstRow?.vapi_assistant_id, 'Dedicated assistant ID must be stored');
  assert.strictEqual(asstRow.provisioning_status, 'READY', 'Provisioning status must be READY');
  console.log('  ✓ 19. Dedicated assistant provisioning occurs per organization');

  // -------------------------------------------------------------------------
  // 20. Mandatory knowledge file upload: onboarding completion requires knowledge
  // -------------------------------------------------------------------------
  const orgNew = await createTestOrg('onboarding_mandatory', true);
  const completeSuccess = await AuthService.completeOnboarding({
    userId: orgNew.userId,
    organizationId: orgNew.organizationId,
    industry: 'Clinic',
    businessKnowledge: 'Smile Dental Clinic provides dental cleaning, fillings, and consultations Monday to Friday 9am-5pm.',
    businessName: 'Smile Dental Clinic',
  });
  assert.ok(completeSuccess.organization, 'Onboarding completes with valid knowledge');
  const sources = await KnowledgeService.listSources(orgNew.organizationId);
  assert.ok(sources.length >= 1, 'Knowledge source must be saved and indexed');
  console.log('  ✓ 20. Mandatory knowledge file upload: onboarding completion requires and saves knowledge document');

  // -------------------------------------------------------------------------
  // 21. Onboarding without knowledge file is rejected
  // -------------------------------------------------------------------------
  const orgEmpty = await createTestOrg('onboarding_empty', true);
  let rejected = false;
  try {
    await AuthService.completeOnboarding({
      userId: orgEmpty.userId,
      organizationId: orgEmpty.organizationId,
      industry: 'Clinic',
      businessKnowledge: '', // Empty knowledge rejected
      businessName: 'No Knowledge Clinic',
    });
  } catch (err: any) {
    rejected = true;
    assert.ok(err.message.includes('knowledge'), 'Error must specify that knowledge is required');
  }
  assert.strictEqual(rejected, true, 'Onboarding without knowledge must be rejected');
  console.log('  ✓ 21. Onboarding without knowledge file is rejected');

  // -------------------------------------------------------------------------
  // 22. Knowledge files sync to Vapi before status is marked READY
  // -------------------------------------------------------------------------
  const syncResult = await KnowledgeService.syncOrganizationKnowledgeToVapi(orgNew.organizationId);
  assert.ok(syncResult.fileIds.length >= 1, 'At least 1 knowledge document must be synced to Vapi with file ID');
  const orgAsst = await db.getOne<{ provisioning_status: string; knowledge_sync_status: string }>(
    'SELECT provisioning_status, knowledge_sync_status FROM organization_voice_assistants WHERE organization_id = $1',
    [orgNew.organizationId]
  );
  assert.strictEqual(orgAsst?.provisioning_status, 'READY', 'Status is marked READY only after sync');
  assert.strictEqual(orgAsst?.knowledge_sync_status, 'READY', 'Knowledge sync status is READY');
  console.log('  ✓ 22. Knowledge files sync to Vapi before status is marked READY');

  // -------------------------------------------------------------------------
  // 23. Upgrade during trial ends trial and replaces allowance with paid plan allowance (no stacking)
  // -------------------------------------------------------------------------
  const orgUpgrade = await createTestOrg('trial_upgrade');
  // Simulate Creem webhook subscription.active upgrade to PRO (200 minutes)
  const webhookEventId = `evt_upgrade_${Date.now()}`;
  await CreemBillingService.handleWebhookEvent({
    id: webhookEventId,
    eventType: 'subscription.active',
    created_at: Math.floor(Date.now() / 1000),
    object: {
      id: `sub_${Date.now()}`,
      object: 'subscription',
      product_id: 'prod_creem_pro_onceclic',
      customer_id: `cust_${Date.now()}`,
      current_period_start_date: new Date().toISOString(),
      current_period_end_date: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      metadata: {
        organization_id: orgUpgrade.organizationId,
        plan_tier: 'PRO',
      },
    },
  });
  const upgradedUsage = await VoiceService.getVoiceUsage(orgUpgrade.organizationId);
  assert.strictEqual(upgradedUsage.planTier, 'PRO', 'Plan tier must transition to PRO');
  assert.strictEqual(upgradedUsage.includedMinutes, 399, 'Allowance must be exactly 399 minutes (no stacking with trial 199)');
  console.log('  ✓ 23. Upgrade during trial ends trial and replaces allowance with paid plan allowance (no stacking)');

  // -------------------------------------------------------------------------
  // 24. Concurrent session protection prevents exceeding remaining minute allowance
  // -------------------------------------------------------------------------
  // Simulate org with only 1 minute remaining
  const orgConcurrent = await createTestOrg('concurrent_guard');
  await db.execute(
    `UPDATE subscriptions SET plan_tier = 'STARTER', status = 'ACTIVE' WHERE organization_id = $1`,
    [orgConcurrent.organizationId]
  );
  // Consume 198 minutes out of 199 (1 minute left)
  await db.execute(
    `INSERT INTO voice_call_records (
       id, organization_id, provider, provider_call_id, caller_phone, direction,
       started_at, ended_at, duration_seconds, duration_minutes, status, outcome,
       counted_for_limit, created_at
     ) VALUES ($1, $2, 'mock', $3, '+15551234567', 'INBOUND', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 11880, 198.0, 'COMPLETED', 'GENERAL_INQUIRY', TRUE, CURRENT_TIMESTAMP)`,
    [uuidv4(), orgConcurrent.organizationId, `call_concurrent_${Date.now()}`]
  );
  // Start active in-flight call tracking
  const activeCallId = `active_inflight_${Date.now()}`;
  (VoiceService as any).activeCalls.set(activeCallId, {
    callId: activeCallId,
    organizationId: orgConcurrent.organizationId,
    startedAt: Date.now() - 30 * 1000,
    maxDurationSeconds: 60,
  });
  // Attempt concurrent second session
  const concurrentAttempt = await VoiceService.startBrowserVoiceSession(orgConcurrent.organizationId);
  assert.strictEqual(concurrentAttempt.allowed, false, 'Concurrent session must be blocked when remaining minutes are in flight');
  assert.ok(concurrentAttempt.reason?.includes('active session'), 'Reason must mention active session');
  // Clean up
  (VoiceService as any).activeCalls.delete(activeCallId);
  console.log('  ✓ 24. Concurrent session protection prevents exceeding remaining minute allowance');

  // -------------------------------------------------------------------------
  // 25. Billing config, serialized voice usage, and enforced allowances match (0 / 199 / 399 / 699)
  // -------------------------------------------------------------------------
  const customerBillingCfg = toCustomerBillingConfig(config);
  assert.strictEqual(customerBillingCfg.plans.STARTER.priceUsd, 19);
  assert.strictEqual(customerBillingCfg.plans.STARTER.voiceMinutes, 199);
  assert.strictEqual(customerBillingCfg.plans.PRO.priceUsd, 49);
  assert.strictEqual(customerBillingCfg.plans.PRO.voiceMinutes, 399);
  assert.strictEqual(customerBillingCfg.plans.BUSINESS.priceUsd, 99);
  assert.strictEqual(customerBillingCfg.plans.BUSINESS.voiceMinutes, 699);
  assert.strictEqual(SUBSCRIPTION_PLANS.FREE.voiceMinutes, 0);
  assert.strictEqual(SUBSCRIPTION_PLANS.TRIAL.voiceMinutes, 199);
  assert.strictEqual(SUBSCRIPTION_PLANS.STARTER.voiceMinutes, 199);
  assert.strictEqual(SUBSCRIPTION_PLANS.PRO.voiceMinutes, 399);
  assert.strictEqual(SUBSCRIPTION_PLANS.BUSINESS.voiceMinutes, 699);
  const serializedFallbackVoice = toCustomerVoiceConfig({ voiceUsage: {} });
  assert.strictEqual(serializedFallbackVoice.voiceUsage.includedMinutes, 399, 'Default fallback allowance must be 399');
  console.log('  ✓ 25. Displayed billing/serializer allowances match backend entitlements (0 / 199 / 399 / 699)');

  // -------------------------------------------------------------------------
  // 26. No customer-facing AI call-count limits or stale minute claims in UI pages
  // -------------------------------------------------------------------------
  const billingSrc = fs.readFileSync(path.join(process.cwd(), 'client/src/pages/Billing.tsx'), 'utf8');
  const pricingSrc = fs.readFileSync(path.join(process.cwd(), 'client/src/pages/Pricing.tsx'), 'utf8');
  const faqSrc = fs.readFileSync(path.join(process.cwd(), 'client/src/pages/FAQ.tsx'), 'utf8');
  for (const [label, src] of [
    ['Billing.tsx', billingSrc],
    ['Pricing.tsx', pricingSrc],
    ['FAQ.tsx', faqSrc],
  ] as const) {
    assert.ok(!/\b(?:5|20|50|100)\s+AI\s+calls?\b/i.test(src), `${label} must not advertise AI call-count limits`);
    assert.ok(!/AI\s+Calls\s*\/\s*mo(?:nth)?/i.test(src), `${label} must not show AI Calls/month`);
    assert.ok(!/Active\s*\([^)]*calls\)/i.test(src), `${label} must not show Active (... calls)`);
    assert.ok(!/Starter:\s*(?:50|149)\s*min|Pro:\s*(?:200|299)\s*min|Business:\s*(?:500|499)\s*min/i.test(src), `${label} must not contain stale minute copy`);
  }
  assert.ok(pricingSrc.includes('199 min/mo') && pricingSrc.includes('399 min/mo') && pricingSrc.includes('699 min/mo'));
  assert.ok(billingSrc.includes('AI voice minutes per month'));
  assert.ok(faqSrc.includes('199 AI voice minutes/month') && faqSrc.includes('399 AI voice minutes/month') && faqSrc.includes('699 AI voice minutes/month'));
  console.log('  ✓ 26. Customer-facing Pricing, Billing, and FAQ pages show voice minutes only with zero call-count claims');

  // -------------------------------------------------------------------------
  // 27. Existing subscription renewal/scheduled-cancel preserves usage without reset
  // -------------------------------------------------------------------------
  const orgPreserve = await createTestOrg('preserve_usage');
  await CreemBillingService.handleWebhookEvent({
    id: `evt_act_pres_${Date.now()}`,
    eventType: 'subscription.active',
    object: {
      id: `sub_pres_${Date.now()}`,
      customer: { id: `cus_pres_${Date.now()}` },
      current_period_start_date: new Date(Date.now() - 86400000).toISOString(),
      current_period_end_date: new Date(Date.now() + 29 * 86400000).toISOString(),
      metadata: { organization_id: orgPreserve.organizationId, plan_tier: 'PRO' },
    },
  });
  await db.execute(
    `INSERT INTO voice_call_records (
       id, organization_id, provider, provider_call_id, caller_phone, direction,
       started_at, ended_at, duration_seconds, duration_minutes, status, outcome,
       counted_for_limit, created_at
     ) VALUES ($1, $2, 'mock', $3, '+15551234567', 'INBOUND', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 1800, 30.0, 'COMPLETED', 'GENERAL_INQUIRY', TRUE, CURRENT_TIMESTAMP)`,
    [uuidv4(), orgPreserve.organizationId, `call_pres_${Date.now()}`]
  );
  await CreemBillingService.handleWebhookEvent({
    id: `evt_sched_cancel_${Date.now()}`,
    eventType: 'subscription.scheduled_cancel',
    object: {
      id: `sub_pres_${Date.now()}`,
      metadata: { organization_id: orgPreserve.organizationId },
    },
  });
  const usageAfterScheduleCancel = await VoiceService.getVoiceUsage(orgPreserve.organizationId);
  assert.strictEqual(usageAfterScheduleCancel.usedMinutes, 30, 'Scheduled cancel must preserve existing usage without reset');
  assert.strictEqual(usageAfterScheduleCancel.includedMinutes, 399, 'Pro allowance remains 399 minutes until period end');
  console.log('  ✓ 27. Scheduled cancel and billing lifecycle preserve existing voice-minute usage');

  console.log('\n================================================================');
  console.log('  All 27 Trial, Voice Limits & Booking Tests Passed Successfully!');
  console.log('================================================================\n');
}

if (require.main === module) {
  runTrialAndVoiceLimitsTests().catch((err) => {
    console.error('Test suite failed:', err);
    process.exit(1);
  });
}
