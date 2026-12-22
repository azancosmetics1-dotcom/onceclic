process.env.USE_EMBEDDED_DB = 'true';
process.env.NODE_ENV = 'test';
process.env.AI_PROVIDER = 'mock';

import assert from 'node:assert';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import app from '../server/src/index';
import { config } from '../server/src/config';
import { db } from '../server/src/db';
import { AppointmentService } from '../server/src/services/AppointmentService';
import { SalonService } from '../server/src/services/SalonService';
import { IntegrationService } from '../server/src/services/IntegrationService';
import { VoiceService } from '../server/src/services/voice/VoiceService';
import { DeepgramVoiceAgentService } from '../server/src/services/voice/DeepgramVoiceAgentService';
import { ModularVoiceService } from '../server/src/services/voice/ModularVoiceService';
import { AppointmentStatus } from '@onceclic/shared';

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
  } catch {}
  return { status: res.status, body: parsed, text };
}

export async function runNativeCalendarTests(): Promise<void> {
  console.log('\n=== Running Native Calendar End-to-End Verification Tests (Phases 1–5) ===');
  await db.runMigrations();

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;
  const ts = Date.now();

  try {
    // =========================================================================
    // A. New Organization Automatic Calendar Initialization & Onboarding
    // =========================================================================
    console.log('Test A: Signup & onboarding initialize 7-day rules, timezone, and synced hours without Google');
    const emailA = `native_a_${ts}@clinic.example.com`;
    const regA = await httpJson(baseUrl, 'POST', '/api/auth/register', {
      email: emailA,
      password: 'Password123!',
      fullName: 'Dr. Nina Patel',
      businessName: 'Oakridge Dental',
      timezone: 'America/New_York',
    });
    assert.strictEqual(regA.status, 201, `Signup failed: ${regA.text}`);
    const orgAId = regA.body.data.organization.id as string;
    const slugA = regA.body.data.organization.slug as string;
    assert.strictEqual(regA.body.data.organization.timezone, 'America/New_York');

    await httpJson(baseUrl, 'POST', '/api/auth/verify-email', {
      token: regA.body.data.verificationToken,
    });
    const loginA = await httpJson(baseUrl, 'POST', '/api/auth/login', {
      email: emailA,
      password: 'Password123!',
    });
    const tokenA = loginA.body.data.token as string;
    const headersA = { Authorization: `Bearer ${tokenA}`, 'x-organization-id': orgAId };

    // Immediately verify all 7 days exist on signup (0 & 6 closed, 1..5 open 09:00-17:00)
    const initialRulesRes = await httpJson(baseUrl, 'GET', '/api/appointments/rules', undefined, headersA);
    assert.strictEqual(initialRulesRes.status, 200);
    const initialRules = initialRulesRes.body.data as any[];
    assert.strictEqual(initialRules.length, 7, 'New organization must automatically have all 7 weekday rules');
    assert.strictEqual(initialRules.find((r) => r.dayOfWeek === 0)?.isAvailable, false, 'Sunday closed by default');
    assert.strictEqual(initialRules.find((r) => r.dayOfWeek === 6)?.isAvailable, false, 'Saturday closed by default');
    assert.strictEqual(initialRules.find((r) => r.dayOfWeek === 1)?.isAvailable, true, 'Monday open by default');

    // Complete onboarding with clinic Mon-Sat hours + custom timezone
    const onboardA = await httpJson(
      baseUrl,
      'POST',
      '/api/orgs/onboarding',
      {
        industry: 'Clinic',
        businessName: 'Oakridge Dental',
        address: '200 Beacon St, Boston, MA',
        timezone: 'America/New_York',
        openingHoursStr: 'Monday to Saturday, 10:00 AM - 6:00 PM',
        businessKnowledge:
          'Oakridge Dental provides comprehensive dental cleanings, exams, and whitening. Free parking on site.',
        services: [
          { id: 'srv_oak_clean', name: 'Dental Cleaning', price: 110, durationMinutes: 30 },
          { id: 'srv_oak_exam', name: 'Comprehensive Exam', price: 95, durationMinutes: 45 },
        ],
      },
      headersA
    );
    assert.strictEqual(onboardA.status, 200, `Onboarding failed: ${onboardA.text}`);

    // Confirm Saturday is now open 10:00-18:00 and Sunday closed across both rules & business_settings
    const rulesAfterOnboard = await httpJson(baseUrl, 'GET', '/api/appointments/rules', undefined, headersA);
    const satRule = rulesAfterOnboard.body.data.find((r: any) => r.dayOfWeek === 6);
    const sunRule = rulesAfterOnboard.body.data.find((r: any) => r.dayOfWeek === 0);
    assert.strictEqual(satRule?.isAvailable, true, 'Saturday must be open from onboarding hours');
    assert.strictEqual(satRule?.startTime, '10:00');
    assert.strictEqual(satRule?.endTime, '18:00');
    assert.strictEqual(sunRule?.isAvailable, false, 'Sunday must remain closed from onboarding hours');

    const orgSettingsAfter = await httpJson(baseUrl, 'GET', '/api/orgs/current', undefined, headersA);
    const bhSat = orgSettingsAfter.body.data.settings.businessHours.find((h: any) => h.dayOfWeek === 6);
    const bhSun = orgSettingsAfter.body.data.settings.businessHours.find((h: any) => h.dayOfWeek === 0);
    assert.strictEqual(bhSat?.isClosed, false);
    assert.strictEqual(bhSun?.isClosed, true);

    // Salon onboarding with Tuesday-Sunday hours + salon_services ID alignment
    const emailSalon = `native_salon_${ts}@salon.example.com`;
    const regSalon = await httpJson(baseUrl, 'POST', '/api/auth/register', {
      email: emailSalon,
      password: 'Password123!',
      fullName: 'Marco Silva',
      businessName: 'Studio Verde Salon',
      timezone: 'America/Phoenix',
    });
    assert.strictEqual(regSalon.status, 201);
    const salonOrgId = regSalon.body.data.organization.id as string;
    await httpJson(baseUrl, 'POST', '/api/auth/verify-email', { token: regSalon.body.data.verificationToken });
    const loginSalon = await httpJson(baseUrl, 'POST', '/api/auth/login', { email: emailSalon, password: 'Password123!' });
    const headersSalon = { Authorization: `Bearer ${loginSalon.body.data.token}`, 'x-organization-id': salonOrgId };

    const onboardSalon = await httpJson(
      baseUrl,
      'POST',
      '/api/orgs/onboarding',
      {
        industry: 'Salon',
        businessName: 'Studio Verde Salon',
        timezone: 'America/Phoenix',
        openingHoursStr: 'Tuesday to Sunday from 10 AM to 8 PM',
        businessKnowledge: 'Studio Verde Salon specializes in haircuts, balayage, and organic keratin treatments.',
        services: [{ id: 'srv_verde_cut', name: 'Signature Haircut', price: 75, durationMinutes: 45 }],
      },
      headersSalon
    );
    assert.strictEqual(onboardSalon.status, 200);
    const salonServices = await SalonService.listServices(salonOrgId);
    assert.ok(salonServices.some((s) => s.id === 'srv_verde_cut' && s.durationMinutes === 45), 'Salon onboarding syncs service ID into salon_services');
    const salonRulesRes = await httpJson(baseUrl, 'GET', '/api/appointments/rules', undefined, headersSalon);
    assert.strictEqual(salonRulesRes.body.data.find((r: any) => r.dayOfWeek === 1)?.isAvailable, false, 'Salon Monday closed');
    assert.strictEqual(salonRulesRes.body.data.find((r: any) => r.dayOfWeek === 0)?.isAvailable, true, 'Salon Sunday open');
    console.log('  ✓ PASS Test A');

    // =========================================================================
    // B. Availability, Fail-Closed Missing Rules, DST & Non-DST Timezones
    // =========================================================================
    console.log('Test B: Fail-closed missing rules, closed weekend, DST/non-DST timezones, past rejection & duration enforcement');
    // Sunday 2027-02-07 is closed on Oakridge Dental
    const sunSlots = await httpJson(
      baseUrl,
      'GET',
      '/api/appointments/slots?date=2027-02-07&serviceName=Dental%20Cleaning',
      undefined,
      headersA
    );
    assert.strictEqual(sunSlots.status, 200);
    assert.strictEqual(sunSlots.body.data.length, 0, 'Closed Sunday must return 0 slots');

    const closedSunBook = await httpJson(
      baseUrl,
      'POST',
      '/api/appointments',
      {
        serviceId: 'srv_oak_clean',
        serviceName: 'Dental Cleaning',
        customerName: 'Sunday Tester',
        customerEmail: 'sun@example.com',
        startTime: '2027-02-07T16:00:00.000Z',
      },
      headersA
    );
    assert.strictEqual(closedSunBook.status, 400, 'Closed Sunday booking must fail with 400');

    // Delete Wednesday rule temporarily -> missing rule must FAIL CLOSED!
    await db.execute('DELETE FROM availability_rules WHERE organization_id = $1 AND day_of_week = 3', [orgAId]);
    const missingWedSlots = await httpJson(
      baseUrl,
      'GET',
      '/api/appointments/slots?date=2027-02-03&serviceName=Dental%20Cleaning',
      undefined,
      headersA
    );
    assert.strictEqual(missingWedSlots.body.data.length, 0, 'Missing Wednesday rule must return 0 slots');
    const missingWedBook = await httpJson(
      baseUrl,
      'POST',
      '/api/appointments',
      {
        serviceId: 'srv_oak_clean',
        serviceName: 'Dental Cleaning',
        customerName: 'Missing Rule Tester',
        customerEmail: 'wed@example.com',
        startTime: '2027-02-03T16:00:00.000Z',
      },
      headersA
    );
    assert.strictEqual(missingWedBook.status, 400, 'Missing Wednesday rule must fail closed on direct booking');

    // Restore Wednesday via PUT /api/orgs/current (also validates businessHours -> availability_rules sync)
    const syncOrgHours = await httpJson(
      baseUrl,
      'PUT',
      '/api/orgs/current',
      {
        businessHours: [{ dayOfWeek: 3, openTime: '10:00', closeTime: '18:00', isOpen: true }],
      },
      headersA
    );
    assert.strictEqual(syncOrgHours.status, 200);

    // DST check: America/New_York winter (EST = UTC-5 -> 10:00 local = 15:00Z) vs summer (EDT = UTC-4 -> 10:00 local = 14:00Z)
    const winterSlots = await AppointmentService.getAvailableSlots(orgAId, '2027-02-02', 30);
    assert.strictEqual(winterSlots[0].startTime, '2027-02-02T15:00:00.000Z', 'NY Winter EST 10:00 AM = 15:00Z');
    const summerSlots = await AppointmentService.getAvailableSlots(orgAId, '2027-07-06', 30);
    assert.strictEqual(summerSlots[0].startTime, '2027-07-06T14:00:00.000Z', 'NY Summer EDT 10:00 AM = 14:00Z');

    // Non-DST Phoenix (always UTC-7 -> 10:00 local = 17:00Z in both Feb & July)
    const phxWinter = await AppointmentService.getAvailableSlots(salonOrgId, '2027-02-02', 45);
    const phxSummer = await AppointmentService.getAvailableSlots(salonOrgId, '2027-07-06', 45);
    assert.strictEqual(phxWinter[0].startTime, '2027-02-02T17:00:00.000Z', 'Phoenix Winter 10:00 AM = 17:00Z');
    assert.strictEqual(phxSummer[0].startTime, '2027-07-06T17:00:00.000Z', 'Phoenix Summer 10:00 AM = 17:00Z');

    // Past date rejection
    const pastBook = await httpJson(
      baseUrl,
      'POST',
      '/api/appointments',
      {
        serviceId: 'srv_oak_clean',
        serviceName: 'Dental Cleaning',
        customerName: 'Past Tester',
        customerEmail: 'past@example.com',
        startTime: '2023-05-01T15:00:00.000Z',
      },
      headersA
    );
    assert.strictEqual(pastBook.status, 400, 'Past booking must reject with 400');

    // Client-tampered duration is ignored when configured service duration exists (Exam = 45m, not 15m)
    const examBook = await httpJson(
      baseUrl,
      'POST',
      '/api/appointments',
      {
        serviceId: 'srv_oak_exam',
        serviceName: 'Comprehensive Exam',
        customerName: 'Duration Check',
        customerEmail: 'dur@example.com',
        startTime: '2027-02-02T15:00:00.000Z',
        endTime: '2027-02-02T15:15:00.000Z', // tampered 15m
      },
      headersA
    );
    assert.strictEqual(examBook.status, 201);
    assert.strictEqual(examBook.body.data.durationMinutes, 45, 'Server must enforce 45m configured service duration');
    console.log('  ✓ PASS Test B');

    // =========================================================================
    // C. Luna Voice + Public + Dashboard Native Flow & listAppointments Date Filter
    // =========================================================================
    console.log('Test C: Luna voice booking without Google Calendar + public/dashboard shared scheduling + listAppointments date filter');
    await db.execute(
      `UPDATE subscriptions
       SET plan_tier = 'STARTER', status = 'ACTIVE', included_voice_minutes = 199, updated_at = CURRENT_TIMESTAMP
       WHERE organization_id = $1`,
      [orgAId]
    );
    const sess = await DeepgramVoiceAgentService.createSessionTicket({ organizationId: orgAId });
    assert.ok(sess.sessionTicket, 'Session ticket must be created without Google Calendar');

    const v1 = await ModularVoiceService.handleVoiceTurn({
      sessionTicket: sess.sessionTicket!,
      userTranscript: 'I want to book Dental Cleaning on February 4, 2027',
      clientTurnId: 'native_v1',
    });
    assert.strictEqual(v1.success, true);

    const v2Slot = await ModularVoiceService.handleVoiceTurn({
      sessionTicket: sess.sessionTicket!,
      userTranscript: '10:40 AM please',
      clientTurnId: 'native_v2_slot',
    });
    assert.strictEqual(v2Slot.success, true);

    const v2 = await ModularVoiceService.handleVoiceTurn({
      sessionTicket: sess.sessionTicket!,
      userTranscript: 'My name is Clara Bennett and my email is clara@example.com',
      clientTurnId: 'native_v2',
    });
    assert.strictEqual(v2.success, true);
    assert.strictEqual(v2.toolExecuted, 'book_appointment', `Expected Luna book_appointment, got ${v2.toolExecuted}: ${v2.assistantText}`);
    assert.ok(v2.toolResult?.appointmentId, 'Luna returned persisted appointmentId');

    // Verify Luna's booking appears immediately via Dashboard GET /api/appointments with startDate/endDate filters
    const filteredFeb4 = await httpJson(
      baseUrl,
      'GET',
      '/api/appointments?startDate=2027-02-04&endDate=2027-02-04',
      undefined,
      headersA
    );
    assert.strictEqual(filteredFeb4.status, 200);
    assert.ok(
      filteredFeb4.body.data.some((a: any) => a.id === v2.toolResult.appointmentId && a.source === 'AI'),
      'Dashboard filtered list for 2027-02-04 must include Luna booking'
    );
    assert.ok(
      !filteredFeb4.body.data.some((a: any) => a.id === examBook.body.data.id),
      'Dashboard filter for 2027-02-04 must exclude 2027-02-02 appointment'
    );

    // Public booking page books another slot and then dashboard reschedules & cancels cleanly
    const pubBook = await httpJson(baseUrl, 'POST', '/api/public/chat/book', {
      orgSlug: slugA,
      serviceId: 'srv_oak_clean',
      serviceName: 'Dental Cleaning',
      customerName: 'Derek Public',
      customerEmail: 'derek@example.com',
      startTime: '2027-02-05T15:00:00.000Z',
    });
    assert.strictEqual(pubBook.status, 201, `Public booking failed: ${pubBook.text}`);
    const pubApptId = pubBook.body.data.id as string;

    const resched = await httpJson(
      baseUrl,
      'PATCH',
      `/api/appointments/${pubApptId}/reschedule`,
      { startTime: '2027-02-05T18:00:00.000Z' },
      headersA
    );
    assert.strictEqual(resched.status, 200);
    assert.strictEqual(new Date(resched.body.data.startTime).toISOString(), '2027-02-05T18:00:00.000Z');

    const canceled = await httpJson(baseUrl, 'POST', `/api/appointments/${pubApptId}/cancel`, {}, headersA);
    assert.strictEqual(canceled.status, 200);
    assert.strictEqual(canceled.body.data.status, AppointmentStatus.CANCELED);
    console.log('  ✓ PASS Test C');

    // =========================================================================
    // D. Double Booking, Buffer Overlap Enforcement, Staff Parallelism & Restaurant Capacity
    // =========================================================================
    console.log('Test D: Concurrent unassigned/staff double-booking, buffer overlap, & voice restaurant guard');
    // Unassigned concurrent race via HTTP POST /api/appointments -> 1x 201, 1x 409
    const [race1, race2] = await Promise.all([
      httpJson(
        baseUrl,
        'POST',
        '/api/appointments',
        {
          serviceId: 'srv_oak_clean',
          serviceName: 'Dental Cleaning',
          customerName: 'Race One',
          customerEmail: 'r1@example.com',
          startTime: '2027-02-06T16:00:00.000Z',
        },
        headersA
      ),
      httpJson(
        baseUrl,
        'POST',
        '/api/appointments',
        {
          serviceId: 'srv_oak_clean',
          serviceName: 'Dental Cleaning',
          customerName: 'Race Two',
          customerEmail: 'r2@example.com',
          startTime: '2027-02-06T16:00:00.000Z',
        },
        headersA
      ),
    ]);
    const raceStatuses = [race1.status, race2.status].sort();
    assert.deepStrictEqual(raceStatuses, [201, 409], `Expected [201, 409] for concurrent same slot, got ${raceStatuses}`);

    // Buffer overlap test: rules have bufferMinutes=10 by default; 16:00-16:30 booked above -> 16:35-17:05 MUST be rejected (409), 16:40-17:10 allowed!
    const bufferViolation = await httpJson(
      baseUrl,
      'POST',
      '/api/appointments',
      {
        serviceId: 'srv_oak_clean',
        serviceName: 'Dental Cleaning',
        customerName: 'Buffer Intruder',
        customerEmail: 'buf@example.com',
        startTime: '2027-02-06T16:35:00.000Z',
      },
      headersA
    );
    assert.strictEqual(bufferViolation.status, 409, 'Booking inside 10-min buffer must be rejected with 409');

    const postBufferOk = await httpJson(
      baseUrl,
      'POST',
      '/api/appointments',
      {
        serviceId: 'srv_oak_clean',
        serviceName: 'Dental Cleaning',
        customerName: 'Buffer Respecter',
        customerEmail: 'bufok@example.com',
        startTime: '2027-02-06T16:40:00.000Z',
      },
      headersA
    );
    assert.strictEqual(postBufferOk.status, 201, `Slot immediately after 10-min buffer must succeed, got ${postBufferOk.text}`);

    // Staff concurrent race & parallelism
    const st1 = await SalonService.createStaff(salonOrgId, {
      name: 'Stylist Alpha',
      workingDays: [2, 3, 4, 5, 6],
      workingHoursStart: '10:00',
      workingHoursEnd: '18:00',
    });
    const st2 = await SalonService.createStaff(salonOrgId, {
      name: 'Stylist Beta',
      workingDays: [2, 3, 4, 5, 6],
      workingHoursStart: '10:00',
      workingHoursEnd: '18:00',
    });
    const staffSameRace = await Promise.allSettled([
      SalonService.bookSalonAppointment({
        organizationId: salonOrgId,
        staffId: st1.id,
        serviceId: 'srv_verde_cut',
        serviceName: 'Signature Haircut',
        customerName: 'S1',
        customerEmail: 's1@example.com',
        startTime: '2027-02-09T17:00:00.000Z',
        verifyAvailabilityBeforeInsert: true,
      }),
      SalonService.bookSalonAppointment({
        organizationId: salonOrgId,
        staffId: st1.id,
        serviceId: 'srv_verde_cut',
        serviceName: 'Signature Haircut',
        customerName: 'S2',
        customerEmail: 's2@example.com',
        startTime: '2027-02-09T17:00:00.000Z',
        verifyAvailabilityBeforeInsert: true,
      }),
    ]);
    assert.strictEqual(staffSameRace.filter((r) => r.status === 'fulfilled').length, 1);
    assert.strictEqual(staffSameRace.filter((r) => r.status === 'rejected').length, 1);

    const diffStaffOk = await SalonService.bookSalonAppointment({
      organizationId: salonOrgId,
      staffId: st2.id,
      serviceId: 'srv_verde_cut',
      serviceName: 'Signature Haircut',
      customerName: 'S3',
      customerEmail: 's3@example.com',
      startTime: '2027-02-09T17:00:00.000Z',
      verifyAvailabilityBeforeInsert: true,
    });
    assert.ok(diffStaffOk.id, 'Different staff member can book same timestamp simultaneously');

    // Voice restaurant booking must reject closed day via verifyAvailabilityBeforeInsert: true
    const emailRest = `native_rest_${ts}@bistro.example.com`;
    const regRest = await httpJson(baseUrl, 'POST', '/api/auth/register', {
      email: emailRest,
      password: 'Password123!',
      fullName: 'Chef Marco',
      businessName: 'Verde Bistro',
      timezone: 'UTC',
    });
    const restOrgId = regRest.body.data.organization.id as string;
    await httpJson(baseUrl, 'POST', '/api/auth/verify-email', { token: regRest.body.data.verificationToken });
    const loginRest = await httpJson(baseUrl, 'POST', '/api/auth/login', { email: emailRest, password: 'Password123!' });
    const headersRest = { Authorization: `Bearer ${loginRest.body.data.token}`, 'x-organization-id': restOrgId };
    await httpJson(
      baseUrl,
      'POST',
      '/api/orgs/onboarding',
      {
        industry: 'Restaurant',
        businessName: 'Verde Bistro',
        timezone: 'UTC',
        openingHoursStr: 'Monday to Friday, 12:00 PM - 10:00 PM',
        businessKnowledge: 'Verde Bistro serves wood-fired pasta and seasonal salads Monday through Friday.',
        reservationSettings: { pricingType: 'free', maxPartySize: 6 },
      },
      headersRest
    );
    const closedRestVoice = await VoiceService.executeVoiceTool({
      callId: `call_rest_closed_${ts}`,
      toolName: 'book_reservation',
      organizationId: restOrgId,
      args: {
        customerName: 'Saturday Guest',
        customerPhone: '+15550009999',
        partySize: 2,
        startTime: '2027-02-06T18:00:00.000Z', // Saturday -> closed
      },
    });
    assert.strictEqual(closedRestVoice.success, false, 'Voice restaurant booking must reject closed Saturday');
    console.log('  ✓ PASS Test D');

    // =========================================================================
    // E. Google Calendar Independence (Zero Composio Calls when Disconnected + Outage Tolerance)
    // =========================================================================
    console.log('Test E: Disconnected Google triggers 0 Composio HTTP calls & outages never block native calendar');
    const prevComposioKey = config.composio.apiKey;
    const origFetch = global.fetch;
    let composioCalls = 0;
    config.composio.apiKey = 'mock_composio_key_for_test';
    global.fetch = async (url: any, init?: any) => {
      if (String(url).includes('composio.dev') || String(url).includes('googleapis.com')) {
        composioCalls++;
        return { ok: false, status: 503, json: async () => ({ error: 'Outage' }), text: async () => 'Outage' } as any;
      }
      return origFetch(url, init);
    };

    try {
      const noGcalSlots = await AppointmentService.getAvailableSlots(orgAId, '2027-02-09', 30);
      assert.ok(noGcalSlots.some((s) => s.available));
      const noGcalBook = await AppointmentService.bookAppointment({
        organizationId: orgAId,
        serviceId: 'srv_oak_clean',
        serviceName: 'Dental Cleaning',
        customerName: 'Zero Composio Guest',
        customerEmail: 'z@example.com',
        startTime: '2027-02-09T15:00:00.000Z',
        verifyAvailabilityBeforeInsert: true,
      });
      assert.ok(noGcalBook.id);
      assert.strictEqual(composioCalls, 0, 'Disconnected org must make ZERO Composio/Google HTTP requests');
    } finally {
      global.fetch = origFetch;
      config.composio.apiKey = prevComposioKey;
    }
    console.log('  ✓ PASS Test E');

    // =========================================================================
    // F. Native Calendar Blocks, Holidays, Staff Time Off & Tenant Isolation
    // =========================================================================
    console.log('Test F: Native calendar blocks, overlapping blocks, staff time off & cross-tenant isolation');
    // Pre-existing appointment on 2027-02-12 15:00Z must NOT be deleted when a block is added on that day
    const existingPreBlock = await httpJson(
      baseUrl,
      'POST',
      '/api/appointments',
      {
        serviceId: 'srv_oak_clean',
        serviceName: 'Dental Cleaning',
        customerName: 'Existing Before Block',
        customerEmail: 'preblock@example.com',
        startTime: '2027-02-12T15:00:00.000Z',
      },
      headersA
    );
    assert.strictEqual(existingPreBlock.status, 201);

    // Create lunch break block 12:00-13:00 EST (17:00Z-18:00Z) on 2027-02-12
    const blk1 = await httpJson(
      baseUrl,
      'POST',
      '/api/appointments/blocks',
      {
        title: 'Team Lunch Break',
        blockType: 'BUSINESS_BLOCK',
        startTime: '2027-02-12T17:00:00.000Z',
        endTime: '2027-02-12T18:00:00.000Z',
      },
      headersA
    );
    assert.strictEqual(blk1.status, 201, `Create block failed: ${blk1.text}`);
    const blk1Id = blk1.body.data.id as string;

    // Overlapping block is safely allowed without modifying existing appointments
    const blkOverlap = await httpJson(
      baseUrl,
      'POST',
      '/api/appointments/blocks',
      {
        title: 'Equipment Maintenance',
        blockType: 'BUSINESS_BLOCK',
        startTime: '2027-02-12T17:30:00.000Z',
        endTime: '2027-02-12T18:30:00.000Z',
      },
      headersA
    );
    assert.strictEqual(blkOverlap.status, 201);

    // Existing appointment still intact
    const preApptCheck = await AppointmentService.getAppointmentById(orgAId, existingPreBlock.body.data.id);
    assert.strictEqual(preApptCheck?.status, AppointmentStatus.CONFIRMED, 'Blocks must never delete/alter existing appointments');

    // Blocked slot 17:00Z unavailable in slots API & rejected with 409 on direct booking
    const blockedDaySlots = await httpJson(
      baseUrl,
      'GET',
      '/api/appointments/slots?date=2027-02-12&serviceName=Dental%20Cleaning',
      undefined,
      headersA
    );
    const slot1700 = blockedDaySlots.body.data.find((s: any) => s.startTime === '2027-02-12T17:00:00.000Z');
    assert.strictEqual(slot1700?.available, false, 'Blocked 17:00Z slot must be unavailable');

    const bookDuringBlock = await httpJson(
      baseUrl,
      'POST',
      '/api/appointments',
      {
        serviceId: 'srv_oak_clean',
        serviceName: 'Dental Cleaning',
        customerName: 'Lunch Booker',
        customerEmail: 'lunch@example.com',
        startTime: '2027-02-12T17:00:00.000Z',
      },
      headersA
    );
    assert.strictEqual(bookDuringBlock.status, 409, 'Booking inside calendar block must reject with 409');

    // Delete both blocks -> 17:00Z slot restored immediately!
    const del1 = await httpJson(baseUrl, 'DELETE', `/api/appointments/blocks/${blk1Id}`, undefined, headersA);
    const del2 = await httpJson(baseUrl, 'DELETE', `/api/appointments/blocks/${blkOverlap.body.data.id}`, undefined, headersA);
    assert.strictEqual(del1.status, 200);
    assert.strictEqual(del2.status, 200);
    const restoredDaySlots = await httpJson(
      baseUrl,
      'GET',
      '/api/appointments/slots?date=2027-02-12&serviceName=Dental%20Cleaning',
      undefined,
      headersA
    );
    assert.strictEqual(
      restoredDaySlots.body.data.find((s: any) => s.startTime === '2027-02-12T17:00:00.000Z')?.available,
      true,
      'Deleting blocks must restore slot availability'
    );

    // Staff time off blocks st1 only, leaving st2 available!
    const staffBlk = await httpJson(
      baseUrl,
      'POST',
      '/api/appointments/blocks',
      {
        title: 'Stylist Alpha Personal Break',
        blockType: 'STAFF_TIME_OFF',
        staffId: st1.id,
        startTime: '2027-02-11T17:00:00.000Z',
        endTime: '2027-02-11T19:00:00.000Z',
      },
      headersSalon
    );
    assert.strictEqual(staffBlk.status, 201);
    const st1Slots = await SalonService.getStaffAvailability(salonOrgId, st1.id, '2027-02-11', 45);
    const st2Slots = await SalonService.getStaffAvailability(salonOrgId, st2.id, '2027-02-11', 45);
    assert.strictEqual(st1Slots.find((s) => s.startTime === '2027-02-11T17:00:00.000Z')?.available, false, 'Staff 1 blocked');
    assert.strictEqual(st2Slots.find((s) => s.startTime === '2027-02-11T17:00:00.000Z')?.available, true, 'Staff 2 unaffected');

    // Tenant Isolation: Org A cannot see or delete Studio Verde's block, and cannot attach Studio Verde's staffId
    const orgABlocks = await httpJson(baseUrl, 'GET', '/api/appointments/blocks', undefined, headersA);
    assert.ok(!orgABlocks.body.data.some((b: any) => b.id === staffBlk.body.data.id), 'Org A cannot list Salon blocks');
    const crossDelete = await httpJson(
      baseUrl,
      'DELETE',
      `/api/appointments/blocks/${staffBlk.body.data.id}`,
      undefined,
      headersA
    );
    assert.strictEqual(crossDelete.status, 404, 'Org A cannot delete Salon block');
    const crossStaffBlock = await httpJson(
      baseUrl,
      'POST',
      '/api/appointments/blocks',
      {
        title: 'Cross-tenant hijack attempt',
        blockType: 'STAFF_TIME_OFF',
        staffId: st1.id,
        startTime: '2027-02-18T17:00:00.000Z',
        endTime: '2027-02-18T18:00:00.000Z',
      },
      headersA
    );
    assert.strictEqual(crossStaffBlock.status, 400, 'Org A cannot reference Salon staffId in calendar_blocks');
    console.log('  ✓ PASS Test F');

    // =========================================================================
    // G. Migration 036 Hardening & Malformed Legacy JSON Safety Verification
    // =========================================================================
    console.log('Test G: Migration 036 SQL structure & malformed legacy JSON safety');
    const mig036Path = path.join(process.cwd(), 'server', 'src', 'db', 'migrations', '036_native_calendar_blocks.sql');
    assert.ok(fs.existsSync(mig036Path), '036_native_calendar_blocks.sql must exist');
    const mig036Sql = fs.readFileSync(mig036Path, 'utf-8');
    assert.ok(mig036Sql.includes('CREATE TABLE IF NOT EXISTS calendar_blocks'));
    assert.ok(mig036Sql.includes('chk_calendar_blocks_interval CHECK (end_time > start_time)'));
    assert.ok(mig036Sql.includes('idx_calendar_blocks_org_times'));
    assert.ok(mig036Sql.includes('IF NOT EXISTS') && mig036Sql.includes('availability_rules'));
    // Explicit cast guards against malformed legacy business_hours JSON
    assert.ok(mig036Sql.includes("jsonb_typeof(elem) = 'object'"));
    assert.ok(mig036Sql.includes("COALESCE(elem->>'dayOfWeek', '') ~ '^[0-6]$'"));
    assert.ok(mig036Sql.includes("EXCEPTION WHEN OTHERS THEN"));
    assert.ok(mig036Sql.includes("IN ('true', 'false')"));
    assert.ok(mig036Sql.includes('v_cand_start < v_cand_end'));

    // Also verify malformed entries in normalizeDayBusinessHours preserve valid 7-day defaults
    const normalizedMalformed = AppointmentService.normalizeDayBusinessHours([
      { dayOfWeek: 'Monday' as any, openTime: 'bad', closeTime: 'nope', isClosed: 'yes' as any },
      { dayOfWeek: 99, openTime: '10:00', closeTime: '12:00', isClosed: false },
      { dayOfWeek: 6, openTime: '10:00', closeTime: '16:00', isClosed: false },
    ]);
    assert.strictEqual(normalizedMalformed.length, 7);
    assert.strictEqual(normalizedMalformed.find((d) => d.dayOfWeek === 1)?.openTime, '09:00');
    assert.strictEqual(normalizedMalformed.find((d) => d.dayOfWeek === 6)?.isClosed, false);
    console.log('  ✓ PASS Test G');

    // =========================================================================
    // H. SalonService Booking vs Calendar Block Lock Ordering & Concurrency Race
    // =========================================================================
    console.log('Test H: SalonService lock ordering & booking-vs-block race serialization');
    const salonFilePath = path.join(process.cwd(), 'server', 'src', 'services', 'SalonService.ts');
    const salonSrc = fs.readFileSync(salonFilePath, 'utf-8');
    const txIdx = salonSrc.indexOf('bookedRow = await db.withTransaction(async (tx)');
    const lockIdx = salonSrc.indexOf('pg_advisory_xact_lock', txIdx);
    const blockCheckIdx = salonSrc.indexOf('assertNoCalendarBlockConflict', txIdx);
    assert.ok(txIdx > 0 && lockIdx > txIdx && blockCheckIdx > lockIdx, 'SalonService must acquire pg_advisory_xact_lock BEFORE checking calendar_blocks inside transaction');

    // Deterministic lock-order proof:
    // While an initial transaction holds the staff advisory lock:
    //   1) createCalendarBlock queues behind the holder to add a block for 2027-02-19T17:00Z..18:00Z
    //   2) bookSalonAppointment passes pre-tx checks (before block commits) and queues behind createCalendarBlock
    // Because SalonService now acquires pg_advisory_xact_lock BEFORE assertNoCalendarBlockConflict,
    // it MUST see the newly committed block under the lock and reject cleanly.
    let blockPromise!: Promise<any>;
    let bookPromise!: Promise<any>;
    await db.withTransaction(async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`appt_staff:${salonOrgId}:${st1.id}`]);
      blockPromise = AppointmentService.createCalendarBlock({
        organizationId: salonOrgId,
        staffId: st1.id,
        blockType: 'STAFF_TIME_OFF',
        title: 'Emergency Break',
        startTime: '2027-02-19T17:00:00.000Z',
        endTime: '2027-02-19T18:00:00.000Z',
      });
      await new Promise((r) => setTimeout(r, 15));
      bookPromise = SalonService.bookSalonAppointment({
        organizationId: salonOrgId,
        staffId: st1.id,
        serviceId: 'srv_verde_cut',
        serviceName: 'Signature Haircut',
        customerName: 'Race Client',
        customerEmail: 'race.block@example.com',
        startTime: '2027-02-19T17:00:00.000Z',
        verifyAvailabilityBeforeInsert: true,
      }).catch((err: any) => ({ rejected: true, message: err?.message || '' }));
      await new Promise((r) => setTimeout(r, 25));
    });

    const [blkRaceRes, bookRaceRes] = await Promise.all([blockPromise, bookPromise]);
    assert.ok(blkRaceRes?.id, 'Calendar block creation must succeed cleanly');
    assert.strictEqual(
      bookRaceRes?.rejected,
      true,
      'Concurrent staff booking serialized behind calendar block creation must reject inside transaction'
    );

    // Concurrent org-wide blocks + concurrent staff booking must complete cleanly without deadlocking
    const multiRace = await Promise.allSettled([
      AppointmentService.createCalendarBlock({
        organizationId: salonOrgId,
        blockType: 'HOLIDAY',
        title: 'Salon Closure 1',
        startTime: '2027-02-23T17:00:00.000Z',
        endTime: '2027-02-23T19:00:00.000Z',
      }),
      AppointmentService.createCalendarBlock({
        organizationId: salonOrgId,
        blockType: 'BUSINESS_BLOCK',
        title: 'Salon Closure 2',
        startTime: '2027-02-23T18:00:00.000Z',
        endTime: '2027-02-23T20:00:00.000Z',
      }),
      SalonService.bookSalonAppointment({
        organizationId: salonOrgId,
        staffId: st2.id,
        serviceId: 'srv_verde_cut',
        serviceName: 'Signature Haircut',
        customerName: 'Blocked Day Client',
        customerEmail: 'blocked.day@example.com',
        startTime: '2027-02-23T17:00:00.000Z',
      }),
    ]);
    assert.strictEqual(multiRace[0].status, 'fulfilled');
    assert.strictEqual(multiRace[1].status, 'fulfilled');
    // Post-race invariant: once Closure 1 & 2 are committed, any subsequent booking for 2027-02-23T17:00Z MUST reject
    await assert.rejects(
      () =>
        SalonService.bookSalonAppointment({
          organizationId: salonOrgId,
          staffId: st2.id,
          serviceId: 'srv_verde_cut',
          serviceName: 'Signature Haircut',
          customerName: 'Post Closure Client',
          customerEmail: 'post.closure@example.com',
          startTime: '2027-02-23T17:00:00.000Z',
        }),
      /calendar block|not available/i
    );
    console.log('  ✓ PASS Test H');

    console.log('\n=== Native Calendar Tests PASSED (All Phases 1–5 verified) ===');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

if (process.argv[1] && process.argv[1].includes('native-calendar.test')) {
  runNativeCalendarTests()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('❌ Native Calendar Tests Failed:', err);
      process.exit(1);
    });
}
