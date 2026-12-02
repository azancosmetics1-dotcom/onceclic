import { db } from '../db';
import { Appointment, AppointmentSource, AppointmentStatus, AvailableSlot, AuditAction } from '@onceclic/shared';
import { AuditService } from './AuditService';
import { IntegrationService } from './IntegrationService';
import { ResendEmailService } from './ResendEmailService';
import {
  getDateStrWeekday,
  getLocalDateParts,
  getLocalDateString,
  getLocalDayUtcBounds,
  isValidDateStr,
  normalizeTimezone,
  zonedLocalTimeToUtc,
} from '../utils/timezone';
import { v4 as uuidv4 } from 'uuid';

export interface ResolvedServiceMetadata {
  serviceId?: string;
  serviceName?: string;
  durationMinutes: number;
  price?: number;
  depositAmount?: number;
  matchedConfigured: boolean;
  hasConfiguredServices: boolean;
}

export class AppointmentService {
  /**
   * Resolve configured service metadata (duration, price, deposit) from `business_settings`
   * and `salon_services`.
   */
  static async resolveServiceMetadata(
    organizationId: string,
    serviceName?: string,
    serviceId?: string,
    explicitDurationMinutes?: number
  ): Promise<ResolvedServiceMetadata> {
    const settings = await db.getOne<{ services: any; reservation_settings: any }>(
      'SELECT services, reservation_settings FROM business_settings WHERE organization_id = $1',
      [organizationId]
    );

    let price: number | undefined;
    let durationMinutes: number | undefined =
      typeof explicitDurationMinutes === 'number' && Number.isFinite(explicitDurationMinutes) && explicitDurationMinutes > 0
        ? Math.round(explicitDurationMinutes)
        : undefined;
    let depositAmount: number | undefined;
    let resolvedId = serviceId;
    let resolvedName = serviceName;
    let matchedConfigured = false;
    let hasConfiguredServices = false;

    const normalizedTarget = (serviceName || '').trim().toLowerCase();

    if (settings?.services) {
      try {
        const rawList: any[] =
          typeof settings.services === 'string' ? JSON.parse(settings.services) : settings.services;
        const servicesList = Array.isArray(rawList)
          ? rawList.filter((s: any) => s && s.isActive !== false)
          : [];
        if (servicesList.length > 0) {
          hasConfiguredServices = true;
          let matched = servicesList.find(
            (s: any) =>
              (serviceId && s.id === serviceId) ||
              (normalizedTarget && String(s.name || '').trim().toLowerCase() === normalizedTarget)
          );
          if (!matched && normalizedTarget) {
            matched = servicesList.find((s: any) => {
              const cand = String(s.name || '').trim().toLowerCase();
              return cand && (cand.includes(normalizedTarget) || normalizedTarget.includes(cand));
            });
          }
          if (matched) {
            matchedConfigured = true;
            resolvedId = matched.id || resolvedId;
            resolvedName = matched.name || resolvedName;
            if (matched.price !== undefined && matched.price !== null) {
              price = Number(matched.price);
            }
            if (
              durationMinutes === undefined &&
              typeof matched.durationMinutes === 'number' &&
              Number.isFinite(matched.durationMinutes) &&
              matched.durationMinutes > 0
            ) {
              durationMinutes = Math.round(matched.durationMinutes);
            }
            if (matched.depositAmount !== undefined && matched.depositAmount !== null) {
              depositAmount = Number(matched.depositAmount);
            }
          }
        }
      } catch {
        // Malformed JSON ignored safely
      }
    }

    // Fallback check in salon_services catalog if not matched in business_settings.services
    if (!matchedConfigured) {
      try {
        const salonRes = await db.query<{
          id: string;
          name: string;
          duration_minutes: number;
          price: any;
          is_active: boolean;
        }>(
          'SELECT id, name, duration_minutes, price, is_active FROM salon_services WHERE organization_id = $1 AND is_active = TRUE',
          [organizationId]
        );
        if (salonRes.rows.length > 0) {
          hasConfiguredServices = true;
          const matchedSalon =
            salonRes.rows.find(
              (s) =>
                (serviceId && s.id === serviceId) ||
                (normalizedTarget && String(s.name || '').trim().toLowerCase() === normalizedTarget)
            ) ||
            (normalizedTarget
              ? salonRes.rows.find((s) => {
                  const cand = String(s.name || '').trim().toLowerCase();
                  return cand && (cand.includes(normalizedTarget) || normalizedTarget.includes(cand));
                })
              : undefined);
          if (matchedSalon) {
            matchedConfigured = true;
            resolvedId = matchedSalon.id || resolvedId;
            resolvedName = matchedSalon.name || resolvedName;
            if (price === undefined && matchedSalon.price !== undefined && matchedSalon.price !== null) {
              price = Number(matchedSalon.price);
            }
            if (
              durationMinutes === undefined &&
              typeof matchedSalon.duration_minutes === 'number' &&
              Number.isFinite(matchedSalon.duration_minutes) &&
              matchedSalon.duration_minutes > 0
            ) {
              durationMinutes = Math.round(matchedSalon.duration_minutes);
            }
          }
        }
      } catch {
        // Table may not exist in older schemas
      }
    }

    if (settings?.reservation_settings) {
      try {
        const resSettings =
          typeof settings.reservation_settings === 'string'
            ? JSON.parse(settings.reservation_settings)
            : settings.reservation_settings;
        if (price === undefined && resSettings?.reservationFee !== undefined) {
          price = resSettings.reservationFee;
        }
        if (depositAmount === undefined && resSettings?.depositAmount !== undefined) {
          depositAmount = resSettings.depositAmount;
        }
      } catch {
        // Malformed JSON ignored safely
      }
    }

    return {
      serviceId: resolvedId,
      serviceName: resolvedName,
      durationMinutes: durationMinutes ?? 30,
      price,
      depositAmount,
      matchedConfigured,
      hasConfiguredServices,
    };
  }

