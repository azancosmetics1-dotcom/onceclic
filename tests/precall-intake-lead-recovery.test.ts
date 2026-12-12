import assert from 'assert';
import fs from 'fs';
import path from 'path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { v4 as uuidv4 } from 'uuid';
import { db } from '../server/src/db';
import { AuthService } from '../server/src/services/AuthService';
import { TrialService } from '../server/src/services/TrialService';
import { AppointmentService } from '../server/src/services/AppointmentService';
import { VoiceService } from '../server/src/services/voice/VoiceService';
import { DeepgramVoiceAgentService } from '../server/src/services/voice/DeepgramVoiceAgentService';
import { ModularVoiceService } from '../server/src/services/voice/ModularVoiceService';
import { LeadRecoveryService } from '../server/src/services/voice/LeadRecoveryService';
import { VoiceSessionReconciliationWorker } from '../server/src/services/voice/VoiceSessionReconciliationWorker';
import { ResendEmailService } from '../server/src/services/ResendEmailService';
import publicChatRoutes from '../server/src/routes/publicChatRoutes';
import organizationRoutes from '../server/src/routes/organizationRoutes';
import voiceRoutes from '../server/src/routes/voiceRoutes';
import { PreCallIntakeModal } from '../client/src/components/PreCallIntakeModal';
import { DeepgramVoiceClient } from '../client/src/utils/deepgramVoiceClient';
import {
  AuditAction,
  validatePreCallIntakeForm,
} from '@onceclic/shared';

function invokeRouterHandler(
  router: any,
  method: 'get' | 'post' | 'put' | 'patch',
  routePath: string,
  reqOverrides: Partial<{
    params: Record<string, any>;
    query: Record<string, any>;
    body: Record<string, any>;
    organizationId: string;
    user: any;
    membership: any;
  }> = {}
): Promise<{ status: number; body: any }> {
  return new Promise((resolve) => {
    const res: any = {
      statusCode: 200,
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json(payload: any) {
        resolve({ status: this.statusCode, body: payload });
        return this;
      },
    };

    const req: any = {
      method: method.toUpperCase(),
      url: routePath,
      params: reqOverrides.params || {},
      query: reqOverrides.query || {},
      body: reqOverrides.body || {},
      ip: '127.0.0.1',
      headers: {},
      organizationId: reqOverrides.organizationId,
      user: reqOverrides.user,
      membership: reqOverrides.membership,
    };

    const layer = (router.stack || []).find(
      (l: any) => l.route?.path === routePath && l.route?.methods?.[method]
    );
    if (!layer || !layer.route) {
      resolve({ status: 404, body: { error: `Route ${method.toUpperCase()} ${routePath} not found` } });
      return;
    }

    const stack = layer.route.stack || [];
    let idx = 0;
    const next = (err?: any) => {
      if (err) {
        resolve({ status: 500, body: { error: err?.message || String(err) } });
        return;
      }
      const handler = stack[idx++];
      if (!handler) {
        resolve({ status: res.statusCode || 200, body: null });
        return;
      }
      try {
        const ret = handler.handle(req, res, next);
        if (ret && typeof ret.catch === 'function') {
          ret.catch(next);
        }
      } catch (syncErr) {
        next(syncErr);
      }
    };
    next();
  });
}

function getNextWeekdayDateStr(daysAhead = 7): string {
  const dt = new Date(Date.now() + daysAhead * 86400000);
  while (dt.getUTCDay() === 0 || dt.getUTCDay() === 6) {
    dt.setUTCDate(dt.getUTCDate() + 1);
  }
  return dt.toISOString().split('T')[0];
}

