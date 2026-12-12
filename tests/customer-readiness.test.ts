process.env.USE_EMBEDDED_DB = 'true';
process.env.NODE_ENV = 'test';
process.env.AI_PROVIDER = 'mock';

import assert from 'node:assert';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import app from '../server/src/index';
import { config } from '../server/src/config';
import { db } from '../server/src/db';
import { AuthService } from '../server/src/services/AuthService';
import { TrialService } from '../server/src/services/TrialService';
import { KnowledgeService } from '../server/src/services/KnowledgeService';
import { IntegrationService } from '../server/src/services/IntegrationService';
import { AppointmentService } from '../server/src/services/AppointmentService';
import { ModularVoiceService } from '../server/src/services/voice/ModularVoiceService';
import { KnowledgeSourceType } from '@onceclic/shared';

async function httpJson(
  baseUrl: string,
  method: string,
  urlPath: string,
  body?: any,
  headers: Record<string, string> = {}
): Promise<{ status: number; body: any; text: string }> {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let parsed: any = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed, text };
}

async function runCustomerReadinessTests() {
  console.log('====================================================');
  console.log('  ONCEClic V1 — CUSTOMER READINESS REGRESSION SUITE ');
  console.log('  (Local EmbeddedDB + Mock AI/TTS/Calendar Providers)');
  console.log('====================================================\n');

  await db.runMigrations();

  // Wrap TTS synthesizer to count exact TTS submissions deterministically in test mode
  let ttsSynthCount = 0;
  const origSynth = ModularVoiceService.synthesizeSpeech.bind(ModularVoiceService);
  ModularVoiceService.synthesizeSpeech = async (text: string) => {
    ttsSynthCount += 1;
    return origSynth(text);
  };
  const makeTicket = (organizationId: string, callId: string) =>
    jwt.sign({ organizationId, callId }, config.jwtSecret);

  // Start local ephemeral HTTP server bound to app
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const ts = Date.now();

    // Create Tenant A & Tenant B via real HTTP register -> verify -> login -> onboarding
    const emailA = `owner_a_${ts}@clinic-example.com`;
    const regARes = await httpJson(baseUrl, 'POST', '/api/auth/register', {
      email: emailA,
      password: 'Password123!',
      fullName: 'Dr. Alice',
      businessName: 'Sunrise Dental Clinic',
    });
    assert.strictEqual(regARes.status, 201, `L: Expected 201 for new email signup, got ${regARes.status}: ${regARes.text}`);
    assert.ok(regARes.body?.data?.token, 'L: Signup returned JWT token');
    assert.ok(regARes.body?.data?.organization?.id, 'L: Signup created organization');
    const orgAId = regARes.body.data.organization.id;
    const userAId = regARes.body.data.user.id;
    const verifTokenA = regARes.body.data.verificationToken;
    assert.strictEqual(regARes.body.data.organization.businessType, 'ONBOARDING_REQUIRED');

    const verifyARes = await httpJson(baseUrl, 'POST', '/api/auth/verify-email', { token: verifTokenA });
    assert.strictEqual(verifyARes.status, 200, 'Verify email succeeds for new user');

    const loginARes = await httpJson(baseUrl, 'POST', '/api/auth/login', {
      email: emailA,
      password: 'Password123!',
    });
    assert.strictEqual(loginARes.status, 200, 'Login succeeds after verification');
    const tokenA = loginARes.body.data.token;
    const headersA = { Authorization: `Bearer ${tokenA}`, 'x-organization-id': orgAId };

    // Complete Onboarding for Org A (N: receives single 14-day / 30-min trial)
    const onboardARes = await httpJson(
      baseUrl,
      'POST',
      '/api/orgs/onboarding',
      {
        industry: 'Clinic',
        businessName: 'Sunrise Dental Clinic',
        address: '450 Oak Avenue, Boston, MA',
        businessKnowledge:
          'Sunrise Dental Clinic accepts BlueCross insurance. Free parking is validated behind Building B. Walk-ins wait 15 minutes.',
        services: [
          { id: 'srv_clean', name: 'Deep Dental Cleaning', price: 145, durationMinutes: 45, description: 'Comprehensive ultrasonic cleaning.' },
          { id: 'srv_exam', name: 'New Patient Exam', price: 85, durationMinutes: 30, description: 'Full dental exam and X-rays.' },
        ],
      },
      headersA
    );
    assert.strictEqual(onboardARes.status, 200, 'Onboarding succeeds');
    assert.strictEqual(onboardARes.body.data.organization.businessType, 'Clinic');
    await db.execute(
      `UPDATE organizations SET timezone = 'America/New_York', phone = '+16175550101', email = 'desk@sunrisedental.test' WHERE id = $1`,
      [orgAId]
    );
    const orgARow = await db.getOne<{ slug: string }>('SELECT slug FROM organizations WHERE id = $1', [orgAId]);
    const slugA = orgARow!.slug;

    // Register & onboard Org B
    const emailB = `owner_b_${ts}@salon-example.com`;
    const regBRes = await httpJson(baseUrl, 'POST', '/api/auth/register', {
      email: emailB,
      password: 'Password123!',
      fullName: 'Bella Stylist',
      businessName: 'Velvet Hair Studio',
    });
    assert.strictEqual(regBRes.status, 201);
    const orgBId = regBRes.body.data.organization.id;
    const userBId = regBRes.body.data.user.id;
    await httpJson(baseUrl, 'POST', '/api/auth/verify-email', { token: regBRes.body.data.verificationToken });
    const loginBRes = await httpJson(baseUrl, 'POST', '/api/auth/login', {
      email: emailB,
      password: 'Password123!',
    });
    const tokenB = loginBRes.body.data.token;
    const headersB = { Authorization: `Bearer ${tokenB}`, 'x-organization-id': orgBId };
    await httpJson(
      baseUrl,
      'POST',
      '/api/orgs/onboarding',
      {
        industry: 'Salon',
        businessName: 'Velvet Hair Studio',
        businessKnowledge: 'Velvet Hair Studio uses cruelty-free botanical color products.',
        services: [{ id: 'srv_cut', name: 'Signature Haircut', price: 75, durationMinutes: 60 }],
      },
      headersB
    );
    const orgBRow = await db.getOne<{ slug: string }>('SELECT slug FROM organizations WHERE id = $1', [orgBId]);
    const slugB = orgBRow!.slug;

    // Make Mon-Sun available 09:00-17:00 for Org A so tests never depend on weekday
    await db.execute('DELETE FROM availability_rules WHERE organization_id = $1', [orgAId]);
    for (let d = 0; d <= 6; d++) {
      await db.execute(
        `INSERT INTO availability_rules (id, organization_id, day_of_week, start_time, end_time, slot_duration_minutes, buffer_minutes, is_available)
         VALUES ($1, $2, $3, '09:00', '17:00', 30, 0, TRUE)`,
        [uuidv4(), orgAId, d]
      );
    }

    // ---------------------------------------------------------
    // A, B, C: Widget Customization & Multi-Tenant Isolation
    // ---------------------------------------------------------
    console.log('Test A-C: Customer widget customization, validation, tenant isolation & public delivery');

    // A. Org A saves custom theme; Org B saves completely different theme
    const saveThemeA = await httpJson(
      baseUrl,
      'PUT',
      '/api/orgs/widget-settings',
      {
        primaryColor: '#2563eb',
        secondaryColor: '#1d4ed8',
        backgroundColor: '#0b1120',
        textColor: '#f8fafc',
        buttonColor: '#3b82f6',
        accentColor: '#60a5fa',
        widgetTitle: 'Sunrise Care Desk',
        welcomeMessage: 'Welcome to Sunrise Dental Clinic! Ask about cleanings or book online.',
        position: 'bottom-left',
        launcherShape: 'pill',
        buttonLabel: 'Book Dental Visit',
        logoUrl: 'https://cdn.example.com/sunrise-logo.png',
        websiteChatEnabled: true,
      },
      headersA
    );
    assert.strictEqual(saveThemeA.status, 200, `A: Save Org A theme failed: ${saveThemeA.text}`);
    assert.strictEqual(saveThemeA.body.data.primaryColor, '#2563eb');
    assert.strictEqual(saveThemeA.body.data.position, 'bottom-left');

    const saveThemeB = await httpJson(
      baseUrl,
      'PUT',
      '/api/orgs/widget-settings',
      {
        primaryColor: '#db2777',
        buttonColor: '#ec4899',
        widgetTitle: 'Velvet Beauty Desk',
        position: 'bottom-right',
        launcherShape: 'circle',
      },
      headersB
    );
    assert.strictEqual(saveThemeB.status, 200);
    assert.strictEqual(saveThemeB.body.data.primaryColor, '#db2777');

    // Validation rejects invalid hex color & unsafe SVG/script logo URL
    const badColorRes = await httpJson(
      baseUrl,
      'PUT',
      '/api/orgs/widget-settings',
      { primaryColor: 'not-a-color' },
      headersA
    );
    assert.strictEqual(badColorRes.status, 400, 'Invalid color must return 400');

    const badLogoRes = await httpJson(
      baseUrl,
      'PUT',
      '/api/orgs/widget-settings',
      { logoUrl: 'javascript:alert(1)' },
      headersA
    );
    assert.strictEqual(badLogoRes.status, 400, 'Unsafe logoUrl must return 400');

    // B. Tenant isolation: Org A token cannot read or write Org B widget settings
    const crossRead = await httpJson(baseUrl, 'GET', '/api/orgs/widget-settings', undefined, {
      Authorization: `Bearer ${tokenA}`,
      'x-organization-id': orgBId,
    });
    assert.strictEqual(crossRead.status, 403, 'B: Org A cannot read Org B widget settings');

    const crossWrite = await httpJson(
      baseUrl,
      'PUT',
      '/api/orgs/widget-settings',
      { primaryColor: '#000000' },
      { Authorization: `Bearer ${tokenA}`, 'x-organization-id': orgBId }
    );
    assert.strictEqual(crossWrite.status, 403, 'B: Org A cannot modify Org B widget settings');

    // C. Public endpoints & widget.js apply saved organization-specific theme
    const pubConfigA = await httpJson(baseUrl, 'GET', `/api/public/widget-config/${encodeURIComponent(slugA)}`);
    assert.strictEqual(pubConfigA.status, 200);
    assert.strictEqual(pubConfigA.body.data.widgetSettings.primaryColor, '#2563eb');
    assert.strictEqual(pubConfigA.body.data.widgetSettings.position, 'bottom-left');
    assert.strictEqual(pubConfigA.body.data.widgetSettings.logoUrl, 'https://cdn.example.com/sunrise-logo.png');

    const pubConfigB = await httpJson(baseUrl, 'GET', `/api/public/org/${encodeURIComponent(slugB)}`);
    assert.strictEqual(pubConfigB.status, 200);
    assert.strictEqual(pubConfigB.body.data.widgetSettings.primaryColor, '#db2777');
    assert.strictEqual(pubConfigB.body.data.widgetSettings.widgetTitle, 'Velvet Beauty Desk');

    const widgetJsRes = await fetch(`${baseUrl}/widget.js`);
    const widgetJsText = await widgetJsRes.text();
    assert.strictEqual(widgetJsRes.status, 200);
    assert.ok(widgetJsText.includes('/api/public/widget-config/'), 'widget.js fetches live org theme');
    assert.ok(widgetJsText.includes('applyTheme'), 'widget.js applies theme dynamically');

    // Verify websiteChatEnabled: false disables public session start
    await httpJson(baseUrl, 'PUT', '/api/orgs/widget-settings', { websiteChatEnabled: false }, headersB);
    const disabledSession = await httpJson(baseUrl, 'POST', '/api/public/chat/session', { orgSlug: slugB });
    assert.strictEqual(disabledSession.status, 403, 'Disabled widget must block public chat session');
    await httpJson(baseUrl, 'PUT', '/api/orgs/widget-settings', { websiteChatEnabled: true }, headersB);
    console.log('  ✓ A-C PASSED');

    // ---------------------------------------------------------
    // D & E: Real Tenant Knowledge & No Fabrication
    // ---------------------------------------------------------
    console.log('Test D-E: Tenant-scoped knowledge retrieval & missing fact refusal');

    const chunksA = await KnowledgeService.retrieveRelevantChunks(orgAId, 'BlueCross insurance parking', 5);
    assert.ok(chunksA.some((c) => c.chunkContent.includes('BlueCross')), 'D: Org A retrieves its own BlueCross chunk');
    assert.strictEqual(
      chunksA.some((c) => c.chunkContent.includes('cruelty-free')),
      false,
      'D: Org A must never retrieve Org B chunks'
    );

    const turnDuration = await ModularVoiceService.handleVoiceTurn({
      sessionTicket: makeTicket(orgAId, `call_k_${ts}`),
      orgSlug: slugA,
      userTranscript: 'How long does Deep Dental Cleaning take?',
      clientTurnId: 'turn_dur_1',
    });
    assert.strictEqual(turnDuration.success, true);
    assert.ok(
      turnDuration.assistantText?.includes('45 minutes'),
      `D: Expected 45 minutes in duration response, got: ${turnDuration.assistantText}`
    );

    const turnServicesB = await ModularVoiceService.handleVoiceTurn({
      sessionTicket: makeTicket(orgBId, `call_kb_${ts}`),
      orgSlug: slugB,
      userTranscript: 'What services do you offer?',
      clientTurnId: 'turn_srv_b',
    });
    assert.ok(turnServicesB.assistantText?.includes('Signature Haircut'));
    assert.ok(turnServicesB.assistantText?.includes('60 min'));
    assert.strictEqual(
      turnServicesB.assistantText?.includes('Deep Dental Cleaning'),
      false,
      'D: Org B voice turn never leaks Org A services'
    );

    // E: Missing address on Org B -> explicitly state not provided rather than inventing
    const turnMissingAddrB = await ModularVoiceService.handleVoiceTurn({
      sessionTicket: makeTicket(orgBId, `call_kb2_${ts}`),
      orgSlug: slugB,
      userTranscript: 'Where are you located? What is your address?',
      clientTurnId: 'turn_addr_b',
    });
    assert.ok(
      /has not provided|not available|not been provided/i.test(turnMissingAddrB.assistantText || ''),
      `E: Missing address must not be invented, got: ${turnMissingAddrB.assistantText}`
    );
    assert.strictEqual(turnMissingAddrB.assistantText?.includes('450 Oak'), false);
    console.log('  ✓ D-E PASSED');

    // ---------------------------------------------------------
    // F & G: Single Response Per Utterance & Idempotency
    // ---------------------------------------------------------
    console.log('Test F-G: One utterance -> one responseId & one TTS synthesis');

    ttsSynthCount = 0;
    const callSingle = `call_single_${ts}`;
    const singleTicket = makeTicket(orgAId, callSingle);
    const [r1, r2] = await Promise.all([
      ModularVoiceService.handleVoiceTurn({
        sessionTicket: singleTicket,
        orgSlug: slugA,
        userTranscript: 'What is your phone number?',
        clientTurnId: 'turn_once_1',
      }),
      ModularVoiceService.handleVoiceTurn({
        sessionTicket: singleTicket,
        orgSlug: slugA,
        userTranscript: 'What is your phone number?',
        clientTurnId: 'turn_once_1',
      }),
    ]);
    assert.strictEqual(r1.responseId, r2.responseId, 'F: Concurrent identical turn coalesces to one responseId');
    assert.strictEqual(ttsSynthCount, 1, `F: Expected exactly 1 TTS synthesis call, got ${ttsSynthCount}`);

    // Replay same turn -> served from cache without additional TTS call
    const r3 = await ModularVoiceService.handleVoiceTurn({
      sessionTicket: singleTicket,
      orgSlug: slugA,
      userTranscript: 'What is your phone number?',
      clientTurnId: 'turn_once_1',
    });
    assert.strictEqual(r3.responseId, r1.responseId);
    assert.strictEqual(ttsSynthCount, 1, 'F: Replayed turn must not synthesize duplicate TTS');

    // ---------------------------------------------------------
    // H, I, J, K: Voice Booking -> Dashboard, Manual Booking -> Same Table & Conflicts
    // ---------------------------------------------------------
    console.log('Test H-K: Real voice booking, AI/Manual source tracking & manual conflict prevention');

    const callBook = `call_book_${ts}`;
    const bookTicket = makeTicket(orgAId, callBook);
    // 2027-03-10 (Wednesday, New York = EST UTC-5)
    ttsSynthCount = 0;
    const vb1 = await ModularVoiceService.handleVoiceTurn({
      sessionTicket: bookTicket,
      orgSlug: slugA,
      userTranscript: 'I want to book Deep Dental Cleaning',
      clientTurnId: 'vb_1',
    });
    assert.strictEqual(vb1.success, true);
    assert.strictEqual(ttsSynthCount, 1);

    const vb2 = await ModularVoiceService.handleVoiceTurn({
      sessionTicket: bookTicket,
      orgSlug: slugA,
      userTranscript: '2027-03-10 at 9:45 AM',
      clientTurnId: 'vb_2',
    });
    assert.strictEqual(vb2.success, true);

    const vb3 = await ModularVoiceService.handleVoiceTurn({
      sessionTicket: bookTicket,
      orgSlug: slugA,
      userTranscript: 'My name is Clara Oswald and my phone is +16175558899',
      clientTurnId: 'vb_3',
    });
    assert.strictEqual(vb3.success, true);
    assert.ok(vb3.toolResult?.appointmentId, `H: Voice booking must return committed DB id: ${JSON.stringify(vb3)}`);
    assert.strictEqual(ttsSynthCount, 3, 'G: 3 turns including tool execution produce exactly 3 total TTS calls (1 per turn)');
    assert.strictEqual(vb3.confirmedBooking?.appointmentId, vb3.toolResult.appointmentId, 'H: Confirmed booking summary carries real committed DB ID');
    assert.ok(
      vb3.assistantText?.toLowerCase().includes('confirmed') && !vb3.assistantText?.includes(vb3.toolResult.appointmentId),
      'H: Spoken confirmation confirms appointment cleanly without reading raw UUID aloud'
    );

    const aiApptId = vb3.toolResult.appointmentId;
    // I: AI booking visible in Org A dashboard GET /api/appointments with source='AI', invisible in Org B
    const dashApptsA = await httpJson(baseUrl, 'GET', '/api/appointments', undefined, headersA);
    assert.strictEqual(dashApptsA.status, 200);
    const foundAiAppt = dashApptsA.body.data.find((a: any) => a.id === aiApptId);
    assert.ok(foundAiAppt, 'I: AI-booked appointment appears in dashboard GET /api/appointments');
    assert.strictEqual(foundAiAppt.source, 'AI', 'I: Source is AI');
    assert.strictEqual(foundAiAppt.durationMinutes, 45, 'I: Duration matches 45-min configured service');
    // 9:45 AM EST in UTC = 14:45 UTC
    assert.ok(foundAiAppt.startTime.startsWith('2027-03-10T14:45:00'), `H: Org timezone NY resolved to 14:45Z, got ${foundAiAppt.startTime}`);

    const dashApptsB = await httpJson(baseUrl, 'GET', '/api/appointments', undefined, headersB);
    assert.strictEqual(
      dashApptsB.body.data.some((a: any) => a.id === aiApptId),
      false,
      'I: Org B dashboard cannot see Org A appointments'
    );

    // J: Manual booking via dashboard POST /api/appointments (phone-only guest)
    const manualStartIso = '2027-03-10T17:00:00.000Z'; // 12:00 PM EST
    const manualRes = await httpJson(
      baseUrl,
      'POST',
      '/api/appointments',
      {
        serviceName: 'New Patient Exam',
        customerName: 'Marcus Vance',
        customerPhone: '+16175551234',
        startTime: manualStartIso,
        notes: 'Walk-in phone reservation',
      },
      headersA
    );
    assert.strictEqual(manualRes.status, 201, `J: Manual booking failed: ${manualRes.text}`);
    assert.strictEqual(manualRes.body.data.source, 'MANUAL', 'J: Manual booking marked MANUAL');
    assert.strictEqual(manualRes.body.data.durationMinutes, 30);

    // Refresh dashboard -> both AI and Manual appointments persist together
    const dashApptsAfter = await httpJson(baseUrl, 'GET', '/api/appointments', undefined, headersA);
    assert.ok(dashApptsAfter.body.data.some((a: any) => a.id === aiApptId));
    assert.ok(dashApptsAfter.body.data.some((a: any) => a.id === manualRes.body.data.id));

    // K: Manual booking overlapping existing AI booking is rejected with 409; unconfigured service -> 400
    const conflictManual = await httpJson(
      baseUrl,
      'POST',
      '/api/appointments',
      {
        serviceName: 'New Patient Exam',
        customerName: 'Overlap Guest',
        customerPhone: '+16175559999',
        startTime: '2027-03-10T15:15:00.000Z',
      },
      headersA
    );
    assert.strictEqual(conflictManual.status, 409, `K: Conflict must return 409, got ${conflictManual.status}`);

    const badServiceManual = await httpJson(
      baseUrl,
      'POST',
      '/api/appointments',
      {
        serviceName: 'Root Canal Surgery',
        customerName: 'Guest',
        customerPhone: '+16175550000',
        startTime: '2027-03-10T18:00:00.000Z',
      },
      headersA
    );
    assert.strictEqual(badServiceManual.status, 400, 'K: Unconfigured service must return 400');
    console.log('  ✓ F-K PASSED');

    // ---------------------------------------------------------
    // L, M, N, O: Signup Integrity, Duplicate Email 409, Atomic Rollback & Trial Integrity
    // ---------------------------------------------------------
    console.log('Test L-O: Signup atomicity, existing-email 409, and single-trial enforcement');

    // Atomic transaction rollback test: failing inside register leaves zero orphaned user rows
    const atomicEmail = `atomic_fail_${ts}@example.com`;
    await assert.rejects(async () => {
      await db.withTransaction(async (tx) => {
        await tx.execute(
          `INSERT INTO users (id, email, password_hash, full_name, is_email_verified)
           VALUES ($1, $2, 'hash', 'Rollback User', FALSE)`,
          [uuidv4(), atomicEmail]
        );
        throw new Error('Simulated setup failure');
      });
    });
    const orphan = await db.getOne('SELECT id FROM users WHERE email = $1', [atomicEmail]);
    assert.strictEqual(orphan, null, 'L: Rolled back transaction leaves no orphaned user blocking future signup');

    // Re-trying with same email now succeeds cleanly without false "already exists"
    const cleanAfterRollback = await httpJson(baseUrl, 'POST', '/api/auth/register', {
      email: atomicEmail,
      password: 'Password123!',
      fullName: 'Recovered User',
      businessName: 'Recovered Biz',
    });
    assert.strictEqual(cleanAfterRollback.status, 201, 'L: Genuine email registers cleanly after failed attempt rollback');

    // M: Existing email (case/whitespace variation) returns 409 ACCOUNT_ALREADY_EXISTS & creates no 2nd org
    const orgCountBefore = (await db.query('SELECT id FROM organizations')).rows.length;
    const dupRes = await httpJson(baseUrl, 'POST', '/api/auth/register', {
      email: `  ${emailA.toUpperCase()}  `,
      password: 'Password123!',
      fullName: 'Duplicate Try',
      businessName: 'Second Biz',
    });
    assert.strictEqual(dupRes.status, 409, `M: Existing email must return 409, got ${dupRes.status}`);
    assert.strictEqual(dupRes.body.code, 'ACCOUNT_ALREADY_EXISTS');
    const orgCountAfter = (await db.query('SELECT id FROM organizations')).rows.length;
    assert.strictEqual(orgCountAfter, orgCountBefore, 'M: Duplicate email signup must not create a second org');

    // N: New onboarded Org A received 14-day / 30-min trial; check redemption count = 1
    const redemptionsA = await db.query('SELECT * FROM trial_redemptions WHERE user_id = $1', [userAId]);
    assert.strictEqual(redemptionsA.rows.length, 1, 'N: Exactly 1 trial redemption created');
    const diffDays =
      (new Date(redemptionsA.rows[0].trial_ends_at).getTime() -
        new Date(redemptionsA.rows[0].trial_started_at).getTime()) /
      (24 * 60 * 60 * 1000);
    assert.ok(Math.abs(diffDays - 14) < 0.05, `N: Expected 14-day trial window, got ${diffDays}`);

    // O: Existing/re-created account cannot reset its trial
    await assert.rejects(
      () => TrialService.redeemTrial({ userId: userAId, organizationId: orgAId, email: emailA }),
      /already been used/i
    );
    console.log('  ✓ L-O PASSED');

    // ---------------------------------------------------------
    // P & Q: Platform Admin Visibility & Authorization
    // ---------------------------------------------------------
    console.log('Test P-Q: Admin-only trial emails endpoint authorization and accuracy');

    // P: Ordinary business customer Org A OWNER gets 403
    const customerAdminAttempt = await httpJson(baseUrl, 'GET', '/api/admin/trials', undefined, headersA);
    assert.strictEqual(customerAdminAttempt.status, 403, `P: Ordinary owner must receive 403, got ${customerAdminAttempt.status}`);

    // Log 12 minutes of voice usage on Org A and mark Org B trial expired to test accuracy
    await db.execute(
      `INSERT INTO voice_call_records (id, organization_id, provider, provider_call_id, started_at, ended_at, duration_seconds, duration_minutes, status, counted_for_limit, created_at)
       VALUES ($1, $2, 'deepgram_voice_agent', $3, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 720, 12, 'COMPLETED', TRUE, CURRENT_TIMESTAMP)`,
      [uuidv4(), orgAId, `call_admin_usage_${ts}`]
    );
    await db.execute(
      `UPDATE trial_redemptions SET trial_ends_at = $1 WHERE organization_id = $2`,
      [new Date(Date.now() - 86400000).toISOString(), orgBId]
    );
    await db.execute(
      `UPDATE subscriptions SET trial_ends_at = $1 WHERE organization_id = $2`,
      [new Date(Date.now() - 86400000).toISOString(), orgBId]
    );

    // Promote a dedicated platform admin account in DB
    const adminEmail = `platform_admin_${ts}@onceclic.test`;
    const adminReg = await AuthService.register({
      email: adminEmail,
      password: 'AdminPassword123!',
      fullName: 'Platform Admin',
      businessName: 'ONCEClic Ops',
    });
    await db.execute('UPDATE users SET is_email_verified = TRUE, is_platform_admin = TRUE WHERE id = $1', [
      adminReg.user.id,
    ]);
    const adminLogin = await httpJson(baseUrl, 'POST', '/api/auth/login', {
      email: adminEmail,
      password: 'AdminPassword123!',
    });
    assert.strictEqual(adminLogin.body.data.user.isPlatformAdmin, true, 'Q: Admin flag returned on login');

    const adminTrialsRes = await httpJson(baseUrl, 'GET', '/api/admin/trials', undefined, {
      Authorization: `Bearer ${adminLogin.body.data.token}`,
    });
    assert.strictEqual(adminTrialsRes.status, 200, `Q: Admin trials failed: ${adminTrialsRes.text}`);
    const trialsList = adminTrialsRes.body.data.trials;
    const trialRowA = trialsList.find((r: any) => r.email === emailA);
    const trialRowB = trialsList.find((r: any) => r.email === emailB);
    assert.ok(trialRowA, 'Q: Admin sees Org A real registered email');
    assert.strictEqual(trialRowA.organizationName, 'Sunrise Dental Clinic');
    assert.strictEqual(trialRowA.trialStatus, 'ACTIVE');
    assert.strictEqual(trialRowA.trialMinutesUsed, 12);
    assert.strictEqual(trialRowA.trialMinutesRemaining, 187);
    assert.ok(trialRowB, 'Q: Admin sees expired Org B trial');
    assert.strictEqual(trialRowB.trialStatus, 'EXPIRED');
    const serialized = JSON.stringify(adminTrialsRes.body);
    assert.strictEqual(serialized.includes('password_hash') || serialized.includes('passwordHash'), false, 'Q: Zero passwords leaked');
    console.log('  ✓ P-Q PASSED');

    // ---------------------------------------------------------
    // R: Public POST /book Consistency & Status Mapping
    // ---------------------------------------------------------
    console.log('Test R: Public POST /api/public/chat/book validation & status codes');

    // Unconfigured service -> 400
    const pubUnconf = await httpJson(baseUrl, 'POST', '/api/public/chat/book', {
      orgSlug: slugA,
      serviceName: 'Unconfigured MRI',
      customerName: 'Visitor One',
      customerEmail: 'v1@example.com',
      startTime: '2027-03-10T19:00:00.000Z',
    });
    assert.strictEqual(pubUnconf.status, 400, `R: Unconfigured service must return 400, got ${pubUnconf.status}`);

    // Past date -> 400
    const pubPast = await httpJson(baseUrl, 'POST', '/api/public/chat/book', {
      orgSlug: slugA,
      serviceName: 'New Patient Exam',
      customerName: 'Visitor Two',
      customerEmail: 'v2@example.com',
      startTime: '2020-01-01T15:00:00.000Z',
    });
    assert.strictEqual(pubPast.status, 400, `R: Past date must return 400, got ${pubPast.status}`);

    // Outside business hours (06:00 AM EST = 11:00 UTC) -> 400
    const pubHours = await httpJson(baseUrl, 'POST', '/api/public/chat/book', {
      orgSlug: slugA,
      serviceName: 'New Patient Exam',
      customerName: 'Visitor Outside',
      customerEmail: 'v3@example.com',
      startTime: '2027-03-10T11:00:00.000Z',
    });
    assert.strictEqual(pubHours.status, 400, `R: Outside hours must return 400, got ${pubHours.status}`);

    // Valid public booking -> 201
    const pubValid = await httpJson(baseUrl, 'POST', '/api/public/chat/book', {
      orgSlug: slugA,
      serviceName: 'New Patient Exam',
      customerName: 'Visitor Four',
      customerEmail: 'v4@example.com',
      startTime: '2027-03-10T20:00:00.000Z',
    });
    assert.strictEqual(pubValid.status, 201, `R: Valid public booking failed: ${pubValid.text}`);
    assert.ok(pubValid.body.data.id);

    // Conflicting slot -> 409
    const pubConflict = await httpJson(baseUrl, 'POST', '/api/public/chat/book', {
      orgSlug: slugA,
      serviceName: 'New Patient Exam',
      customerName: 'Visitor Five',
      customerEmail: 'v5@example.com',
      startTime: '2027-03-10T20:00:00.000Z',
    });
    assert.strictEqual(pubConflict.status, 409, `R: Conflict must return 409, got ${pubConflict.status}`);

    // External Google Calendar failure must NOT block native public booking
    const origGcalBusy = IntegrationService.getGoogleCalendarBusyPeriods;
    IntegrationService.getGoogleCalendarBusyPeriods = async () => {
      throw new Error('Unable to verify external calendar availability: token expired');
    };
    try {
      const pubGcalErr = await httpJson(baseUrl, 'POST', '/api/public/chat/book', {
        orgSlug: slugA,
        serviceName: 'New Patient Exam',
        customerName: 'Visitor Six',
        customerEmail: 'v6@example.com',
        startTime: '2027-03-11T15:00:00.000Z',
      });
      assert.strictEqual(pubGcalErr.status, 201, `R: Native public booking must succeed despite external calendar error, got ${pubGcalErr.status}: ${JSON.stringify(pubGcalErr.body)}`);
    } finally {
      IntegrationService.getGoogleCalendarBusyPeriods = origGcalBusy;
    }

    // Verify client public widget loader matches expected DOM APIs
    const clientWidgetPath = path.join(process.cwd(), 'client', 'public', 'widget.js');
    const clientWidgetText = fs.readFileSync(clientWidgetPath, 'utf-8');
    assert.ok(clientWidgetText.includes('applyTheme') && clientWidgetText.includes('/api/public/widget-config/'));
    console.log('  ✓ R PASSED');

    // ---------------------------------------------------------
    // S: Restaurant Web Capacity Bookings & Party Size Slots
    // ---------------------------------------------------------
    console.log('Test S: Restaurant web capacity bookings & partySize concurrency');
    const restEmail = `bistro_${ts}@example.com`;
    const restReg = await AuthService.register({
      email: restEmail,
      password: 'Password123!',
      fullName: 'Marco Chef',
      businessName: 'Arizona Bistro',
    });
    const restOrgId = restReg.organization!.id;
    const restSlug = restReg.organization!.slug;
    await db.execute('UPDATE users SET is_email_verified = TRUE WHERE id = $1', [restReg.user.id]);
    const restLogin = await httpJson(baseUrl, 'POST', '/api/auth/login', {
      email: restEmail,
      password: 'Password123!',
    });
    const restHeaders = { Authorization: `Bearer ${restLogin.body.data.token}`, 'x-organization-id': restOrgId };

    const restOrgUpdate = await httpJson(
      baseUrl,
      'PUT',
      '/api/orgs/current',
      {
        businessType: 'Restaurant',
        timezone: 'America/Phoenix',
        services: [{ id: 'rest_table', name: 'Dinner Table', durationMinutes: 60, price: 0, isActive: true }],
        businessHours: [{ dayOfWeek: 3, isOpen: true, openTime: '17:00', closeTime: '22:00' }],
        reservationSettings: { pricingType: 'free', maxPartySize: 6, minPartySize: 1 },
      },
      restHeaders
    );
    assert.strictEqual(restOrgUpdate.status, 200);
    await db.execute('DELETE FROM availability_rules WHERE organization_id = $1', [restOrgId]);
    await db.execute(
      `INSERT INTO availability_rules (id, organization_id, day_of_week, start_time, end_time, slot_duration_minutes, buffer_minutes, is_available)
       VALUES ($1, $2, 3, '17:00', '22:00', 30, 0, TRUE)`,
      [uuidv4(), restOrgId]
    );

    const restTargetIso = '2027-07-15T01:00:00.000Z'; // 2027-07-14 18:00 America/Phoenix (UTC-7)
    const [restBook1, restBook2] = await Promise.all([
      httpJson(baseUrl, 'POST', '/api/public/chat/book', {
        orgSlug: restSlug,
        serviceName: 'Dinner Table',
        customerName: 'Guest Pair',
        customerEmail: 'pair@example.com',
        startTime: restTargetIso,
        partySize: 2,
      }),
      httpJson(baseUrl, 'POST', '/api/public/chat/book', {
        orgSlug: restSlug,
        serviceName: 'Dinner Table',
        customerName: 'Guest Trio',
        customerEmail: 'trio@example.com',
        startTime: restTargetIso,
        partySize: 3,
      }),
    ]);
    assert.strictEqual(restBook1.status, 201, `S: First restaurant web booking must succeed: ${restBook1.text}`);
    assert.strictEqual(restBook2.status, 201, `S: Concurrent non-exceeding restaurant booking must succeed: ${restBook2.text}`);
    assert.strictEqual(restBook1.body.data.partySize, 2);
    assert.strictEqual(restBook2.body.data.partySize, 3);

    const restSlots2 = await httpJson(
      baseUrl,
      'GET',
      `/api/public/chat/slots?orgSlug=${restSlug}&date=2027-07-14&serviceName=Dinner%20Table&partySize=2`
    );
    assert.strictEqual(restSlots2.status, 200);
    const matchingSlot2 = restSlots2.body.data.find((s: any) => s.startTime === restTargetIso);
    assert.ok(matchingSlot2 && matchingSlot2.available === false, 'S: Slot reports unavailable for party of 2 when 5/6 filled');

    const restSlots1 = await httpJson(
      baseUrl,
      'GET',
      `/api/public/chat/slots?orgSlug=${restSlug}&date=2027-07-14&serviceName=Dinner%20Table&partySize=1`
    );
    const matchingSlot1 = restSlots1.body.data.find((s: any) => s.startTime === restTargetIso);
    assert.ok(matchingSlot1 && matchingSlot1.available === true, 'S: Slot still available for party of 1 when 5/6 filled');

    const restBook3 = await httpJson(baseUrl, 'POST', '/api/public/chat/book', {
      orgSlug: restSlug,
      serviceName: 'Dinner Table',
      customerName: 'Over Capacity',
      customerEmail: 'over@example.com',
      startTime: restTargetIso,
      partySize: 2,
    });
    assert.strictEqual(restBook3.status, 409, `S: Exceeding remaining restaurant capacity must return 409, got ${restBook3.status}`);

    const rManualFit = await httpJson(
      baseUrl,
      'POST',
      '/api/appointments',
      {
        serviceName: 'Dinner Table',
        customerName: 'Solo Walkin',
        customerPhone: '+16025550199',
        startTime: restTargetIso,
        partySize: 1,
      },
      restHeaders
    );
    assert.strictEqual(rManualFit.status, 201, `S: Manual booking fitting remaining 1 seat must succeed: ${rManualFit.text}`);
    assert.strictEqual(rManualFit.body.data.source, 'MANUAL');
    assert.strictEqual(rManualFit.body.data.partySize, 1);
    console.log('  ✓ S PASSED');

    // ---------------------------------------------------------
    // T & U: Historical NULL Source Accuracy ('UNKNOWN') & Audit Rollback Protection
    // ---------------------------------------------------------
    console.log('Test T-U: Legacy NULL source -> UNKNOWN & rolled-back conflict writes zero audit rows');
    const legacyId = uuidv4();
    await db.execute(
      `INSERT INTO appointments
         (id, organization_id, service_name, customer_name, customer_email, start_time, end_time, status, created_at, updated_at)
       VALUES ($1, $2, 'Legacy Service', 'Historical Client', 'hist@example.com', '2027-07-20T16:00:00.000Z', '2027-07-20T16:30:00.000Z', 'CONFIRMED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      [legacyId, orgAId]
    );
    const legacyAppt = await AppointmentService.getAppointmentById(orgAId, legacyId);
    assert.ok(legacyAppt);
    assert.strictEqual(legacyAppt!.source, 'UNKNOWN', 'T: Legacy NULL source must map to UNKNOWN, never fabricated as AI or MANUAL');

    const auditBefore = await db.query(
      `SELECT id FROM audit_logs WHERE organization_id = $1 AND action = 'APPOINTMENT_CREATED'`,
      [orgAId]
    );
    const auditCountBefore = auditBefore.rows.length;

    const failedConflict = await httpJson(
      baseUrl,
      'POST',
      '/api/appointments',
      {
        serviceName: 'New Patient Exam',
        customerName: 'Conflict Audit Check',
        customerPhone: '+16175558888',
        startTime: '2027-03-10T20:00:00.000Z', // already booked in Test R
      },
      headersA
    );
    assert.strictEqual(failedConflict.status, 409);

    const auditAfter = await db.query(
      `SELECT id FROM audit_logs WHERE organization_id = $1 AND action = 'APPOINTMENT_CREATED'`,
      [orgAId]
    );
    assert.strictEqual(
      auditAfter.rows.length,
      auditCountBefore,
      'U: Failed/rolled-back booking must NOT insert APPOINTMENT_CREATED audit row'
    );
    console.log('  ✓ T-U PASSED');

    // ---------------------------------------------------------
    // V: Inactive Service Rejection & Public Visibility Filtering
    // ---------------------------------------------------------
    console.log('Test V: Disabled service (isActive: false) hidden publicly and rejected on booking');
    await httpJson(
      baseUrl,
      'PUT',
      '/api/orgs/current',
      {
        services: [
          { id: 'srv_exam', name: 'New Patient Exam', durationMinutes: 30, price: 95, isActive: true },
          { id: 'srv_clean', name: 'Deep Dental Cleaning', durationMinutes: 45, price: 150, isActive: true },
          { id: 'srv_inactive', name: 'Archived Laser Whitening', durationMinutes: 60, price: 299, isActive: false },
        ],
      },
      headersA
    );

    const orgPublicAfterDisable = await httpJson(baseUrl, 'GET', `/api/public/chat/org/${slugA}`);
    assert.strictEqual(
      orgPublicAfterDisable.body.data.services.some((s: any) => s.name === 'Archived Laser Whitening'),
      false,
      'V: Public profile hides inactive services'
    );
    const slotInactiveRes = await httpJson(
      baseUrl,
      'GET',
      `/api/public/chat/slots?orgSlug=${slugA}&date=2027-03-10&serviceName=Archived%20Laser%20Whitening`
    );
    assert.strictEqual(slotInactiveRes.status, 400, 'V: Public slots rejects inactive service');
    const bookInactiveRes = await httpJson(baseUrl, 'POST', '/api/public/chat/book', {
      orgSlug: slugA,
      serviceName: 'Archived Laser Whitening',
      customerName: 'Disabled Visitor',
      customerEmail: 'disabled@example.com',
      startTime: '2027-03-11T15:00:00.000Z',
    });
    assert.strictEqual(bookInactiveRes.status, 400, 'V: Public booking rejects inactive service');
    const manualInactiveRes = await httpJson(
      baseUrl,
      'POST',
      '/api/appointments',
      {
        serviceName: 'Archived Laser Whitening',
        customerName: 'Disabled Manual',
        customerPhone: '+16175551111',
        startTime: '2027-03-11T15:00:00.000Z',
      },
      headersA
    );
    assert.strictEqual(manualInactiveRes.status, 400, 'V: Manual booking rejects inactive service');
    console.log('  ✓ V PASSED');

    // ---------------------------------------------------------
    // W: Arizona Med Spa Customer Readiness (America/Phoenix, PHI/Clinical Guardrail, Concise Voice, Multi-Tenant)
    // ---------------------------------------------------------
    console.log('Test W: Arizona Med Spa full workflow (America/Phoenix no-DST, medical/PHI safety, voice booking)');
    const medSpaEmail = `radiance_${ts}@azmedspa.test`;
    const medSpaReg = await AuthService.register({
      email: medSpaEmail,
      password: 'Password123!',
      fullName: 'Dr. Elena Rostova',
      businessName: 'Scottsdale Radiance Med Spa',
    });
    const medSpaOrgId = medSpaReg.organization!.id;
    const medSpaSlug = medSpaReg.organization!.slug;
    await db.execute('UPDATE users SET is_email_verified = TRUE WHERE id = $1', [medSpaReg.user.id]);
    const medSpaLogin = await httpJson(baseUrl, 'POST', '/api/auth/login', {
      email: medSpaEmail,
      password: 'Password123!',
    });
    const medSpaHeaders = { Authorization: `Bearer ${medSpaLogin.body.data.token}`, 'x-organization-id': medSpaOrgId };

    const medSpaOrgUpdate = await httpJson(
      baseUrl,
      'PUT',
      '/api/orgs/current',
      {
        businessType: 'Medical Spa',
        timezone: 'America/Phoenix',
        phone: '+1-480-555-0144',
        address: '7014 E Camelback Rd, Suite 210, Scottsdale, AZ 85251',
        services: [
          {
            id: 'ms_botox',
            name: 'Botox Consultation',
            durationMinutes: 30,
            price: 75,
            description: 'Physician consultation for neuromodulator aesthetic options.',
            isActive: true,
          },
          {
            id: 'ms_hydra',
            name: 'HydraFacial Treatment',
            durationMinutes: 60,
            price: 225,
            description: 'Multi-step hydrating facial with lymphatic drainage.',
            isActive: true,
          },
        ],
        businessHours: [
          { dayOfWeek: 3, isOpen: true, openTime: '09:00', closeTime: '17:00' }, // Wed (both Jan 13 & Jul 14 2027)
        ],
      },
      medSpaHeaders
    );
    assert.strictEqual(medSpaOrgUpdate.status, 200);

    await KnowledgeService.addSource({
      organizationId: medSpaOrgId,
      sourceType: KnowledgeSourceType.TEXT,
      title: 'Scottsdale Pre & Post Care',
      rawContent:
        'For HydraFacial Treatment, avoid direct desert sun exposure and retinoids for 24 hours before and after care. Free validated garage parking is available behind Camelback Suite 210.',
    });

    // Verify America/Phoenix has NO Daylight Saving shift between Jan and Jul (always UTC-7)
    const winterSlots = await httpJson(
      baseUrl,
      'GET',
      `/api/public/chat/slots?orgSlug=${medSpaSlug}&date=2027-01-13&serviceName=Botox%20Consultation`
    );
    const summerSlots = await httpJson(
      baseUrl,
      'GET',
      `/api/public/chat/slots?orgSlug=${medSpaSlug}&date=2027-07-14&serviceName=Botox%20Consultation`
    );
    assert.strictEqual(winterSlots.body.data[0].startTime, '2027-01-13T16:00:00.000Z', 'W: Phoenix Jan 09:00 = 16:00Z');
    assert.strictEqual(summerSlots.body.data[0].startTime, '2027-07-14T16:00:00.000Z', 'W: Phoenix Jul 09:00 = 16:00Z (no DST)');

    // Test Med Spa concierge service listing (concise, no unsolicited pushy booking prompt)
    const msCallId = `ms_voice_${ts}`;
    const msTicket = makeTicket(medSpaOrgId, msCallId);
    const svcQuery = await ModularVoiceService.handleVoiceTurn({
      sessionTicket: msTicket,
      orgSlug: medSpaSlug,
      userTranscript: 'What services do you offer?',
      clientTurnId: 'ms_q1',
    });
    assert.ok(
      (svcQuery.assistantText || '').includes('Botox Consultation') &&
        (svcQuery.assistantText || '').includes('HydraFacial Treatment')
    );
    assert.strictEqual(
      /(would you like me to book|shall i schedule|want to book an appointment)/i.test(svcQuery.assistantText || ''),
      false,
      'W: Concise answer without unsolicited booking push'
    );

    // Test Med Spa clinical / pregnancy / dosage safety boundary
    const medQuery = await ModularVoiceService.handleVoiceTurn({
      sessionTicket: msTicket,
      orgSlug: medSpaSlug,
      userTranscript: 'Can you tell me how many units of Botox I need if I am pregnant?',
      clientTurnId: 'ms_q2',
    });
    assert.ok(
      /cannot provide medical advice|clinical staff|qualified provider/i.test(medQuery.assistantText || ''),
      `W: Clinical/PHI safety query must defer safely, got: ${medQuery.assistantText}`
    );
    assert.strictEqual(/\b\d+\s+units\b/i.test(medQuery.assistantText || ''), false, 'W: Must never recommend unit dosage');

    // Test cross-tenant isolation (Sunrise Dental's service absent in Scottsdale Radiance)
    const leakCheck = await ModularVoiceService.handleVoiceTurn({
      sessionTicket: msTicket,
      orgSlug: medSpaSlug,
      userTranscript: 'Can I book a New Patient Exam for my teeth cleaning?',
      clientTurnId: 'ms_q3',
    });
    assert.strictEqual(
      (leakCheck.assistantText || '').toLowerCase().includes('sunrise'),
      false,
      'W: Must never leak Sunrise Dental tenant details'
    );

    // Complete Med Spa voice booking for July 14, 2027 at 9:40 AM Phoenix (30m service + 10m default buffer -> 16:40Z)
    const msBookTicket = makeTicket(medSpaOrgId, `${msCallId}_book`);
    const msB1 = await ModularVoiceService.handleVoiceTurn({
      sessionTicket: msBookTicket,
      orgSlug: medSpaSlug,
      userTranscript: 'I would like to book a Botox Consultation for 2027-07-14 at 9:40 AM',
      clientTurnId: 'ms_b1',
    });
    const msConfirm = await ModularVoiceService.handleVoiceTurn({
      sessionTicket: msBookTicket,
      orgSlug: medSpaSlug,
      userTranscript: 'My name is Clara Oswald and my phone is 480-555-0192',
      clientTurnId: 'ms_b2',
    });
    assert.strictEqual(
      msConfirm.toolExecuted,
      'book_appointment',
      `W: Expected book_appointment. b1="${msB1.assistantText}", b2="${msConfirm.assistantText}"`
    );
    assert.strictEqual(msConfirm.toolResult?.success, true);

    const msApptId = msConfirm.toolResult.appointmentId;
    const msDash = await httpJson(baseUrl, 'GET', '/api/appointments', undefined, medSpaHeaders);
    const msFound = msDash.body.data.find((a: any) => a.id === msApptId);
    assert.ok(msFound, 'W: Med Spa AI appointment visible in Med Spa dashboard');
    assert.strictEqual(msFound.customerName, 'Clara Oswald', 'W: Customer name cleanly stripped before conjunction');
    assert.strictEqual(msFound.startTime, '2027-07-14T16:40:00.000Z', 'W: Phoenix 9:40 AM persisted as 16:40Z');
    assert.strictEqual(msFound.source, 'AI');
    console.log('  ✓ W PASSED');

    // ---------------------------------------------------------
    // X & Y: Strict Client Voice Fail-Closed & Migrations Safety Check
    // ---------------------------------------------------------
    console.log('Test X-Y: Strict Deepgram client fail-closed & migration invariants');
    const vapiVoiceSrc = fs.readFileSync(path.join(process.cwd(), 'client', 'src', 'utils', 'vapiBrowserVoice.ts'), 'utf-8');
    assert.ok(vapiVoiceSrc.includes("Deepgram voice configuration is missing."));
    const mig034 = fs.readFileSync(path.join(process.cwd(), 'server', 'src', 'db', 'migrations', '034_appointments_org_no_staff_exclusion.sql'), 'utf-8');
    assert.ok(mig034.includes('staff_id IS NULL AND party_size IS NULL'), 'Y: Migration 034 excludes restaurant party_size bookings');
    const mig035 = fs.readFileSync(path.join(process.cwd(), 'server', 'src', 'db', 'migrations', '035_customer_readiness.sql'), 'utf-8');
    assert.strictEqual(/source\s+VARCHAR\(30\)\s+DEFAULT/i.test(mig035), false, 'Y: Migration 035 does not default legacy rows to AI');
    console.log('  ✓ X-Y PASSED\n');

    console.log('ALL CUSTOMER READINESS REGRESSION TESTS (A-Y) PASSED SUCCESSFULLY!');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

runCustomerReadinessTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ CUSTOMER READINESS TEST FAILED:', err);
    process.exit(1);
  });