  /**
   * Verify requested UTC window [startMs, endMs) is in the future, within organization
   * operating hours (in `timezone`), and free of external Google Calendar conflicts (fail-closed).
   */
  static async verifySlotWithinHoursAndExternalCalendar(params: {
    organizationId: string;
    startMs: number;
    endMs: number;
    timezone: string;
    staffId?: string | null;
    excludeBusyInterval?: { startMs: number; endMs: number };
  }): Promise<void> {
    if (params.startMs <= Date.now()) {
      throw new Error('Cannot book or reschedule an appointment in the past.');
    }

    const localDateStr = getLocalDateString(new Date(params.startMs), params.timezone);
    const localDayOfWeek = getDateStrWeekday(localDateStr);
    const localStartParts = getLocalDateParts(new Date(params.startMs), params.timezone);
    const endDateLocal = getLocalDateParts(new Date(params.endMs), params.timezone);
    const startMinLocal = localStartParts.hour * 60 + localStartParts.minute;
    const endMinLocal =
      getLocalDateString(new Date(params.endMs), params.timezone) === localDateStr
        ? endDateLocal.hour * 60 + endDateLocal.minute
        : endDateLocal.hour * 60 + endDateLocal.minute + 1440;

    let bufferMinutes = 0;

    if (params.staffId) {
      const staff = await db.getOne<{
        is_active: boolean;
        working_days: any;
        working_hours_start: string;
        working_hours_end: string;
      }>(
        'SELECT is_active, working_days, working_hours_start, working_hours_end FROM salon_staff WHERE organization_id = $1 AND id = $2',
        [params.organizationId, params.staffId]
      );
      if (staff) {
        if (!staff.is_active) {
          throw new Error('The requested staff member is inactive.');
        }
        const workingDays: number[] =
          typeof staff.working_days === 'string'
            ? JSON.parse(staff.working_days)
            : Array.isArray(staff.working_days)
            ? staff.working_days
            : [];
        if (!workingDays.includes(localDayOfWeek)) {
          throw new Error('The requested date is outside staff working days.');
        }
        const [openH, openM] = String(staff.working_hours_start || '09:00').split(':').map(Number);
        const [closeH, closeM] = String(staff.working_hours_end || '18:00').split(':').map(Number);
        if (startMinLocal < openH * 60 + openM || endMinLocal > closeH * 60 + closeM) {
          throw new Error('The requested appointment time is outside staff working hours.');
        }
      }
    } else {
      const rule = await db.getOne<{
        start_time: string;
        end_time: string;
        buffer_minutes?: number;
        is_available: boolean;
      }>(
        'SELECT start_time, end_time, buffer_minutes, is_available FROM availability_rules WHERE organization_id = $1 AND day_of_week = $2',
        [params.organizationId, localDayOfWeek]
      );

      if (rule) {
        if (!rule.is_available) {
          throw new Error('The requested date is outside business operating hours.');
        }
        bufferMinutes = rule.buffer_minutes || 0;
        const [openH, openM] = rule.start_time.split(':').map(Number);
        const [closeH, closeM] = rule.end_time.split(':').map(Number);
        if (startMinLocal < openH * 60 + openM || endMinLocal > closeH * 60 + closeM) {
          throw new Error('The requested appointment time is outside business operating hours.');
        }
      }
    }

    // External calendar check (fails closed if connected calendar returns an error)
    const bufferMs = bufferMinutes * 60000;
    const busyCheckStart = new Date(params.startMs - bufferMs).toISOString();
    const busyCheckEnd = new Date(params.endMs + bufferMs).toISOString();
    const gcalBusy = await IntegrationService.getGoogleCalendarBusyPeriods(
      params.organizationId,
      busyCheckStart,
      busyCheckEnd
    );
    const filteredBusy = params.excludeBusyInterval
      ? gcalBusy.filter(
          (busy) =>
            !(
              Math.abs(busy.start - params.excludeBusyInterval!.startMs) <= 60000 &&
              Math.abs(busy.end - params.excludeBusyInterval!.endMs) <= 60000
            )
        )
      : gcalBusy;

    if (
      filteredBusy.some((busy) => params.startMs - bufferMs < busy.end && params.endMs + bufferMs > busy.start)
    ) {
      throw new Error('This appointment slot conflicts with an external calendar event. Please choose another time.');
    }
  }

