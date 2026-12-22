import assert from 'assert';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import {
  SUBSCRIPTION_PLANS,
  DEFAULT_VOICE_PLAN_LIMITS,
  DEFAULT_TRIAL_VOICE_MINUTES,
  MAX_CALL_DURATION_SECONDS,
  CONVERSATION_MAX_DURATION_SECONDS,
  SubscriptionStatus,
} from '@onceclic/shared';
import { getDatabase } from '../server/src/db';
import { config } from '../server/src/config';
import { AuthService } from '../server/src/services/AuthService';
import { TrialService } from '../server/src/services/TrialService';
import { CreemBillingService } from '../server/src/services/CreemBillingService';
import { VoiceService } from '../server/src/services/voice/VoiceService';
import { DeepgramVoiceAgentService } from '../server/src/services/voice/DeepgramVoiceAgentService';
import { ModularVoiceService } from '../server/src/services/voice/ModularVoiceService';
import { AdminService } from '../server/src/services/AdminService';
import {
  toCustomerBillingConfig,
  toCustomerVoiceConfig,
} from '../server/src/serializers/customerSerializers';

async function runFinalAllowancesAndFeatureAuditTests() {
  console.log('================================================================');
  console.log('  ONCEClic Final Voice Allowances (199/249/699/1199), 420s Limit');
  console.log('  & Complete Feature Availability Audit Regression Suite');
  console.log('================================================================\n');

  const db = getDatabase();
  await db.runMigrations();

  const origCreemConfig = JSON.parse(JSON.stringify(config.creem));
  config.creem.plans = {
    STARTER: { id: 'STARTER', name: 'Starter', priceUsd: 19, productId: 'prod_creem_starter_audit', voiceMinutes: 199 },
    PRO: { id: 'PRO', name: 'Pro', priceUsd: 49, productId: 'prod_creem_pro_audit', voiceMinutes: 399 },
    BUSINESS: { id: 'BUSINESS', name: 'Business', priceUsd: 99, productId: 'prod_creem_biz_audit', voiceMinutes: 699 },
  };
  config.creem.environment = 'test';
  config.creem.apiKey = 'creem_test_key';
  config.creem.isConfigured = true;

  const createOrg = async (tag: string) => {
    const email = `audit_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}@example.com`;
    const reg = await AuthService.register({
      email,
      password: 'Password123!',
      fullName: `Owner ${tag}`,
      businessName: `Clinic ${tag}`,
    });
    const userId = reg.user.id;
    const orgId = reg.organization!.id;
    await TrialService.redeemTrial({ userId, organizationId: orgId, email });
    return { userId, orgId, email };
  };

  try {
    // -----------------------------------------------------------------------
    // 1-4. Authoritative voice allowances (199 / 249 / 699 / 1,199)
    // -----------------------------------------------------------------------
    assert.strictEqual(SUBSCRIPTION_PLANS.FREE.voiceMinutes, 0);
    assert.strictEqual(SUBSCRIPTION_PLANS.TRIAL.voiceMinutes, 199);
    assert.strictEqual(SUBSCRIPTION_PLANS.STARTER.voiceMinutes, 199);
    assert.strictEqual(SUBSCRIPTION_PLANS.STARTER.priceUsd, 19);
    assert.strictEqual(SUBSCRIPTION_PLANS.PRO.voiceMinutes, 399);
    assert.strictEqual(SUBSCRIPTION_PLANS.PRO.priceUsd, 49);
    assert.strictEqual(SUBSCRIPTION_PLANS.BUSINESS.voiceMinutes, 699);
    assert.strictEqual(SUBSCRIPTION_PLANS.BUSINESS.priceUsd, 99);

    assert.strictEqual(DEFAULT_TRIAL_VOICE_MINUTES, 199);
    assert.deepStrictEqual(DEFAULT_VOICE_PLAN_LIMITS, {
      FREE: 0,
      TRIAL: 199,
      STARTER: 199,
      PRO: 399,
      BUSINESS: 699,
    });
    assert.deepStrictEqual(config.voice.planLimits, {
      FREE: 0,
      TRIAL: 199,
      STARTER: 199,
      PRO: 399,
      BUSINESS: 699,
    });
    console.log('  ✓ 1-4. Shared & backend plan allowances verified: Free=0, Trial=199, Starter=199 ($19), Pro=399 ($49), Business=699 ($99)');

    // -----------------------------------------------------------------------
    // 5-8. Displayed = Enforced, remaining calculations & trial/paid provisioning
    // -----------------------------------------------------------------------
    const { orgId: trialOrg } = await createOrg('trial_prov');
    const trialUsage = await VoiceService.getVoiceUsage(trialOrg);
    assert.strictEqual(trialUsage.planTier, 'TRIAL');
    assert.strictEqual(trialUsage.includedMinutes, 199);
    assert.strictEqual(trialUsage.usedMinutes, 0);
    assert.strictEqual(trialUsage.remainingMinutes, 199);

    const billingCfg = toCustomerBillingConfig(config);
    assert.strictEqual(billingCfg.plans.STARTER.voiceMinutes, config.voice.planLimits.STARTER);
    assert.strictEqual(billingCfg.plans.PRO.voiceMinutes, config.voice.planLimits.PRO);
    assert.strictEqual(billingCfg.plans.BUSINESS.voiceMinutes, config.voice.planLimits.BUSINESS);

    const serializedTrialVoice = toCustomerVoiceConfig({ voiceUsage: trialUsage });
    assert.strictEqual(serializedTrialVoice.voiceUsage.includedMinutes, 199);

    // Record 42.5 consumed minutes during trial
    await db.execute(
      `INSERT INTO voice_call_records (
         id, organization_id, provider, provider_call_id, caller_phone, direction,
         started_at, ended_at, duration_seconds, duration_minutes, status, outcome,
         counted_for_limit, created_at
       ) VALUES ($1, $2, 'deepgram', $3, '+15551230001', 'INBOUND',
                 CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 2550, 42.5, 'COMPLETED', 'GENERAL_INQUIRY', TRUE, CURRENT_TIMESTAMP)`,
      [uuidv4(), trialOrg, `call_trial_consume_${Date.now()}`]
    );
    const trialAfterCall = await VoiceService.getVoiceUsage(trialOrg);
    assert.strictEqual(trialAfterCall.usedMinutes, 42.5);
    assert.strictEqual(trialAfterCall.remainingMinutes, 156.5);

    const { trials } = await AdminService.listTrialAccounts();
    const adminRow = trials.find((t) => t.organizationId === trialOrg);
    assert.ok(adminRow, 'AdminService lists provisioned trial account');
    assert.strictEqual(adminRow!.trialAllowanceMinutes, 199);
    assert.strictEqual(adminRow!.trialMinutesUsed, 42.5);
    assert.strictEqual(adminRow!.trialMinutesRemaining, 156.5);
    console.log('  ✓ 5-8. Displayed = backend enforced; trial provisioning grants 199 min with exact remaining balance');

    // -----------------------------------------------------------------------
    // 9-11. Repeated webhooks (idempotent), usage preserved across upgrades/downgrades
    // -----------------------------------------------------------------------
    const { orgId: lifeOrg } = await createOrg('lifecycle');
    const subId = `sub_life_${Date.now()}`;
    const cusId = `cus_life_${Date.now()}`;
    const pStart = new Date(Date.now() - 2 * 86400000).toISOString();
    const pEnd = new Date(Date.now() + 28 * 86400000).toISOString();

    const activateStarterEvt = {
      id: `evt_starter_${Date.now()}`,
      eventType: 'subscription.active',
      object: {
        id: subId,
        customer: { id: cusId },
        product: { id: 'prod_creem_starter_audit' },
        current_period_start_date: pStart,
        current_period_end_date: pEnd,
        metadata: { organization_id: lifeOrg, plan_tier: 'STARTER' },
      },
    };
    const wh1 = await CreemBillingService.handleWebhookEvent(activateStarterEvt);
    assert.strictEqual(wh1.success, true);

    // Repeat identical webhook -> idempotent, zero duplicate allowances
    const whDup = await CreemBillingService.handleWebhookEvent(activateStarterEvt);
    assert.strictEqual(whDup.success, true);
    assert.ok(whDup.message.includes('idempotent'), 'Repeated webhook must be caught idempotently');

    const starterUsage = await VoiceService.getVoiceUsage(lifeOrg);
    assert.strictEqual(starterUsage.planTier, 'STARTER');
    assert.strictEqual(starterUsage.includedMinutes, 199);
    assert.strictEqual(starterUsage.remainingMinutes, 199);

    // Consume 100 minutes in current cycle
    await db.execute(
      `INSERT INTO voice_call_records (
         id, organization_id, provider, provider_call_id, caller_phone, direction,
         started_at, ended_at, duration_seconds, duration_minutes, status, outcome,
         counted_for_limit, created_at
       ) VALUES ($1, $2, 'deepgram', $3, '+15551230002', 'INBOUND',
                 CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 6000, 100.0, 'COMPLETED', 'GENERAL_INQUIRY', TRUE, CURRENT_TIMESTAMP)`,
      [uuidv4(), lifeOrg, `call_paid_consume_${Date.now()}`]
    );

    // Upgrade STARTER -> PRO (same period): consumed 100 min preserved!
    await CreemBillingService.handleWebhookEvent({
      id: `evt_up_pro_${Date.now()}`,
      eventType: 'subscription.paid',
      object: {
        id: subId,
        customer: { id: cusId },
        product: { id: 'prod_creem_pro_audit' },
        current_period_start_date: pStart,
        current_period_end_date: pEnd,
        metadata: { organization_id: lifeOrg, plan_tier: 'PRO' },
      },
    });
    const proUsage = await VoiceService.getVoiceUsage(lifeOrg);
    assert.strictEqual(proUsage.planTier, 'PRO');
    assert.strictEqual(proUsage.includedMinutes, 399);
    assert.strictEqual(proUsage.usedMinutes, 100);
    assert.strictEqual(proUsage.remainingMinutes, 299);

    // Upgrade PRO -> BUSINESS: consumed 100 min preserved!
    await CreemBillingService.handleWebhookEvent({
      id: `evt_up_biz_${Date.now()}`,
      eventType: 'subscription.paid',
      object: {
        id: subId,
        customer: { id: cusId },
        product: { id: 'prod_creem_biz_audit' },
        current_period_start_date: pStart,
        current_period_end_date: pEnd,
        metadata: { organization_id: lifeOrg, plan_tier: 'BUSINESS' },
      },
    });
    const bizUsage = await VoiceService.getVoiceUsage(lifeOrg);
    assert.strictEqual(bizUsage.planTier, 'BUSINESS');
    assert.strictEqual(bizUsage.includedMinutes, 699);
    assert.strictEqual(bizUsage.usedMinutes, 100);
    assert.strictEqual(bizUsage.remainingMinutes, 599);

    // Downgrade BUSINESS -> STARTER: consumed 100 min still preserved (199 - 100 = 99)
    await CreemBillingService.handleWebhookEvent({
      id: `evt_down_starter_${Date.now()}`,
      eventType: 'subscription.paid',
      object: {
        id: subId,
        customer: { id: cusId },
        product: { id: 'prod_creem_starter_audit' },
        current_period_start_date: pStart,
        current_period_end_date: pEnd,
        metadata: { organization_id: lifeOrg, plan_tier: 'STARTER' },
      },
    });
    const downUsage = await VoiceService.getVoiceUsage(lifeOrg);
    assert.strictEqual(downUsage.planTier, 'STARTER');
    assert.strictEqual(downUsage.includedMinutes, 199);
    assert.strictEqual(downUsage.usedMinutes, 100);
    assert.strictEqual(downUsage.remainingMinutes, 99);
    console.log('  ✓ 9-11. Idempotent webhooks & usage preservation verified across STARTER -> PRO -> BUSINESS -> STARTER');

    // -----------------------------------------------------------------------
    // 12-13. 420-second (7-minute) max duration & server-side enforcement
    // -----------------------------------------------------------------------
    assert.strictEqual(MAX_CALL_DURATION_SECONDS, 420);
    assert.strictEqual(CONVERSATION_MAX_DURATION_SECONDS, 420);
    assert.strictEqual(config.voice.maxCallDurationSeconds, 420);
    assert.strictEqual(config.vapi.maxCallDurationSeconds, 420);
    assert.strictEqual(VoiceService.validateMaxCallDuration(900), 420);

    const dgSess = await DeepgramVoiceAgentService.createSessionTicket({ organizationId: lifeOrg });
    assert.strictEqual(dgSess.allowed, true);
    assert.strictEqual(dgSess.maxDurationSeconds, 420);
    assert.strictEqual(dgSess.maxConversationSeconds, 420);

    // Session JWT lifetime must allow full 420s conversation without premature JWT expiry
    const decoded = jwt.verify(dgSess.sessionTicket!, config.jwtSecret) as any;
    assert.ok(decoded.exp - decoded.iat >= 600, 'Session ticket JWT lifetime must exceed 420s session duration');

    // Active at 410s (after 300s old limit!), expired at 420s
    await db.execute(
      `UPDATE voice_sessions SET started_at = $1 WHERE call_id = $2`,
      [new Date(Date.now() - 410 * 1000).toISOString(), dgSess.callId!]
    );
    VoiceService.clearActiveCalls();
    const limitAt410 = await VoiceService.checkCallDurationLimit({
      callId: dgSess.callId!,
      organizationId: lifeOrg,
      requirePersistedSession: true,
    });
    assert.strictEqual(limitAt410.exceeded, false, 'Session must remain active at 410s (< 420s)');

    await db.execute(
      `UPDATE voice_sessions SET started_at = $1 WHERE call_id = $2`,
      [new Date(Date.now() - 421 * 1000).toISOString(), dgSess.callId!]
    );
    const turnAt421 = await ModularVoiceService.handleVoiceTurn({
      sessionTicket: dgSess.sessionTicket!,
      userTranscript: 'Book me for tomorrow at 2 PM',
      clientTurnId: 'audit_421_turn',
    });
    assert.strictEqual(turnAt421.success, false, 'Turn after 420s must be rejected server-side');
    assert.strictEqual(turnAt421.callEnded, true);
    VoiceService.activeCalls.delete(dgSess.callId!);

    // Verify browser voice clients enforce 420s ceiling
    for (const rel of [
      'client/src/utils/deepgramVoiceClient.ts',
      'client/src/utils/geminiLiveVoiceClient.ts',
      'client/src/utils/vapiBrowserVoice.ts',
      'client/src/pages/HostedChat.tsx',
      'client/src/pages/AIReceptionist.tsx',
    ]) {
      const src = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
      assert.ok(src.includes('420'), `${rel} must reference 420s session ceiling`);
      assert.ok(!/\|\|\s*300\b/.test(src), `${rel} must not fall back to stale || 300`);
    }
    console.log('  ✓ 12-13. 420s (7-minute) max duration & server-side enforcement verified across stack');

    // -----------------------------------------------------------------------
    // 14-18. Customer-facing pages, Pricing, Homepage & Integration honesty audit
    // -----------------------------------------------------------------------
    const readRel = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    const homeSrc = readRel('client/src/pages/Home.tsx');
    const pricingSrc = readRel('client/src/pages/Pricing.tsx');
    const faqSrc = readRel('client/src/pages/FAQ.tsx');
    const aboutSrc = readRel('client/src/pages/About.tsx');
    const refundSrc = readRel('client/src/pages/RefundPolicy.tsx');
    const termsSrc = readRel('client/src/pages/Terms.tsx');
    const billingSrc = readRel('client/src/pages/Billing.tsx');
    const integrationsSrc = readRel('client/src/pages/Integrations.tsx');
    const emailPageSrc = readRel('client/src/pages/Email.tsx');
    const knowledgeSrc = readRel('client/src/pages/KnowledgeBase.tsx');
    const onboardingSrc = readRel('client/src/pages/Onboarding.tsx');
    const privacySrc = readRel('client/src/pages/Privacy.tsx');
    const dashboardSrc = readRel('client/src/pages/Dashboard.tsx');
    const serializersSrc = readRel('server/src/serializers/customerSerializers.ts');
    const publicKbSrc = readRel('server/src/services/PublicKnowledgeGroundingService.ts');
    const resendSrc = readRel('server/src/services/ResendEmailService.ts');

    // 14. Zero outdated minute allowances (50 / 149 / 299 / 499) or 5-minute session limit on customer-facing copy
    for (const [name, src] of [
      ['Home.tsx', homeSrc],
      ['Pricing.tsx', pricingSrc],
      ['FAQ.tsx', faqSrc],
      ['About.tsx', aboutSrc],
      ['RefundPolicy.tsx', refundSrc],
      ['Terms.tsx', termsSrc],
      ['Billing.tsx', billingSrc],
      ['PublicKnowledgeGroundingService.ts', publicKbSrc],
      ['customerSerializers.ts', serializersSrc],
    ] as const) {
      assert.ok(!/\b(?:50|149|299|499)\s+(?:AI\s+)?(?:total\s+)?(?:voice\s+)?minutes?/i.test(src), `${name} must not contain stale 50/149/299/499 minute claims`);
      assert.ok(!/\b(?:149|299|499)\s+minutes?\b/i.test(src), `${name} must not contain stale 149/299/499 minutes`);
      assert.ok(!/\b5-minute\b/i.test(src), `${name} must not advertise old 5-minute session limit`);
    }

    // 15. Homepage audit: no Telnyx/Vapi phone receptionist or 8-step onboarding claims; interactive sample clearly labeled
    assert.ok(!/Telnyx|Vapi|8-step/i.test(homeSrc), 'Home.tsx must not advertise Telnyx, Vapi, or 8-step onboarding');
    assert.ok(!/24\/7 AI Phone Receptionist/i.test(homeSrc), 'Home.tsx must not advertise AI Phone Receptionist as live');
    assert.ok(homeSrc.includes('Live Sample Demo') && homeSrc.includes('One Unified Platform'), 'Home.tsx shows accurate Sample label & unified platform positioning');
    assert.ok(homeSrc.includes('business phone numbers are marked Coming Soon'), 'Home.tsx marks PSTN phone numbers as Coming Soon');

    // 16. Pricing audit: unified 4 plans (Free $0, Starter $19/199m, Pro $49/399m, Business $99/699m)
    assert.ok(!/Gemini Live|Flash-Lite/i.test(pricingSrc), 'Pricing.tsx must not misstate Gemini Live or Flash-Lite for voice');
    assert.ok(!/Enterprise Analytics|Multi-Calendar Team Scheduling|Advanced Multi-Staff/i.test(pricingSrc), 'Pricing.tsx must not claim unimplemented tier gates');
    assert.ok(pricingSrc.includes('199') && pricingSrc.includes('399') && pricingSrc.includes('699') && pricingSrc.includes('$0'));
    assert.ok(pricingSrc.includes('Coming Soon'), 'Pricing.tsx marks PSTN Coming Soon');

    // 17. FAQ, About, RefundPolicy, Terms, ResendEmailService, PublicKnowledgeGroundingService accuracy
    assert.ok(!/Telnyx|Vapi/i.test(faqSrc), 'FAQ.tsx must not advertise Telnyx or Vapi as live');
    assert.ok(!/SMS\/email alerts|multiple numbers/i.test(refundSrc), 'RefundPolicy.tsx must not claim SMS alerts or multiple phone numbers');
    assert.ok(!/dedicated business phone numbers answering inbound calls/i.test(aboutSrc), 'About.tsx must not claim active PSTN inbound calling');
    assert.ok(!/upgrade (?:securely )?(?:requires payment )?through Paddle/i.test(resendSrc), 'ResendEmailService.ts trial emails reference Creem, not Paddle');
    assert.ok(!/SUBSCRIPTION_PLANS\.\.\.|ONCEClic Pro<\/span>\s*<Badge/i.test(dashboardSrc), 'Dashboard.tsx reads plan name dynamically rather than hardcoding ONCEClic Pro');

    // 18. Disconnected / unimplemented integrations accurately badged & obsolete Vapi UI removed
    assert.ok(integrationsSrc.includes('NOT CONNECTED') && integrationsSrc.includes('DISCONNECTED'));
    assert.ok(integrationsSrc.includes('Coming Soon'), 'Integrations.tsx clearly marks Email/Instagram/Facebook as Coming Soon');
    assert.ok(emailPageSrc.includes('COMING SOON'), 'Email.tsx clearly warns users that inbound email answering is Coming Soon');
    assert.ok(!/syncKnowledgeToVapi|handleSyncToVapi|vapiSyncStatus|Sync to AI Receptionist/i.test(knowledgeSrc), 'KnowledgeBase.tsx must not expose obsolete Vapi sync UI');
    assert.ok(!/Gmail,\s*Instagram\s*&\s*Facebook integrations/i.test(onboardingSrc), 'Onboarding.tsx must not advertise unimplemented social/email integrations');
    assert.ok(onboardingSrc.includes('AI Website Builder and AI Receptionist access under one unified ONCEClic account'), 'Onboarding.tsx must describe unified ONCEClic account');
    assert.ok(!/Google Calendar,\s*Gmail,\s*(?:or|and)\s*Instagram/i.test(termsSrc + '\n' + privacySrc), 'Legal pages must not claim active Gmail/Instagram automation');
    console.log('  ✓ 14-18. Homepage, Pricing, Legal, Emails & Integrations pass complete feature-honesty audit');

    console.log('\n================================================================');
    console.log('  ALL FINAL VOICE ALLOWANCE & FEATURE AUDIT TESTS PASSED!');
    console.log('================================================================\n');
  } finally {
    config.creem = origCreemConfig;
  }
}

if (require.main === module) {
  process.env.USE_EMBEDDED_DB = 'true';
  process.env.NODE_ENV = 'test';
  runFinalAllowancesAndFeatureAuditTests()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Audit test failed:', err);
      process.exit(1);
    });
}