export async function runPreCallIntakeAndLeadRecoveryTests() {
  console.log('\n========================================================================');
  console.log('  TEST SUITE: PRE-CALL INTAKE, INSTANT BOOKING & 5-MIN LEAD RECOVERY');
  console.log('========================================================================\n');

  process.env.USE_EMBEDDED_DB = 'true';
  process.env.NODE_ENV = 'test';

  const originalSendEmail = ResendEmailService.sendEmail;
  const sentEmails: Array<{ to: string | string[]; subject: string; html?: string; text?: string }> = [];

  ResendEmailService.sendEmail = async (opts) => {
    sentEmails.push(opts);
    return {
      success: true,
      id: `test_email_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      isSimulated: false,
    };
  };

  try {
    // ------------------------------------------------------------------------
    // Setup Tenant A (Clinic) & Tenant B (Salon) for multi-tenant verification
    // ------------------------------------------------------------------------
    const ownerALoginEmail = `login_owner_a_${Date.now()}@personal.example.com`;
    const ownerANotifEmail = `frontdesk_alerts_a_${Date.now()}@clinic-a.example.com`;
    const authA = await AuthService.register({
      email: ownerALoginEmail,
      password: 'Password123!',
      fullName: 'Dr. Sarah Vance',
      businessName: 'Vance Aesthetics Clinic',
      timezone: 'America/New_York',
    });
    const orgAId = authA.organization!.id;
    const orgASlug = authA.organization!.slug;
    await TrialService.redeemTrial({
      userId: authA.user.id,
      organizationId: orgAId,
      email: ownerALoginEmail,
    });

    const srvSkinId = `srv_skin_${uuidv4().slice(0, 8)}`;
    const srvFacialId = `srv_facial_${uuidv4().slice(0, 8)}`;
    const srvInactiveId = `srv_inactive_${uuidv4().slice(0, 8)}`;

    await db.execute(
      `UPDATE business_settings
       SET services = $1,
           business_hours = $2,
           notification_email = $3,
           industry_type = 'clinic'
       WHERE organization_id = $4`,
      [
        JSON.stringify([
          { id: srvSkinId, name: 'Skin Polish', durationMinutes: 30, price: 120, isActive: true },
          { id: srvFacialId, name: 'Hydra Facial', durationMinutes: 45, price: 180, isActive: true },
          { id: srvInactiveId, name: 'Retired Peel', durationMinutes: 30, price: 90, isActive: false },
        ]),
        JSON.stringify([
          { dayOfWeek: 0, openTime: '09:00', closeTime: '17:00', isClosed: true },
          { dayOfWeek: 1, openTime: '09:00', closeTime: '17:00', isClosed: false },
          { dayOfWeek: 2, openTime: '09:00', closeTime: '17:00', isClosed: false },
          { dayOfWeek: 3, openTime: '09:00', closeTime: '17:00', isClosed: false },
          { dayOfWeek: 4, openTime: '09:00', closeTime: '17:00', isClosed: false },
          { dayOfWeek: 5, openTime: '09:00', closeTime: '17:00', isClosed: false },
          { dayOfWeek: 6, openTime: '09:00', closeTime: '17:00', isClosed: true },
        ]),
        ownerANotifEmail,
        orgAId,
      ]
    );
    await AppointmentService.syncAvailabilityAndBusinessHours(orgAId, {
      businessHours: [
        { dayOfWeek: 0, openTime: '09:00', closeTime: '17:00', isClosed: true },
        { dayOfWeek: 1, openTime: '09:00', closeTime: '17:00', isClosed: false },
        { dayOfWeek: 2, openTime: '09:00', closeTime: '17:00', isClosed: false },
        { dayOfWeek: 3, openTime: '09:00', closeTime: '17:00', isClosed: false },
        { dayOfWeek: 4, openTime: '09:00', closeTime: '17:00', isClosed: false },
        { dayOfWeek: 5, openTime: '09:00', closeTime: '17:00', isClosed: false },
        { dayOfWeek: 6, openTime: '09:00', closeTime: '17:00', isClosed: true },
      ],
    });

    const ownerBLoginEmail = `login_owner_b_${Date.now()}@example.com`;
    const ownerBNotifEmail = `owner_b_alerts_${Date.now()}@salon-b.example.com`;
    const authB = await AuthService.register({
      email: ownerBLoginEmail,
      password: 'Password123!',
      fullName: 'Sam Stylist',
      businessName: 'Studio B Hair',
      timezone: 'UTC',
    });
    const orgBId = authB.organization!.id;
    await TrialService.redeemTrial({
      userId: authB.user.id,
      organizationId: orgBId,
      email: ownerBLoginEmail,
    });
    const srvBId = `srv_b_${uuidv4().slice(0, 8)}`;
    await db.execute(
      `UPDATE business_settings
       SET services = $1, notification_email = $2, industry_type = 'salon'
       WHERE organization_id = $3`,
      [
        JSON.stringify([{ id: srvBId, name: 'Studio Cut', durationMinutes: 30, price: 65, isActive: true }]),
        ownerBNotifEmail,
        orgBId,
      ]
    );

    sentEmails.length = 0;

    // ------------------------------------------------------------------------
    // Tests 1-3: Popup gates voice session & mic access in HostedChat + Modal
    // ------------------------------------------------------------------------
    console.log('1. Checking Pre-Call Popup rendering & HostedChat gating...');
    const hostedChatSrc = fs.readFileSync(
      path.join(process.cwd(), 'client', 'src', 'pages', 'HostedChat.tsx'),
      'utf-8'
    );
    assert.ok(
      hostedChatSrc.includes('onClick={handleOpenVoiceIntake}') &&
        !hostedChatSrc.includes('onClick={handleStartVoiceCall}'),
      'Talk to Luna button must open PreCallIntakeModal instead of calling handleStartVoiceCall directly'
    );
    assert.ok(
      hostedChatSrc.includes('<PreCallIntakeModal'),
      'HostedChat must render PreCallIntakeModal'
    );

    const modalHtml = renderToStaticMarkup(
      React.createElement(PreCallIntakeModal, {
        isOpen: true,
        onClose: () => {},
        onSubmitIntake: async () => {},
        businessName: 'Vance Aesthetics Clinic',
        agentName: 'Luna',
        services: [
          { id: srvSkinId, name: 'Skin Polish', durationMinutes: 30, price: 120, isActive: true },
          { id: srvFacialId, name: 'Hydra Facial', durationMinutes: 45, price: 180, isActive: true },
        ],
        timezone: 'America/New_York',
      })
    );
    assert.ok(modalHtml.includes('Before you talk to Luna'), 'Modal title must appear when open');
    assert.ok(modalHtml.includes('Skin Polish ($120 • 30 min)'), 'Modal must render tenant service + real price');
    assert.ok(modalHtml.includes('Hydra Facial ($180 • 45 min)'), 'Modal must render second active service + price');
    assert.ok(!modalHtml.includes('Hide Clinic'), 'Modal must never contain hardcoded business names');
    assert.ok(modalHtml.includes('consent'), 'Modal must include explicit consent explanation');

    // Also verify closed modal renders nothing
    const closedHtml = renderToStaticMarkup(
      React.createElement(PreCallIntakeModal, {
        isOpen: false,
        onClose: () => {},
        onSubmitIntake: async () => {},
        businessName: 'Vance Aesthetics Clinic',
        services: [{ id: srvSkinId, name: 'Skin Polish', durationMinutes: 30, price: 120, isActive: true }],
      })
    );
    assert.strictEqual(closedHtml, '', 'Closed popup must not render form or initiate voice');

    // ------------------------------------------------------------------------
    // Tests 4-11: Form & Server-side Validation, Tenant Services, Rejection
    // ------------------------------------------------------------------------
    console.log('2. Checking intake validation & mandatory tenant service rules...');
    const missingName = validatePreCallIntakeForm({
      customerName: ' ',
      customerPhone: '+15552345678',
      serviceId: srvSkinId,
      consentAccepted: true,
    });
    assert.strictEqual(missingName.valid, false);
    assert.ok(missingName.errors.customerName, 'Full name is required');

    const missingContact = validatePreCallIntakeForm({
      customerName: 'Kamran Ali',
      serviceId: srvSkinId,
      consentAccepted: true,
    });
    assert.strictEqual(missingContact.valid, false);
    assert.ok(missingContact.errors.contact, 'At least one contact method is required');

    const badPhone = validatePreCallIntakeForm({
      customerName: 'Kamran Ali',
      customerPhone: '123',
      serviceId: srvSkinId,
      consentAccepted: true,
    });
    assert.strictEqual(badPhone.valid, false);
    assert.ok(badPhone.errors.customerPhone, 'Invalid short phone must be rejected');

    const badEmail = validatePreCallIntakeForm({
      customerName: 'Kamran Ali',
      customerEmail: 'kamran@invalid',
      serviceId: srvSkinId,
      consentAccepted: true,
    });
    assert.strictEqual(badEmail.valid, false);
    assert.ok(badEmail.errors.customerEmail, 'Invalid email must be rejected');

    const missingConsent = validatePreCallIntakeForm({
      customerName: 'Kamran Ali',
      customerEmail: 'kamran@example.com',
      serviceId: srvSkinId,
      consentAccepted: false,
    });
    assert.strictEqual(missingConsent.valid, false);
    assert.ok(missingConsent.errors.consentAccepted, 'Affirmative consent is required');

    const missingService = validatePreCallIntakeForm({
      customerName: 'Kamran Ali',
      customerPhone: '+1 555 234 5678',
      serviceId: '',
      consentAccepted: true,
    });
    assert.strictEqual(missingService.valid, false);
    assert.ok(missingService.errors.serviceId, 'Service selection is mandatory');

    // Verify GET /org/:slug returns active tenant services ONLY (excludes inactive & foreign)
    const orgProfileRes = await invokeRouterHandler(publicChatRoutes, 'get', '/org/:slug', {
      params: { slug: orgASlug },
    });
    assert.strictEqual(orgProfileRes.status, 200);
    const loadedServices = orgProfileRes.body.data.services;
    assert.strictEqual(loadedServices.length, 2, 'Only 2 active services loaded for Tenant A');
    assert.ok(loadedServices.some((s: any) => s.id === srvSkinId && s.price === 120));
    assert.ok(!loadedServices.some((s: any) => s.id === srvInactiveId), 'Inactive service must not load');
    assert.ok(!loadedServices.some((s: any) => s.id === srvBId), 'Foreign tenant service must not load');

    // Reject requireIntake empty payload, invalid/synthetic/inactive/foreign service IDs on POST /org/:slug/voice-session
    const rejectEmptyIntake = await invokeRouterHandler(publicChatRoutes, 'post', '/org/:slug/voice-session', {
      params: { slug: orgASlug },
      body: { requireIntake: true },
    });
    assert.strictEqual(rejectEmptyIntake.status, 400, 'Empty required intake must be rejected');

    for (const badSvcId of ['', 'cfg_0', srvInactiveId, srvBId, 'non_existent_id']) {
      const rej = await invokeRouterHandler(publicChatRoutes, 'post', '/org/:slug/voice-session', {
        params: { slug: orgASlug },
        body: {
          requireIntake: true,
          intake: {
            customerName: 'Kamran Ali',
            customerPhone: '+1 555 234 5678',
            serviceId: badSvcId,
            consentAccepted: true,
          },
        },
      });
      assert.strictEqual(rej.status, 400, `Service ID "${badSvcId}" must be rejected with 400`);
    }

    // Valid optional date & time accepted cleanly
    const targetDate = getNextWeekdayDateStr(8);
    const sessionWithPrefRes = await invokeRouterHandler(publicChatRoutes, 'post', '/org/:slug/voice-session', {
      params: { slug: orgASlug },
      body: {
        requireIntake: true,
        notificationEmail: 'attacker@evil.com', // Must be ignored!
        intake: {
          customerName: 'Kamran Ali',
          customerPhone: '+1 (555) 234-5678',
          customerEmail: 'Kamran@Example.com',
          serviceId: srvSkinId,
          preferredDate: targetDate,
          preferredTime: '10:00',
          consentAccepted: true,
        },
      },
    });
    assert.strictEqual(sessionWithPrefRes.status, 200, 'Valid intake with preferred date/time must start session');
    const sess1 = sessionWithPrefRes.body.data;
    assert.strictEqual(sess1.intakeApplied, true);
    assert.ok(sess1.greetingText.includes('Kamran Ali'), 'Greeting must address customer by name');
    assert.ok(sess1.greetingText.includes('Skin Polish'), 'Greeting must mention selected service');
    assert.ok(sess1.greetingText.includes('10:00 AM'), 'Greeting must acknowledge real available slot 10:00 AM');
    assert.ok(sess1.greetingText.toLowerCase().includes('confirm'), 'Must ask explicit confirmation first');

    // ------------------------------------------------------------------------
    // Tests 12-19: Context preserved, explicit confirmation, 1 booking, unavailable alternatives
    // ------------------------------------------------------------------------
    console.log('3. Checking server intake hydration, no auto-booking, explicit confirmation, and booking flow...');
    // Ensure NO appointment was created yet merely from popup preferredDate + preferredTime!
    const preConfirmAppts = await db.query(
      'SELECT id FROM appointments WHERE organization_id = $1 AND conversation_id = $2',
      [orgAId, sess1.callId]
    );
    assert.strictEqual(preConfirmAppts.rows.length, 0, 'Popup preferred time must NEVER auto-book an appointment');

    // Test 14 & 20: Mid-call invalid contact correction rejected; phone digits NOT treated as appointment time
    const invalidCorrectionTurn = await ModularVoiceService.handleVoiceTurn({
      sessionTicket: sess1.sessionTicket,
      userTranscript: 'Actually my email is invalid-email-format',
      clientTurnId: 't_bad_email',
    });
    assert.strictEqual(invalidCorrectionTurn.success, true);
    assert.ok(
      invalidCorrectionTurn.assistantText!.toLowerCase().includes('valid email'),
      'Invalid email correction must be rejected cleanly'
    );
    assert.strictEqual(
      ModularVoiceService.getCallBookingState(orgAId, sess1.callId)?.customerEmail,
      'kamran@example.com',
      'Original valid email must remain untouched when correction is invalid'
    );

    const validPhoneUpdateTurn = await ModularVoiceService.handleVoiceTurn({
      sessionTicket: sess1.sessionTicket,
      userTranscript: 'My phone number is 310-555-1040',
      clientTurnId: 't_phone_digits',
    });
    assert.strictEqual(validPhoneUpdateTurn.success, true);
    assert.strictEqual(
      ModularVoiceService.getCallBookingState(orgAId, sess1.callId)?.customerPhone,
      '3105551040',
      'Valid phone correction must normalize and update session context'
    );
    assert.strictEqual(
      validPhoneUpdateTurn.toolExecuted,
      undefined,
      'Phone digits 1040 must NEVER be interpreted as an appointment time or auto-book'
    );
    const afterPhoneAppts = await db.query(
      'SELECT id FROM appointments WHERE organization_id = $1 AND conversation_id = $2',
      [orgAId, sess1.callId]
    );
    assert.strictEqual(afterPhoneAppts.rows.length, 0, 'Phone update must not prematurely book');

    // Customer asks about price first — still must not re-ask name/phone/service or book yet
    const infoTurn = await ModularVoiceService.handleVoiceTurn({
      sessionTicket: sess1.sessionTicket,
      userTranscript: 'How much is Skin Polish?',
      clientTurnId: 't_price_info',
    });
    assert.strictEqual(infoTurn.success, true);
    assert.ok(infoTurn.assistantText!.includes('120'), 'Must answer real configured service price ($120)');
    assert.strictEqual(infoTurn.toolExecuted, undefined);

    // Explicit confirmation -> revalidates live availability & creates EXACTLY ONE appointment!
    const confirmTurn = await ModularVoiceService.handleVoiceTurn({
      sessionTicket: sess1.sessionTicket,
      userTranscript: 'Yes, confirm it',
      clientTurnId: 't_confirm_yes',
    });
    assert.strictEqual(confirmTurn.success, true);
    assert.strictEqual(confirmTurn.toolExecuted, 'book_appointment');
    assert.ok(confirmTurn.toolResult?.success && confirmTurn.toolResult?.appointmentId);
    assert.strictEqual(confirmTurn.confirmedBooking?.appointmentId, confirmTurn.toolResult.appointmentId);
    assert.ok(confirmTurn.assistantText!.toLowerCase().includes('skin polish') && confirmTurn.assistantText!.toLowerCase().includes('confirmed'));
    assert.ok(
      !confirmTurn.assistantText!.includes(confirmTurn.toolResult.appointmentId),
      'Spoken TTS confirmation must NOT speak raw appointment UUID aloud'
    );

    const bookedRows = await db.query<any>(
      'SELECT id, service_id, service_name, customer_name, customer_phone, customer_email FROM appointments WHERE organization_id = $1 AND conversation_id = $2',
      [orgAId, sess1.callId]
    );
    assert.strictEqual(bookedRows.rows.length, 1, 'Successful booking must create exactly one appointment');
    assert.strictEqual(bookedRows.rows[0].service_id, srvSkinId);
    assert.strictEqual(bookedRows.rows[0].customer_name, 'Kamran Ali');
    assert.strictEqual(bookedRows.rows[0].customer_phone, '3105551040');

    // Test 24: Booked session ending must NOT send unbooked-lead notification!
    sentEmails.length = 0;
    const endBookedRes = await invokeRouterHandler(publicChatRoutes, 'post', '/org/:slug/session/end', {
      params: { slug: orgASlug },
      body: {
        sessionTicket: sess1.sessionTicket,
        durationSeconds: 45,
        reason: 'NORMAL_CLOSURE',
      },
    });
    assert.strictEqual(endBookedRes.status, 200);
    assert.strictEqual(endBookedRes.body.booked, true);
    assert.strictEqual(endBookedRes.body.leadRecovery.skippedBooked, true);
    assert.strictEqual(
      sentEmails.length,
      0,
      'Successfully booked session must NEVER send an unbooked-lead notification'
    );

    // Test 15 & 16: Preferred UNAVAILABLE time produces genuine alternatives!
    const sessUnavailRes = await invokeRouterHandler(publicChatRoutes, 'post', '/org/:slug/voice-session', {
      params: { slug: orgASlug },
      body: {
        requireIntake: true,
        intake: {
          customerName: 'Amina Khan',
          customerEmail: 'amina@example.com',
          serviceId: srvSkinId,
          preferredDate: targetDate,
          preferredTime: '10:00', // Already booked above!
          consentAccepted: true,
        },
      },
    });
    assert.strictEqual(sessUnavailRes.status, 200);
    const sessUnavail = sessUnavailRes.body.data;
    assert.ok(
      sessUnavail.greetingText.toLowerCase().includes("isn't available") &&
        sessUnavail.greetingText.includes('AM'),
      `Unavailable requested time 10:00 AM must produce genuine alternatives, got: ${sessUnavail.greetingText}`
    );
    await DeepgramVoiceAgentService.endSession({
      sessionTicket: sessUnavail.sessionTicket,
      durationSeconds: 0,
      reason: 'TEST_CLEANUP',
    });
    sentEmails.length = 0;

    // ------------------------------------------------------------------------
    // Tests 22, 23, 27, 29: Active before 300s; 300s expiry rejects booking, sends 1 lead email to trusted owner setting, tenant-isolated
    // ------------------------------------------------------------------------
    console.log('4. Checking 300s session lifecycle (active before 300s, expiry block at 300s), owner lead recovery, recipient priority, & idempotency...');
    const sessUnbookedRes = await invokeRouterHandler(publicChatRoutes, 'post', '/org/:slug/voice-session', {
      params: { slug: orgASlug },
      body: {
        requireIntake: true,
        intake: {
          customerName: 'Bilal Tariq',
          customerPhone: '+15559990001',
          serviceId: srvFacialId,
          consentAccepted: true,
        },
      },
    });
    assert.strictEqual(sessUnbookedRes.status, 200);
    const sessUnbooked = sessUnbookedRes.body.data;
    assert.strictEqual(sessUnbooked.maxDurationSeconds, 420, 'Session must carry 420s (7-minute) duration limit');
    assert.ok(sessUnbooked.greetingText.includes('Bilal Tariq') && sessUnbooked.greetingText.includes('Hydra Facial'));

    // Session MUST still be active at 350 seconds (before 420s expiry)
    const activeEntry = VoiceService.activeCalls.get(sessUnbooked.callId);
    assert.ok(activeEntry, 'Active call tracked in memory');
    activeEntry!.startedAt = Date.now() - 350 * 1000;

    // Without date, Turn 1 at 350s providing date checks live availability & stays active!
    const turnDate = await ModularVoiceService.handleVoiceTurn({
      sessionTicket: sessUnbooked.sessionTicket,
      userTranscript: targetDate,
      clientTurnId: 't_unbooked_date',
    });
    assert.strictEqual(turnDate.success, true, 'Session at 350s must remain active before 420s limit');
    assert.notStrictEqual(turnDate.callEnded, true, 'Session at 350s must NOT end before 420s');
    assert.strictEqual(turnDate.toolExecuted, 'check_calendar_availability');
    assert.ok(turnDate.assistantText!.includes('Hydra Facial'));
    assert.ok(!turnDate.assistantText!.toLowerCase().includes('your name'));

    // Simulate 420-second session limit elapsed server-side -> booking request must be rejected!
    activeEntry!.startedAt = Date.now() - 421 * 1000;

    sentEmails.length = 0;
    const expiredTurn = await ModularVoiceService.handleVoiceTurn({
      sessionTicket: sessUnbooked.sessionTicket,
      userTranscript: 'Book 11:00 AM',
      clientTurnId: 't_after_300',
    });
    assert.strictEqual(expiredTurn.success, false, 'Expired session must stop accepting booking requests');
    assert.strictEqual(expiredTurn.callEnded, true);

    // Wait/check: expiry in handleVoiceTurn already sent 1 lead notification -> verify exact content & count!
    assert.strictEqual(sentEmails.length, 1, 'Expired unbooked session must send exactly 1 owner lead notification');
    const leadMail = sentEmails[0];
    assert.strictEqual(
      leadMail.to,
      ownerANotifEmail,
      'Recipient must use business_settings.notification_email rather than login email'
    );
    assert.ok(leadMail.html!.includes('Bilal Tariq'), 'Lead email must include customer full name');
    assert.ok(leadMail.html!.includes('+15559990001'), 'Lead email must include phone number');
    assert.ok(leadMail.html!.includes('Hydra Facial'), 'Lead email must include desired service');
    assert.ok(leadMail.html!.includes(targetDate), 'Lead email must include preferred/discussed date');
    assert.ok(leadMail.html!.includes('Vance Aesthetics Clinic'), 'Lead email must include organization name');
    assert.ok(leadMail.html!.includes('Attempted to Book'), 'Lead email must include booking attempt status');
    assert.ok(!leadMail.html!.includes('Studio B Hair'), 'Tenant A email must never contain Tenant B data');

    // Duplicate endSession & Reconciliation worker calls must NOT send duplicate notifications (#29)
    const dupEnd1 = await invokeRouterHandler(publicChatRoutes, 'post', '/org/:slug/session/end', {
      params: { slug: orgASlug },
      body: {
        sessionTicket: sessUnbooked.sessionTicket,
        durationSeconds: 300,
        reason: 'MAX_DURATION_EXCEEDED',
      },
    });
    assert.strictEqual(dupEnd1.status, 200);
    await VoiceSessionReconciliationWorker.reconcileStaleSessions({ forceCallId: sessUnbooked.callId });
    assert.strictEqual(sentEmails.length, 1, 'Duplicate end events must never send duplicate lead notifications');

    // Verify Tenant Isolation on GET /api/voice/lead-notifications (#27)
    const leadsARes = await invokeRouterHandler(voiceRoutes, 'get', '/lead-notifications', {
      organizationId: orgAId,
      user: authA.user,
      membership: { role: 'OWNER' },
    });
    const leadsBRes = await invokeRouterHandler(voiceRoutes, 'get', '/lead-notifications', {
      organizationId: orgBId,
      user: authB.user,
      membership: { role: 'OWNER' },
    });
    assert.strictEqual(leadsARes.status, 200);
    assert.strictEqual(leadsBRes.status, 200);
    assert.ok(leadsARes.body.data.notifications.some((n: any) => n.customerName === 'Bilal Tariq'));
    assert.ok(
      !leadsBRes.body.data.notifications.some((n: any) => n.customerName === 'Bilal Tariq'),
      'Tenant B must never see Tenant A lead notifications'
    );

    // ------------------------------------------------------------------------
    // Tests 25 & 26: Email delivery failure & missing owner notification email
    // ------------------------------------------------------------------------
    console.log('5. Checking email delivery failure & missing owner notification email handling...');
    // Case 25: Resend returns failure
    ResendEmailService.sendEmail = async () => ({
      success: false,
      error: 'Resend API 503 Unavailable',
    });
    const sessFailMailRes = await invokeRouterHandler(publicChatRoutes, 'post', '/org/:slug/voice-session', {
      params: { slug: orgASlug },
      body: {
        requireIntake: true,
        intake: {
          customerName: 'Tariq Mahmood',
          customerEmail: 'tariq@example.com',
          serviceId: srvSkinId,
          consentAccepted: true,
        },
      },
    });
    const sessFailMail = sessFailMailRes.body.data;
    const endFailRes = await invokeRouterHandler(publicChatRoutes, 'post', '/org/:slug/session/end', {
      params: { slug: orgASlug },
      body: {
        sessionTicket: sessFailMail.sessionTicket,
        durationSeconds: 300,
        reason: 'MAX_DURATION_EXCEEDED',
      },
    });
    assert.strictEqual(endFailRes.status, 200, 'Email failure must not crash session cleanup');
    assert.strictEqual(endFailRes.body.leadRecovery.status, 'FAILED');
    assert.strictEqual(endFailRes.body.leadRecovery.emailSent, false);
    assert.ok(
      !endFailRes.body.closingMessage.toLowerCase().includes('have been shared with'),
      'Closing message must NEVER falsely claim email was received when delivery failed'
    );
    const failedAudit = await db.getOne(
      'SELECT id FROM audit_logs WHERE organization_id = $1 AND action = $2',
      [orgAId, AuditAction.VOICE_LEAD_RECOVERY_FAILED]
    );
    assert.ok(failedAudit, 'Failed delivery must be recorded in audit_logs');

    // Case 26: Missing owner notification email on bare org (even if org.email and OWNER login exist)
    const noEmailOrgId = uuidv4();
    const noEmailSlug = `no-notif-${Date.now()}`;
    const noEmailSrvId = `srv_none_${uuidv4().slice(0, 8)}`;
    const noEmailOwnerUserId = uuidv4();
    await db.execute(
      `INSERT INTO users (id, email, password_hash, full_name, is_active, created_at, updated_at)
       VALUES ($1, $2, 'hash', 'Silent Owner', TRUE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      [noEmailOwnerUserId, `owner-fallback-${Date.now()}@silentclinic.example.com`]
    );
    await db.execute(
      `INSERT INTO organizations (id, name, slug, email, business_type, timezone, is_active, created_at, updated_at)
       VALUES ($1, 'Silent Clinic', $2, $3, 'Clinic', 'UTC', TRUE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      [noEmailOrgId, noEmailSlug, `org-fallback-${Date.now()}@silentclinic.example.com`]
    );
    await db.execute(
      `INSERT INTO organization_memberships (id, organization_id, user_id, role, created_at)
       VALUES ($1, $2, $3, 'OWNER', CURRENT_TIMESTAMP)`,
      [uuidv4(), noEmailOrgId, noEmailOwnerUserId]
    );
    await db.execute(
      `INSERT INTO business_settings (id, organization_id, business_hours, services, website_chat_enabled, created_at, updated_at)
       VALUES ($1, $2, $3, $4, TRUE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      [
        uuidv4(),
        noEmailOrgId,
        JSON.stringify([{ dayOfWeek: 1, openTime: '09:00', closeTime: '17:00', isClosed: false }]),
        JSON.stringify([{ id: noEmailSrvId, name: 'Consult', durationMinutes: 30, price: 50, isActive: true }]),
      ]
    );
    await db.execute(
      `INSERT INTO subscriptions (id, organization_id, status, plan_tier, trial_started_at, trial_ends_at, created_at, updated_at)
       VALUES ($1, $2, 'ACTIVE', 'PRO', CURRENT_TIMESTAMP, $3, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      [uuidv4(), noEmailOrgId, new Date(Date.now() + 30 * 86400000).toISOString()]
    );
    const resolvedWhenUnset = await LeadRecoveryService.resolveTrustedNotificationRecipient(noEmailOrgId);
    assert.strictEqual(
      resolvedWhenUnset,
      null,
      'Must NOT fall back to organizations.email or OWNER users.email when notification_email is unset'
    );

    const missingMailSess = await DeepgramVoiceAgentService.createSessionTicket({
      organizationId: noEmailOrgId,
      isGuest: true,
      intake: {
        customerName: 'Zainab Noor',
        customerPhone: '+15553334444',
        serviceId: noEmailSrvId,
        serviceName: 'Consult',
        durationMinutes: 30,
        consentAccepted: true,
        consentAcceptedAt: new Date().toISOString(),
      },
    });
    const emailsBeforeMissing = sentEmails.length;
    const missingMailEnd = await DeepgramVoiceAgentService.endSession({
      sessionTicket: missingMailSess.sessionTicket!,
      durationSeconds: 300,
      reason: 'MAX_DURATION_EXCEEDED',
    });
    assert.strictEqual(missingMailEnd.success, true);
    assert.strictEqual(missingMailEnd.leadRecovery?.status, 'SKIPPED_NO_RECIPIENT');
    assert.strictEqual(missingMailEnd.leadRecovery?.recipientEmailConfigured, false);
    assert.strictEqual(missingMailEnd.leadRecovery?.emailSent, false);
    assert.strictEqual(sentEmails.length, emailsBeforeMissing, 'Must not email fallback org/owner addresses');

    const notifRow = await db.getOne<{ status: string; recipient_email: string | null }>(
      'SELECT status, recipient_email FROM voice_lead_notifications WHERE call_id = $1',
      [missingMailSess.callId!]
    );
    assert.strictEqual(notifRow?.status, 'SKIPPED_NO_RECIPIENT');
    assert.strictEqual(notifRow?.recipient_email ?? null, null);

    const dupMissingEnd = await DeepgramVoiceAgentService.endSession({
      sessionTicket: missingMailSess.sessionTicket!,
      durationSeconds: 300,
      reason: 'MAX_DURATION_EXCEEDED',
    });
    assert.strictEqual(dupMissingEnd.leadRecovery?.duplicateSuppressed, true);
    assert.strictEqual(dupMissingEnd.leadRecovery?.status, 'SKIPPED_NO_RECIPIENT');

    // ------------------------------------------------------------------------
    // Settings PUT/GET notificationEmail validation & persistence
    // ------------------------------------------------------------------------
    console.log('6. Checking Dashboard / Settings notificationEmail update & validation...');
    const badSettingsPut = await invokeRouterHandler(organizationRoutes, 'put', '/current', {
      organizationId: orgAId,
      user: authA.user,
      membership: { role: 'OWNER' },
      body: { notificationEmail: 'bad-email-address' },
    });
    assert.strictEqual(badSettingsPut.status, 400, 'Invalid notificationEmail must be rejected');

    const newNotifAddr = `leads-new-${Date.now()}@clinic-a.example.com`;
    const goodSettingsPut = await invokeRouterHandler(organizationRoutes, 'put', '/current', {
      organizationId: orgAId,
      user: authA.user,
      membership: { role: 'OWNER' },
      body: { notificationEmail: newNotifAddr },
    });
    assert.strictEqual(goodSettingsPut.status, 200);
    const resolvedAfterUpdate = await LeadRecoveryService.resolveTrustedNotificationRecipient(orgAId);
    assert.strictEqual(resolvedAfterUpdate?.email, newNotifAddr.toLowerCase());

    // ------------------------------------------------------------------------
    // Tests 21 & 28: Client 300s non-resetting timer, 30s warning, & full hardware cleanup
    // ------------------------------------------------------------------------
    console.log('7. Checking DeepgramVoiceClient 300s timer non-reset, 30s warning & mic/audio cleanup on expiry...');
    const origNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    const origWin = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const origWS = Object.getOwnPropertyDescriptor(globalThis, 'WebSocket');
    const origFetch = globalThis.fetch;

    let stoppedTrackCount = 0;
    let audioCtxClosed = false;
    let wsClosed = false;
    let finalizedCallbackResult: any = null;
    let fetchEndCount = 0;

    try {
      class MockWS {
        readyState = 1;
        binaryType = 'arraybuffer';
        onopen: any;
        onmessage: any;
        onerror: any;
        onclose: any;
        constructor(public url: string, public protocols?: any) {
          setTimeout(() => this.onopen?.(), 0);
        }
        send() {}
        close() {
          wsClosed = true;
          this.readyState = 3;
        }
      }
      const fakeStream = {
        getTracks: () => [
          {
            stop: () => {
              stoppedTrackCount++;
            },
          },
        ],
      };
      const fakeAudioCtx = {
        state: 'running',
        sampleRate: 24000,
        currentTime: 0,
        destination: {},
        createMediaStreamSource: () => ({ connect: () => {}, disconnect: () => {} }),
        createScriptProcessor: () => ({ connect: () => {}, disconnect: () => {}, onaudioprocess: null }),
        createGain: () => ({ gain: { value: 1 }, connect: () => {}, disconnect: () => {} }),
        createBuffer: (_c: number, len: number) => ({
          duration: 0.1,
          getChannelData: () => new Float32Array(len),
        }),
        createBufferSource: () => ({
          buffer: null,
          connect: () => {},
          start: () => {},
          stop: () => {},
          disconnect: () => {},
          onended: null,
        }),
        close: () => {
          audioCtxClosed = true;
        },
      };

      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { mediaDevices: { getUserMedia: async () => fakeStream } },
      });
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: { AudioContext: function () { return fakeAudioCtx; } },
      });
      Object.defineProperty(globalThis, 'WebSocket', {
        configurable: true,
        value: MockWS,
      });
      globalThis.fetch = (async (url: any) => {
        if (String(url).includes('/session/end')) {
          fetchEndCount++;
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            booked: false,
            closingMessage: 'Session limit reached.',
            leadRecovery: { emailSent: false, status: 'FAILED' },
          }),
        } as any;
      }) as any;

      let warningRemainingSeconds: number | null = null;
      const client = new DeepgramVoiceClient({
        deepgramToken: 'mock_dg_tok',
        sessionTicket: sess1.sessionTicket,
        sttWsUrl: 'wss://api.deepgram.com/v2/listen?model=flux-general-en',
        maxDurationSeconds: 420,
        appointmentReminderSeconds: 120,
        callbacks: {
          onExpiryWarning: (remaining) => {
            warningRemainingSeconds = remaining;
          },
          onSessionFinalized: (res) => {
            finalizedCallbackResult = res;
          },
        },
      });
      // Popup time prior to client.start() does NOT start the timer
      assert.strictEqual((client as any).callStartTimestamp, null, 'Timer must NOT run before voice session starts');

      await client.start();
      const firstStartTs = (client as any).callStartTimestamp as number;
      assert.ok(firstStartTs > 0, 'Timer must start once WS opens');

      // Calling startTimer() again (e.g. reconnect/fallback) must NOT reset or extend callStartTimestamp
      (client as any).callStartTimestamp = firstStartTs - 390000;
      (client as any).startTimer();
      assert.strictEqual(
        (client as any).callStartTimestamp,
        firstStartTs - 390000,
        '420s timer must never reset or extend'
      );

      // Let timer interval tick once at ~390s elapsed (~30s remaining) to verify 30s warning callback
      await new Promise((r) => setTimeout(r, 1100));
      assert.ok(
        warningRemainingSeconds !== null && warningRemainingSeconds <= 30 && warningRemainingSeconds >= 27,
        `30s expiry warning must fire near 390s elapsed (got remaining=${warningRemainingSeconds})`
      );

      // Force expiry stop at 421s
      (client as any).callStartTimestamp = Date.now() - 421000;
      await client.stop('MAX_DURATION_EXCEEDED');

      assert.ok(stoppedTrackCount >= 1, 'Microphone tracks must stop at expiry');
      assert.strictEqual(audioCtxClosed, true, 'AudioContext must close at expiry');
      assert.strictEqual(wsClosed, true, 'WebSocket must close at expiry');
      assert.strictEqual(fetchEndCount, 1, 'Session end must fire exactly once');
      assert.strictEqual(finalizedCallbackResult?.reason, 'MAX_DURATION_EXCEEDED');
    } finally {
      if (origNav) Object.defineProperty(globalThis, 'navigator', origNav);
      if (origWin) Object.defineProperty(globalThis, 'window', origWin);
      if (origWS) Object.defineProperty(globalThis, 'WebSocket', origWS);
      globalThis.fetch = origFetch;
    }

    // ------------------------------------------------------------------------
    // 8. Public voice-session mandatory intake & persisted 300s restart hardening
    // ------------------------------------------------------------------------
    console.log('8. Checking public voice-session strict intake gate & persisted 300s restart enforcement...');
    const emptyBodyRes = await invokeRouterHandler(publicChatRoutes, 'post', '/org/:slug/voice-session', {
      params: { slug: orgASlug },
      body: {},
    });
    assert.strictEqual(emptyBodyRes.status, 400, 'Empty {} payload on public voice-session must return 400');

    const emptyChatBodyRes = await invokeRouterHandler(publicChatRoutes, 'post', '/chat/org/:slug/voice-session', {
      params: { slug: orgASlug },
      body: {},
    });
    assert.strictEqual(emptyChatBodyRes.status, 400, 'Empty {} payload on /chat public voice-session must return 400');

    const missingFlagRes = await invokeRouterHandler(publicChatRoutes, 'post', '/org/:slug/voice-session', {
      params: { slug: orgASlug },
      body: {
        intake: {
          customerName: 'Kamran Ali',
          customerPhone: '+15552345678',
          serviceId: srvSkinId,
          consentAccepted: true,
        },
      },
    });
    assert.strictEqual(missingFlagRes.status, 400, 'Missing requireIntake: true must return 400');

    // Persisted 300s enforcement on direct /tools/execute after simulated server restart
    const restartSessRes = await invokeRouterHandler(publicChatRoutes, 'post', '/org/:slug/voice-session', {
      params: { slug: orgASlug },
      body: {
        requireIntake: true,
        intake: {
          customerName: 'SanaTariq RestartCheck',
          customerPhone: '+15554443322',
          serviceId: srvSkinId,
          preferredDate: targetDate,
          consentAccepted: true,
        },
      },
    });
    assert.strictEqual(restartSessRes.status, 200);
    const restartTicket = restartSessRes.body.data.sessionTicket as string;
    const restartCallId = restartSessRes.body.data.callId as string;

    // Simulate server restart clearing in-memory activeCalls & terminatedCallIds
    VoiceService.clearActiveCalls();

    const activeAfterRestartTool = await invokeRouterHandler(publicChatRoutes, 'post', '/org/:slug/tools/execute', {
      params: { slug: orgASlug },
      body: {
        sessionTicket: restartTicket,
        toolName: 'check_calendar_availability',
        args: { date: targetDate, durationMinutes: 30 },
      },
    });
    assert.strictEqual(
      activeAfterRestartTool.status,
      200,
      'Direct /tools/execute before 420s must succeed using persisted voice_sessions state'
    );
    assert.strictEqual(activeAfterRestartTool.body.success, true);

    // Move persisted started_at back by 425 seconds and even test capping >420s configured values
    await db.execute(
      `UPDATE voice_sessions
       SET started_at = $1, max_duration_seconds = 600
       WHERE call_id = $2`,
      [new Date(Date.now() - 425 * 1000).toISOString(), restartCallId]
    );
    VoiceService.clearActiveCalls();

    const crossTenantLimit = await VoiceService.checkCallDurationLimit({
      callId: restartCallId,
      organizationId: orgBId,
    });
    assert.strictEqual(crossTenantLimit.exceeded, true, 'Cross-tenant checkCallDurationLimit must reject');

    const expiredAfterRestartTool = await invokeRouterHandler(publicChatRoutes, 'post', '/org/:slug/tools/execute', {
      params: { slug: orgASlug },
      body: {
        sessionTicket: restartTicket,
        toolName: 'check_calendar_availability',
        args: { date: targetDate, durationMinutes: 30 },
      },
    });
    assert.strictEqual(
      expiredAfterRestartTool.status,
      400,
      'Direct /tools/execute after 420s persisted started_at must be rejected after restart'
    );
    assert.strictEqual(expiredAfterRestartTool.body.success, false);

    // Finalized persisted session must also be rejected even if started_at is recent
    const finalizedSessRes = await invokeRouterHandler(publicChatRoutes, 'post', '/org/:slug/voice-session', {
      params: { slug: orgASlug },
      body: {
        requireIntake: true,
        intake: {
          customerName: 'Nadia FinalizedCheck',
          customerPhone: '+15556667788',
          serviceId: srvSkinId,
          consentAccepted: true,
        },
      },
    });
    assert.strictEqual(finalizedSessRes.status, 200);
    await db.execute(
      `UPDATE voice_sessions SET status = 'FINALIZED', ended_at = CURRENT_TIMESTAMP WHERE call_id = $1`,
      [finalizedSessRes.body.data.callId]
    );
    VoiceService.clearActiveCalls();
    const finalizedToolRes = await invokeRouterHandler(publicChatRoutes, 'post', '/org/:slug/tools/execute', {
      params: { slug: orgASlug },
      body: {
        sessionTicket: finalizedSessRes.body.data.sessionTicket,
        toolName: 'check_calendar_availability',
        args: { date: targetDate, durationMinutes: 30 },
      },
    });
    assert.strictEqual(finalizedToolRes.status, 400, 'Finalized persisted session must reject tool execution');

    // Missing voice_sessions row after restart must also fail closed
    const missingSessRes = await invokeRouterHandler(publicChatRoutes, 'post', '/org/:slug/voice-session', {
      params: { slug: orgASlug },
      body: {
        requireIntake: true,
        intake: {
          customerName: 'Omar MissingSessionCheck',
          customerPhone: '+15557778899',
          serviceId: srvSkinId,
          consentAccepted: true,
        },
      },
    });
    assert.strictEqual(missingSessRes.status, 200);
    await db.execute('DELETE FROM voice_sessions WHERE call_id = $1', [missingSessRes.body.data.callId]);
    VoiceService.clearActiveCalls();
    const missingSessToolRes = await invokeRouterHandler(publicChatRoutes, 'post', '/org/:slug/tools/execute', {
      params: { slug: orgASlug },
      body: {
        sessionTicket: missingSessRes.body.data.sessionTicket,
        toolName: 'check_calendar_availability',
        args: { date: targetDate, durationMinutes: 30 },
      },
    });
    assert.strictEqual(missingSessToolRes.status, 400, 'Missing persisted voice_sessions row must reject tool execution');

    console.log('====================================================');
    console.log('  ALL PRE-CALL INTAKE & LEAD RECOVERY TESTS PASSED!');
    console.log('====================================================');
  } finally {
    ResendEmailService.sendEmail = originalSendEmail;
  }
}

if (process.argv[1] && process.argv[1].includes('precall-intake-lead-recovery.test')) {
  process.env.USE_EMBEDDED_DB = 'true';
  process.env.NODE_ENV = 'test';
  import('../server/src/db').then(async ({ getDatabase }) => {
    const dbInst = getDatabase();
    await dbInst.runMigrations();
    await runPreCallIntakeAndLeadRecoveryTests();
    process.exit(0);
  }).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