  /**
   * Get available appointment slots for a given date in the organization's timezone, incorporating:
   * 1. Organization business hours & day availability
   * 2. Existing ONCEClic appointments
   * 3. Google Calendar busy periods (if connected; fails closed if active integration errors)
   */
  static async getAvailableSlots(
    organizationId: string,
    dateStr: string, // 'YYYY-MM-DD'
    durationMinutes: number = 30,
    requestedPartySize?: number
  ): Promise<AvailableSlot[]> {
    if (!isValidDateStr(dateStr)) {
      throw new Error('Invalid date format. Expected valid YYYY-MM-DD calendar date.');
    }

    const org = await db.getOne<{ timezone?: string; business_type?: string }>(
      'SELECT timezone, business_type FROM organizations WHERE id = $1',
      [organizationId]
    );
    const tz = normalizeTimezone(org?.timezone);
    const dayOfWeek = getDateStrWeekday(dateStr); // 0 = Sun, 1 = Mon ...

    const bizSettings = await db.getOne<{ industry_type?: string; reservation_settings?: any }>(
      'SELECT industry_type, reservation_settings FROM business_settings WHERE organization_id = $1',
      [organizationId]
    );
    const bizKind = `${org?.business_type || ''} ${bizSettings?.industry_type || ''}`.toLowerCase();
    const isRestaurant =
      (requestedPartySize !== undefined && requestedPartySize >= 1) ||
      /restaurant|cafe|dining|food|bar/.test(bizKind);
    let maxConcurrentGuests = 20;
    if (bizSettings?.reservation_settings) {
      try {
        const rs =
          typeof bizSettings.reservation_settings === 'string'
            ? JSON.parse(bizSettings.reservation_settings)
            : bizSettings.reservation_settings;
        maxConcurrentGuests = Number(rs?.maxPartySize || rs?.max_party_size) || 20;
      } catch {}
    }

    // 1. Fetch organization availability rule for this local weekday
    const rule = await db.getOne(
      'SELECT start_time, end_time, slot_duration_minutes, buffer_minutes, is_available FROM availability_rules WHERE organization_id = $1 AND day_of_week = $2',
      [organizationId, dayOfWeek]
    );

    if (!rule || !rule.is_available) {
      return [];
    }

    const slotDuration =
      typeof durationMinutes === 'number' && Number.isFinite(durationMinutes) && durationMinutes > 0
        ? Math.round(durationMinutes)
        : rule.slot_duration_minutes || 30;
    const buffer = rule.buffer_minutes || 0;

    // Parse start and end times (e.g. "09:00", "17:00") in business local wall clock
    const [startHour, startMin] = rule.start_time.split(':').map(Number);
    const [endHour, endMin] = rule.end_time.split(':').map(Number);

    const startMinutesOfDay = startHour * 60 + startMin;
    const endMinutesOfDay = endHour * 60 + endMin;

    // 2. Fetch existing confirmed or requested appointments overlapping this local calendar day
    const dayBounds = getLocalDayUtcBounds(dateStr, tz);
    if (!dayBounds) {
      return [];
    }
    const { dayStartISO, dayEndISO } = dayBounds;

    const existingAppts = await db.query(
      `SELECT start_time, end_time, party_size FROM appointments
       WHERE organization_id = $1
         AND status IN ('CONFIRMED', 'REQUESTED')
         AND start_time <= $3 AND end_time >= $2`,
      [organizationId, dayStartISO, dayEndISO]
    );

    const bookedIntervals = existingAppts.rows.map((a) => ({
      start: new Date(a.start_time).getTime(),
      end: new Date(a.end_time).getTime(),
      partySize: Number(a.party_size) > 0 ? Number(a.party_size) : 1,
    }));

    // 3. Fetch Google Calendar busy periods (if connected — fails closed when active calendar errors)
    const externalBusyIntervals: Array<{ start: number; end: number }> = [];
    const gcalBusy = await IntegrationService.getGoogleCalendarBusyPeriods(
      organizationId,
      dayStartISO,
      dayEndISO
    );
    if (gcalBusy && gcalBusy.length > 0) {
      externalBusyIntervals.push(...gcalBusy);
    }

    // 4. Generate candidate slots in org's timezone -> UTC instants
    const slots: AvailableSlot[] = [];
    let currentMin = startMinutesOfDay;
    const partyNeeded = requestedPartySize && requestedPartySize >= 1 ? Math.round(requestedPartySize) : 1;

    while (currentMin + slotDuration <= endMinutesOfDay) {
      const slotStartHour = Math.floor(currentMin / 60);
      const slotStartMinute = currentMin % 60;

      const zonedStart = zonedLocalTimeToUtc(dateStr, slotStartHour, slotStartMinute, tz);
      if (zonedStart.ok) {
        for (const opt of zonedStart.options) {
          const slotStartMs = new Date(opt.utcIso).getTime();
          const slotEndMs = slotStartMs + slotDuration * 60000;
          const slotEndISO = new Date(slotEndMs).toISOString();

          const hasExternalConflict = externalBusyIntervals.some((busy) => {
            const busyStart = busy.start - buffer * 60000;
            const busyEnd = busy.end + buffer * 60000;
            return slotStartMs < busyEnd && slotEndMs > busyStart;
          });

          const overlappingInternal = bookedIntervals.filter((booked) => {
            const bookedWithBufferStart = booked.start - buffer * 60000;
            const bookedWithBufferEnd = booked.end + buffer * 60000;
            return slotStartMs < bookedWithBufferEnd && slotEndMs > bookedWithBufferStart;
          });

          let hasConflict = hasExternalConflict;
          if (!hasConflict) {
            if (isRestaurant) {
              const occupiedSeats = overlappingInternal.reduce((sum, b) => sum + b.partySize, 0);
              hasConflict = occupiedSeats + partyNeeded > maxConcurrentGuests;
            } else {
              hasConflict = overlappingInternal.length > 0;
            }
          }

          const isPast = slotStartMs <= Date.now();

          slots.push({
            startTime: opt.utcIso,
            endTime: slotEndISO,
            available: !hasConflict && !isPast,
          });
        }
      }

      currentMin += slotDuration + buffer;
    }

    return slots;
  }

  /**
   * Book a new appointment with PostgreSQL transaction-level advisory lock + exclusion constraint,
   * live availability & external calendar revalidation, Resend notifications, and Google Calendar sync.
   */
  static async bookAppointment(params: {
    organizationId: string;
    serviceId?: string;
    serviceName: string;
    customerName: string;
    customerEmail?: string;
    customerPhone?: string;
    startTime: string;
    endTime?: string;
    durationMinutes?: number;
    verifyAvailabilityBeforeInsert?: boolean;
    requireConfiguredService?: boolean;
    source?: AppointmentSource;
    notes?: string;
    conversationId?: string;
    userId?: string;
  }): Promise<Appointment> {
    const cleanPhone = typeof params.customerPhone === 'string' ? params.customerPhone.trim() : '';
    const cleanEmail = typeof params.customerEmail === 'string' ? params.customerEmail.trim() : '';
    if (!cleanEmail && !cleanPhone) {
      throw new Error('Customer phone number or email address is required.');
    }
    const effectiveEmail =
      cleanEmail || `${cleanPhone.replace(/[^\d]/g, '') || 'guest'}@phone-guest.onceclic.com`;
    const effectiveSource: AppointmentSource = params.source === 'MANUAL' ? 'MANUAL' : 'AI';

    const startMs = new Date(params.startTime).getTime();
    if (isNaN(startMs)) {
      throw new Error('Invalid start time format.');
    }
    const normalizedStartTime = new Date(startMs).toISOString();

    // Load org + configured service metadata (duration, price, deposit) before booking
    const org = await db.getOne<{ name?: string; business_type?: string; timezone?: string }>(
      'SELECT name, business_type, timezone FROM organizations WHERE id = $1',
      [params.organizationId]
    );
    const businessName = org?.name || 'ONCEClic Business';
    const businessType = org?.business_type || 'services';
    const timezone = normalizeTimezone(org?.timezone);

    const serviceMeta = await this.resolveServiceMetadata(
      params.organizationId,
      params.serviceName,
      params.serviceId,
      params.requireConfiguredService ? undefined : params.durationMinutes
    );

    if (params.requireConfiguredService && serviceMeta.hasConfiguredServices && !serviceMeta.matchedConfigured) {
      throw new Error(`Requested service "${params.serviceName}" is not configured for this organization.`);
    }

    const effectiveServiceName = serviceMeta.matchedConfigured && serviceMeta.serviceName
      ? serviceMeta.serviceName
      : params.serviceName;

    const calculatedEndTime =
      params.endTime && !(params.requireConfiguredService && serviceMeta.matchedConfigured)
        ? new Date(params.endTime).toISOString()
        : new Date(startMs + serviceMeta.durationMinutes * 60000).toISOString();

    const endMs = new Date(calculatedEndTime).getTime();
    if (isNaN(endMs) || endMs <= startMs) {
      throw new Error('Appointment end time must be after start time.');
    }

    // Revalidate external calendar & local availability rules right before acquiring transaction lock
    if (params.verifyAvailabilityBeforeInsert) {
      await this.verifySlotWithinHoursAndExternalCalendar({
        organizationId: params.organizationId,
        startMs,
        endMs,
        timezone,
      });
    }

    // 1. Execute atomic transactional booking lock + insert
    let booked: Appointment;
    try {
      booked = await db.withTransaction(async (tx) => {
        // Organization-scoped transaction advisory lock serializes concurrent staff_id IS NULL bookings
        // under PostgreSQL READ COMMITTED even when zero rows currently exist in the target window.
        await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
          `appt_org:${params.organizationId}`,
        ]);

        const conflicts = await tx.query(
          `SELECT id, customer_name, start_time, end_time FROM appointments
           WHERE organization_id = $1
             AND status IN ('CONFIRMED', 'REQUESTED')
             AND start_time < $2 AND end_time > $3
           FOR UPDATE`,
          [params.organizationId, calculatedEndTime, normalizedStartTime]
        );

        if (conflicts.rowCount > 0) {
          throw new Error('This appointment slot has already been booked. Please choose another time.');
        }

        const apptId = uuidv4();
        await tx.execute(
          `INSERT INTO appointments (
             id, organization_id, service_id, service_name, customer_name,
             customer_email, customer_phone, start_time, end_time, status,
             notes, conversation_id, source, calendar_sync_status, created_at, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'CONFIRMED', $10, $11, $12, 'NOT_SYNCED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
          [
            apptId,
            params.organizationId,
            serviceMeta.serviceId || params.serviceId || null,
            effectiveServiceName,
            params.customerName,
            effectiveEmail,
            cleanPhone || null,
            normalizedStartTime,
            calculatedEndTime,
            params.notes || null,
            params.conversationId || null,
            effectiveSource,
          ]
        );

        const appointment = await tx.getOne<Appointment>(
          `SELECT id, organization_id as "organizationId", service_id as "serviceId", service_name as "serviceName",
                  customer_name as "customerName", customer_email as "customerEmail", customer_phone as "customerPhone",
                  start_time as "startTime", end_time as "endTime", party_size as "partySize", status, notes,
                  conversation_id as "conversationId", source, google_calendar_event_id as "googleCalendarEventId",
                  calendar_sync_status as "calendarSyncStatus", calendar_sync_error as "calendarSyncError",
                  created_at as "createdAt", updated_at as "updatedAt"
           FROM appointments WHERE id = $1`,
          [apptId]
        );

        return this.formatAppointment(appointment!);
      });
    } catch (err: any) {
      if (err?.code === '23P01' || String(err?.message || '').includes('appointments_org_unassigned_no_overlap_excl')) {
        throw new Error('This appointment slot has already been booked. Please choose another time.');
      }
      throw err;
    }

    // Write creation audit record strictly AFTER transaction commit so rolled-back bookings never leave false audits
    await AuditService.log({
      organizationId: params.organizationId,
      userId: params.userId,
      action: AuditAction.APPOINTMENT_CREATED,
      entityType: 'APPOINTMENT',
      entityId: booked.id,
      metadata: {
        customerName: params.customerName,
        customerEmail: effectiveEmail,
        customerPhone: cleanPhone || undefined,
        source: effectiveSource,
        startTime: normalizedStartTime,
        endTime: calculatedEndTime,
        durationMinutes: serviceMeta.durationMinutes,
        serviceName: effectiveServiceName,
      },
    });

    await this.dispatchPostBookingSideEffects({
      appointment: booked,
      organizationId: params.organizationId,
      businessName,
      businessType,
      timezone,
      price: serviceMeta.price,
      durationMinutes: serviceMeta.durationMinutes,
      depositAmount: serviceMeta.depositAmount,
    });

    return booked;
  }

  /**
   * Dispatch post-commit Resend notifications and Google Calendar event creation.
   */
  static async dispatchPostBookingSideEffects(params: {
    appointment: Appointment;
    organizationId: string;
    businessName: string;
    businessType: string;
    timezone: string;
    price?: number;
    durationMinutes?: number;
    depositAmount?: number;
    partySize?: number;
  }): Promise<void> {
    const { appointment: booked, organizationId, businessName, businessType, timezone, price, durationMinutes, depositAmount } = params;
    let partySize = params.partySize ?? booked.partySize;

    // Try extracting party size from notes (e.g. "Party size: 4" or "Guests: 4")
    if (partySize === undefined && booked.notes) {
      const match = booked.notes.match(/(?:party\s*size|guests|party)\s*[:=]\s*(\d+)/i);
      if (match) {
        partySize = parseInt(match[1], 10);
      }
    }

    const isSyntheticEmail = /@(?:phone-guest|voice-visitor|phone-caller|public-visitor)\.onceclic\.com$/i.test(
      booked.customerEmail || ''
    );

    // 1. Asynchronously send Resend confirmation email to customer (skip synthetic phone-only placeholders)
    if (!isSyntheticEmail) {
      try {
        await ResendEmailService.sendBookingConfirmation({
          appointmentId: booked.id,
          customerName: booked.customerName,
          customerEmail: booked.customerEmail,
          serviceName: booked.serviceName,
          businessName,
          businessType,
          price,
          durationMinutes,
          depositAmount,
          partySize,
          startTime: booked.startTime,
          endTime: booked.endTime,
          timezone,
          notes: booked.notes,
          organizationId,
        });
      } catch (err: any) {
        console.error('[AppointmentService] Resend booking confirmation error:', err?.message || err);
      }
    }

    // 2. Asynchronously send Resend notification email to business owner
    try {
      await this.sendOwnerBookingAlert({
        appointment: booked,
        organizationId,
        businessName,
        businessType,
        timezone,
        price,
        durationMinutes,
        depositAmount,
        partySize,
      });
    } catch (err: any) {
      console.error('[AppointmentService] Resend owner booking alert error:', err?.message || err);
    }

    // 3. Asynchronously sync with Google Calendar (if connected)
    try {
      const gcalResult = await IntegrationService.createGoogleCalendarEvent(organizationId, {
        id: booked.id,
        customerName: booked.customerName,
        customerEmail: booked.customerEmail,
        customerPhone: booked.customerPhone,
        serviceName: booked.serviceName,
        startTime: booked.startTime,
        endTime: booked.endTime,
        notes: booked.notes,
        timezone,
      });

      if (gcalResult.success && gcalResult.eventId) {
        booked.googleCalendarEventId = gcalResult.eventId;
        booked.calendarSyncStatus = 'SYNCED';
      }
    } catch (err: any) {
      console.error('[AppointmentService] Google Calendar creation error:', err?.message || err);
    }
  }

  /**
   * Resolve the primary owner recipient email for an organization safely:
   * 1. Query organization_memberships joined with users where role = 'OWNER' for this organizationId.
   * 2. Fall back to organization's contact email (organizations.email) if no membership email.
   * 3. Return null if no valid email is configured.
   */
  static async getOwnerRecipient(
    organizationId: string
  ): Promise<{ email: string; name?: string } | null> {
    // 1. Primary: Look up OWNER member in organization_memberships
    const ownerMember = await db.getOne<{ email: string; full_name: string }>(
      `SELECT u.email, u.full_name
       FROM organization_memberships om
       JOIN users u ON om.user_id = u.id
       WHERE om.organization_id = $1 AND om.role = 'OWNER'
       ORDER BY om.created_at ASC
       LIMIT 1`,
      [organizationId]
    );

    if (ownerMember?.email && ownerMember.email.trim()) {
      return {
        email: ownerMember.email.trim(),
        name: ownerMember.full_name || undefined,
      };
    }

    // 2. Secondary fallback: Check organization's business email
    const org = await db.getOne<{ email: string; name: string }>(
      'SELECT email, name FROM organizations WHERE id = $1',
      [organizationId]
    );

    if (org?.email && org.email.trim()) {
      return {
        email: org.email.trim(),
        name: org.name || undefined,
      };
    }

    return null;
  }

  /**
   * Dispatch business owner new-booking alert safely with duplicate prevention.
   */
  static async sendOwnerBookingAlert(params: {
    appointment: Appointment;
    organizationId: string;
    businessName: string;
    businessType?: string;
    timezone?: string;
    price?: number;
    durationMinutes?: number;
    depositAmount?: number;
    partySize?: number;
  }): Promise<void> {
    const { appointment, organizationId, businessName, businessType, timezone, price, durationMinutes, depositAmount, partySize } = params;

    // Idempotency: Verify that an owner notification has not already been sent for this appointment
    const existingLog = await db.getOne(
      'SELECT id FROM audit_logs WHERE organization_id = $1 AND entity_id = $2 AND action = $3',
      [organizationId, appointment.id, AuditAction.OWNER_NEW_BOOKING_EMAIL_SENT]
    );

    if (existingLog) {
      console.log(`[AppointmentService] Owner booking notification already dispatched for appointment ${appointment.id}. Skipping.`);
      return;
    }

    const ownerRecipient = await this.getOwnerRecipient(organizationId);
    if (!ownerRecipient || !ownerRecipient.email) {
      console.warn(`[AppointmentService] No valid owner email found for organization ${organizationId}. Skipping owner notification.`);
      return;
    }

    await ResendEmailService.sendOwnerNewBookingAlert({
      ownerEmail: ownerRecipient.email,
      ownerName: ownerRecipient.name,
      appointmentId: appointment.id,
      customerName: appointment.customerName,
      customerEmail: appointment.customerEmail,
      customerPhone: appointment.customerPhone,
      serviceName: appointment.serviceName,
      businessName,
      businessType,
      price,
      durationMinutes,
      depositAmount,
      partySize,
      startTime: appointment.startTime,
      endTime: appointment.endTime,
      timezone,
      notes: appointment.notes,
      organizationId,
    });
  }

  /**
   * Reschedule an existing appointment to a new slot with conflict checks,
   * Google Calendar update, and Resend customer notification.
   */
  static async rescheduleAppointment(params: {
    organizationId: string;
    appointmentId: string;
    newStartTime: string;
    newEndTime?: string;
    durationMinutes?: number;
    userId?: string;
  }): Promise<Appointment> {
    const startMs = new Date(params.newStartTime).getTime();
    if (isNaN(startMs)) {
      throw new Error('Invalid start time format.');
    }
    const normalizedNewStartTime = new Date(startMs).toISOString();

    const org = await db.getOne<{ name?: string; timezone?: string }>(
      'SELECT name, timezone FROM organizations WHERE id = $1',
      [params.organizationId]
    );
    const businessName = org?.name || 'ONCEClic Business';
    const timezone = normalizeTimezone(org?.timezone);

    const existing = await db.getOne<
      Appointment & { staffId?: string | null; partySize?: number | null }
    >(
      `SELECT id, organization_id as "organizationId", service_id as "serviceId", service_name as "serviceName",
              customer_name as "customerName", customer_email as "customerEmail", customer_phone as "customerPhone",
              start_time as "startTime", end_time as "endTime", status, notes, conversation_id as "conversationId",
              google_calendar_event_id as "googleCalendarEventId",
              staff_id as "staffId", party_size as "partySize"
       FROM appointments WHERE organization_id = $1 AND id = $2`,
      [params.organizationId, params.appointmentId]
    );

    if (!existing) {
      throw new Error('Appointment not found.');
    }

    const oldStartMs = new Date(existing.startTime).getTime();
    const oldEndMs = new Date(existing.endTime).getTime();
    const oldDurationMinutes =
      !isNaN(oldStartMs) && !isNaN(oldEndMs) && oldEndMs > oldStartMs
        ? Math.max(15, Math.round((oldEndMs - oldStartMs) / 60000))
        : 30;

    // Resolve configured service duration first; fall back to prior duration only if unconfigured
    const serviceMeta = await this.resolveServiceMetadata(
      params.organizationId,
      existing.serviceName,
      existing.serviceId,
      params.durationMinutes
    );
    const effectiveDurationMinutes = serviceMeta.matchedConfigured || params.durationMinutes
      ? serviceMeta.durationMinutes
      : oldDurationMinutes;

    const calculatedEndTime = params.newEndTime
      ? new Date(params.newEndTime).toISOString()
      : new Date(startMs + effectiveDurationMinutes * 60000).toISOString();

    const endMs = new Date(calculatedEndTime).getTime();
    if (isNaN(endMs) || endMs <= startMs) {
      throw new Error('Appointment end time must be after start time.');
    }

    // Verify past-time, operating hours (in org timezone), and external Google Calendar (fail-closed)
    await this.verifySlotWithinHoursAndExternalCalendar({
      organizationId: params.organizationId,
      startMs,
      endMs,
      timezone,
      staffId: existing.staffId,
      excludeBusyInterval:
        existing.googleCalendarEventId && !isNaN(oldStartMs) && !isNaN(oldEndMs)
          ? { startMs: oldStartMs, endMs: oldEndMs }
          : undefined,
    });

    const oldStartTime = existing.startTime;
    const lockScopeKey = existing.staffId
      ? `appt_staff:${params.organizationId}:${existing.staffId}`
      : existing.partySize
      ? `appt_rest:${params.organizationId}`
      : `appt_org:${params.organizationId}`;

    // Atomic transactional lock + conflict check + update
    try {
      await db.withTransaction(async (tx) => {
        await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [lockScopeKey]);

        if (existing.staffId) {
          const staffConflicts = await tx.query(
            `SELECT id FROM appointments
             WHERE organization_id = $1
               AND id != $2
               AND staff_id = $3
               AND status IN ('CONFIRMED', 'REQUESTED')
               AND start_time < $4 AND end_time > $5
             FOR UPDATE`,
            [params.organizationId, params.appointmentId, existing.staffId, calculatedEndTime, normalizedNewStartTime]
          );
          if (staffConflicts.rowCount > 0) {
            throw new Error('The requested staff member is already booked at this time.');
          }
        } else if (existing.partySize) {
          const resSettingsRow = await tx.getOne<{ reservation_settings: any }>(
            'SELECT reservation_settings FROM business_settings WHERE organization_id = $1',
            [params.organizationId]
          );
          let maxGuests = 20;
          if (resSettingsRow?.reservation_settings) {
            try {
              const rs =
                typeof resSettingsRow.reservation_settings === 'string'
                  ? JSON.parse(resSettingsRow.reservation_settings)
                  : resSettingsRow.reservation_settings;
              maxGuests = rs?.maxPartySize || rs?.max_party_size || 20;
            } catch {}
          }
          const overlapRows = await tx.query<{ party_size: any }>(
            `SELECT COALESCE(party_size, 1) AS party_size FROM appointments
             WHERE organization_id = $1
               AND id != $2
               AND staff_id IS NULL
               AND status IN ('CONFIRMED', 'REQUESTED')
               AND start_time < $3 AND end_time > $4
             FOR UPDATE`,
            [params.organizationId, params.appointmentId, calculatedEndTime, normalizedNewStartTime]
          );
          const currentGuests = overlapRows.rows.reduce(
            (sum, r) => sum + (Number(r.party_size) || 1),
            0
          );
          if (currentGuests + Number(existing.partySize) > maxGuests) {
            throw new Error('The requested new appointment slot is not available. Please choose another time.');
          }
        } else {
          const conflicts = await tx.query(
            `SELECT id FROM appointments
             WHERE organization_id = $1
               AND id != $2
               AND status IN ('CONFIRMED', 'REQUESTED')
               AND start_time < $3 AND end_time > $4
             FOR UPDATE`,
            [params.organizationId, params.appointmentId, calculatedEndTime, normalizedNewStartTime]
          );
          if (conflicts.rowCount > 0) {
            throw new Error('The requested new appointment slot is not available. Please choose another time.');
          }
        }

        await tx.execute(
          `UPDATE appointments
           SET start_time = $1,
               end_time = $2,
               status = 'CONFIRMED',
               updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $3 AND id = $4`,
          [normalizedNewStartTime, calculatedEndTime, params.organizationId, params.appointmentId]
        );
      });
    } catch (err: any) {
      if (
        err?.code === '23P01' ||
        String(err?.message || '').includes('appointments_org_unassigned_no_overlap_excl') ||
        String(err?.message || '').includes('appointments_staff_no_overlap_excl')
      ) {
        throw new Error('The requested new appointment slot is not available. Please choose another time.');
      }
      throw err;
    }

    // Update Google Calendar event BEFORE declaring success or dispatching confirmation email
    if (existing.googleCalendarEventId) {
      let gcalSyncResult: { success: boolean; error?: string };
      try {
        gcalSyncResult = await IntegrationService.updateGoogleCalendarEvent(params.organizationId, {
          id: existing.id,
          googleCalendarEventId: existing.googleCalendarEventId,
          customerName: existing.customerName,
          customerEmail: existing.customerEmail,
          serviceName: existing.serviceName,
          startTime: normalizedNewStartTime,
          endTime: calculatedEndTime,
          timezone,
        });
      } catch (err: any) {
        gcalSyncResult = { success: false, error: err?.message || 'Google Calendar update exception' };
      }

      if (!gcalSyncResult?.success) {
        const syncErrMsg = gcalSyncResult?.error || 'Failed to update external Google Calendar event.';
        await db.withTransaction(async (tx) => {
          await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [lockScopeKey]);
          await tx.execute(
            `UPDATE appointments
             SET start_time = $1,
                 end_time = $2,
                 status = $3,
                 calendar_sync_status = 'FAILED',
                 calendar_sync_error = $4,
                 updated_at = CURRENT_TIMESTAMP
             WHERE organization_id = $5 AND id = $6`,
            [
              oldStartTime,
              existing.endTime,
              existing.status,
              syncErrMsg,
              params.organizationId,
              params.appointmentId,
            ]
          );
        });
        throw new Error(
          `Unable to synchronize the rescheduled time with Google Calendar (${syncErrMsg}). Your original appointment has been preserved.`
        );
      }

      await db.execute(
        `UPDATE appointments
         SET calendar_sync_status = 'SYNCED', calendar_sync_error = NULL, updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $1 AND id = $2`,
        [params.organizationId, params.appointmentId]
      );
    }

    await AuditService.log({
      organizationId: params.organizationId,
      userId: params.userId,
      action: AuditAction.APPOINTMENT_CONFIRMED,
      entityType: 'APPOINTMENT',
      entityId: params.appointmentId,
      metadata: { oldStartTime, newStartTime: normalizedNewStartTime },
    });

    // Send Resend Rescheduled Email with normalized UTC timestamp and org timezone
    try {
      await ResendEmailService.sendBookingRescheduled({
        appointmentId: existing.id,
        customerName: existing.customerName,
        customerEmail: existing.customerEmail,
        serviceName: existing.serviceName,
        businessName,
        newStartTime: normalizedNewStartTime,
        newEndTime: calculatedEndTime,
        timezone,
        organizationId: params.organizationId,
      });
    } catch (err) {
      console.error('[AppointmentService] Resend reschedule email error:', err);
    }

    return (await this.getAppointmentById(params.organizationId, params.appointmentId))!;
  }

  /**
   * Cancel an appointment, delete from Google Calendar, and send cancellation email.
   */
  static async cancelAppointment(
    organizationId: string,
    appointmentId: string,
    userId?: string
  ): Promise<Appointment> {
    return this.updateStatus(organizationId, appointmentId, AppointmentStatus.CANCELED, userId);
  }

  /**
   * Helper to normalize database rows to Appointment interface with ISO date strings.
   */
  private static formatAppointment(row: any): Appointment {
    const startIso = row.startTime instanceof Date ? row.startTime.toISOString() : String(row.startTime);
    const endIso = row.endTime instanceof Date ? row.endTime.toISOString() : String(row.endTime);
    const startMs = new Date(startIso).getTime();
    const endMs = new Date(endIso).getTime();
    const durationMinutes =
      !isNaN(startMs) && !isNaN(endMs) && endMs > startMs
        ? Math.max(1, Math.round((endMs - startMs) / 60000))
        : undefined;
    const source: AppointmentSource =
      row.source === 'MANUAL' || row.source === 'AI' ? row.source : 'UNKNOWN';

    const partySizeRaw = row.partySize ?? row.party_size;
    const partySize =
      partySizeRaw !== undefined && partySizeRaw !== null && Number(partySizeRaw) > 0
        ? Number(partySizeRaw)
        : undefined;

    return {
      ...row,
      durationMinutes,
      partySize,
      source,
      startTime: startIso,
      endTime: endIso,
      createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
      updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : String(row.updatedAt),
    };
  }

  /**
   * List appointments with optional date range and status filters.
   */
  static async listAppointments(params: {
    organizationId: string;
    startDate?: string;
    endDate?: string;
    status?: AppointmentStatus;
  }): Promise<Appointment[]> {
    let sql = `
      SELECT id, organization_id as "organizationId", service_id as "serviceId", service_name as "serviceName",
             customer_name as "customerName", customer_email as "customerEmail", customer_phone as "customerPhone",
             start_time as "startTime", end_time as "endTime", party_size as "partySize", status, notes,
             conversation_id as "conversationId", source, google_calendar_event_id as "googleCalendarEventId",
             calendar_sync_status as "calendarSyncStatus", calendar_sync_error as "calendarSyncError",
             created_at as "createdAt", updated_at as "updatedAt"
      FROM appointments
      WHERE organization_id = $1
    `;
    const queryParams: any[] = [params.organizationId];

    if (params.status) {
      queryParams.push(params.status);
      sql += ` AND status = $${queryParams.length}`;
    }

    sql += ' ORDER BY start_time ASC';

    const res = await db.query(sql, queryParams);
    return res.rows.map((r) => this.formatAppointment(r));
  }

  /**
   * Get single appointment by ID.
   */
  static async getAppointmentById(
    organizationId: string,
    appointmentId: string
  ): Promise<Appointment | null> {
    const appt = await db.getOne<Appointment>(
      `SELECT id, organization_id as "organizationId", service_id as "serviceId", service_name as "serviceName",
              customer_name as "customerName", customer_email as "customerEmail", customer_phone as "customerPhone",
              start_time as "startTime", end_time as "endTime", party_size as "partySize", status, notes, conversation_id as "conversationId",
              source, google_calendar_event_id as "googleCalendarEventId", calendar_sync_status as "calendarSyncStatus",
              calendar_sync_error as "calendarSyncError", created_at as "createdAt", updated_at as "updatedAt"
       FROM appointments WHERE organization_id = $1 AND id = $2`,
      [organizationId, appointmentId]
    );

    return appt ? this.formatAppointment(appt) : null;
  }

  /**
   * Search/lookup an appointment for voice/chat tools by ID, phone, or email.
   * Strictly enforces tenant isolation (organizationId).
   */
  static async getAppointment(
    organizationId: string,
    params: {
      appointmentId?: string;
      customerPhone?: string;
      customerEmail?: string;
    }
  ): Promise<Appointment | null> {
    if (params.appointmentId) {
      return this.getAppointmentById(organizationId, params.appointmentId);
    }

    if (params.customerPhone) {
      const cleanPhone = params.customerPhone.trim();
      const appt = await db.getOne<Appointment>(
        `SELECT id, organization_id as "organizationId", service_id as "serviceId", service_name as "serviceName",
                customer_name as "customerName", customer_email as "customerEmail", customer_phone as "customerPhone",
                start_time as "startTime", end_time as "endTime", party_size as "partySize", status, notes, conversation_id as "conversationId",
                source, google_calendar_event_id as "googleCalendarEventId", calendar_sync_status as "calendarSyncStatus",
                calendar_sync_error as "calendarSyncError", created_at as "createdAt", updated_at as "updatedAt"
         FROM appointments
         WHERE organization_id = $1
           AND (customer_phone = $2 OR customer_phone LIKE $3)
           AND status IN ('CONFIRMED', 'REQUESTED')
         ORDER BY start_time ASC LIMIT 1`,
        [organizationId, cleanPhone, `%${cleanPhone.slice(-7)}%`]
      );
      if (appt) return this.formatAppointment(appt);
    }

    if (params.customerEmail) {
      const appt = await db.getOne<Appointment>(
        `SELECT id, organization_id as "organizationId", service_id as "serviceId", service_name as "serviceName",
                customer_name as "customerName", customer_email as "customerEmail", customer_phone as "customerPhone",
                start_time as "startTime", end_time as "endTime", party_size as "partySize", status, notes, conversation_id as "conversationId",
                source, google_calendar_event_id as "googleCalendarEventId", calendar_sync_status as "calendarSyncStatus",
                calendar_sync_error as "calendarSyncError", created_at as "createdAt", updated_at as "updatedAt"
         FROM appointments
         WHERE organization_id = $1
           AND LOWER(customer_email) = LOWER($2)
           AND status IN ('CONFIRMED', 'REQUESTED')
         ORDER BY start_time ASC LIMIT 1`,
        [organizationId, params.customerEmail.trim()]
      );
      if (appt) return this.formatAppointment(appt);
    }

    return null;
  }

  /**
   * Update appointment status (CONFIRMED, CANCELED, COMPLETED, NO_SHOW).
   */
  static async updateStatus(
    organizationId: string,
    appointmentId: string,
    status: AppointmentStatus,
    userId?: string
  ): Promise<Appointment> {
    const existing = await this.getAppointmentById(organizationId, appointmentId);
    if (!existing) {
      throw new Error('Appointment not found.');
    }

    const updated = await db.execute(
      'UPDATE appointments SET status = $1, updated_at = CURRENT_TIMESTAMP WHERE organization_id = $2 AND id = $3',
      [status, organizationId, appointmentId]
    );

    if (updated === 0) {
      throw new Error('Appointment not found.');
    }

    const action =
      status === AppointmentStatus.CANCELED
        ? AuditAction.APPOINTMENT_CANCELED
        : AuditAction.APPOINTMENT_CONFIRMED;

    await AuditService.log({
      organizationId,
      userId,
      action,
      entityType: 'APPOINTMENT',
      entityId: appointmentId,
      metadata: { newStatus: status },
    });

    // If cancelled, remove Google Calendar event and send cancellation email
    if (status === AppointmentStatus.CANCELED) {
      if (existing.googleCalendarEventId) {
        try {
          await IntegrationService.deleteGoogleCalendarEvent(
            organizationId,
            existing.googleCalendarEventId,
            appointmentId
          );
        } catch (err) {
          console.error('[AppointmentService] Google Calendar event deletion error:', err);
        }
      }

      try {
        const org = await db.getOne('SELECT name FROM organizations WHERE id = $1', [
          organizationId,
        ]);
        await ResendEmailService.sendBookingCancellation({
          appointmentId: existing.id,
          customerName: existing.customerName,
          customerEmail: existing.customerEmail,
          serviceName: existing.serviceName,
          businessName: org?.name || 'ONCEClic Business',
          startTime: existing.startTime,
          organizationId,
        });
      } catch (err) {
        console.error('[AppointmentService] Resend cancellation email error:', err);
      }
    }

    const appt = await this.getAppointmentById(organizationId, appointmentId);
    return appt!;
  }
}
