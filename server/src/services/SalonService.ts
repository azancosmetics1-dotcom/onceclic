import { db } from '../db';
import { AppointmentService, isGenuineServiceId } from './AppointmentService';
import { AuditService } from './AuditService';
import { IntegrationService } from './IntegrationService';
import { AuditAction } from '@onceclic/shared';
import {
  getDateStrWeekday,
  getLocalDayUtcBounds,
  isValidDateStr,
  normalizeTimezone,
  zonedLocalTimeToUtc,
} from '../utils/timezone';
import { v4 as uuidv4 } from 'uuid';

// ─── Types ───────────────────────────────────────────────────────────────────

export interface SalonServiceRecord {
  id: string;
  organizationId: string;
  name: string;
  description?: string;
  price: number;
  durationMinutes: number;
  category?: string;
  isActive: boolean;
  instructions?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SalonStaffRecord {
  id: string;
  organizationId: string;
  name: string;
  phone?: string;
  email?: string;
  isActive: boolean;
  workingDays: number[];
  workingHoursStart: string;
  workingHoursEnd: string;
  createdAt: string;
  updatedAt: string;
}

export interface AvailableSlot {
  startTime: string;
  endTime: string;
  available: boolean;
}

// ─── SalonService ─────────────────────────────────────────────────────────────

export class SalonService {
  // ── Helpers ──────────────────────────────────────────────────────────────

  private static formatService(row: any): SalonServiceRecord {
    return {
      id: row.id,
      organizationId: row.organization_id ?? row.organizationId,
      name: row.name,
      description: row.description,
      price: parseFloat(row.price),
      durationMinutes: row.duration_minutes ?? row.durationMinutes,
      category: row.category,
      isActive: row.is_active ?? row.isActive,
      instructions: row.instructions,
      createdAt:
        row.created_at instanceof Date
          ? row.created_at.toISOString()
          : String(row.created_at ?? row.createdAt),
      updatedAt:
        row.updated_at instanceof Date
          ? row.updated_at.toISOString()
          : String(row.updated_at ?? row.updatedAt),
    };
  }

  private static formatStaff(row: any): SalonStaffRecord {
    let workingDays: number[] = [];
    const wd = row.working_days ?? row.workingDays;
    if (Array.isArray(wd)) {
      workingDays = wd.map(Number);
    } else if (typeof wd === 'string') {
      try {
        workingDays = JSON.parse(wd).map(Number);
      } catch {
        workingDays = [];
      }
    }

    return {
      id: row.id,
      organizationId: row.organization_id ?? row.organizationId,
      name: row.name,
      phone: row.phone,
      email: row.email,
      isActive: row.is_active ?? row.isActive,
      workingDays,
      workingHoursStart: row.working_hours_start ?? row.workingHoursStart,
      workingHoursEnd: row.working_hours_end ?? row.workingHoursEnd,
      createdAt:
        row.created_at instanceof Date
          ? row.created_at.toISOString()
          : String(row.created_at ?? row.createdAt),
      updatedAt:
        row.updated_at instanceof Date
          ? row.updated_at.toISOString()
          : String(row.updated_at ?? row.updatedAt),
    };
  }

  // ── Services ──────────────────────────────────────────────────────────────

  static async createService(
    orgId: string,
    params: {
      name: string;
      description?: string;
      price?: number;
      durationMinutes?: number;
      category?: string;
      isActive?: boolean;
      instructions?: string;
    }
  ): Promise<SalonServiceRecord> {
    const id = uuidv4();
    const row = await db.getOne(
      `INSERT INTO salon_services
         (id, organization_id, name, description, price, duration_minutes, category, is_active, instructions, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
       RETURNING *`,
      [
        id,
        orgId,
        params.name,
        params.description ?? null,
        params.price ?? 0,
        params.durationMinutes ?? 30,
        params.category ?? null,
        params.isActive !== undefined ? params.isActive : true,
        params.instructions ?? null,
      ]
    );
    return this.formatService(row!);
  }

  static async listServices(orgId: string): Promise<SalonServiceRecord[]> {
    const result = await db.query(
      `SELECT * FROM salon_services WHERE organization_id = $1 ORDER BY created_at ASC`,
      [orgId]
    );
    return result.rows.map((r) => this.formatService(r));
  }

  static async getService(orgId: string, id: string): Promise<SalonServiceRecord | null> {
    const row = await db.getOne(
      `SELECT * FROM salon_services WHERE organization_id = $1 AND id = $2`,
      [orgId, id]
    );
    return row ? this.formatService(row) : null;
  }

  static async updateService(
    orgId: string,
    id: string,
    params: {
      name?: string;
      description?: string;
      price?: number;
      durationMinutes?: number;
      category?: string;
      isActive?: boolean;
      instructions?: string;
    }
  ): Promise<SalonServiceRecord> {
    const sets: string[] = [];
    const values: any[] = [];
    let idx = 1;

    if (params.name !== undefined) { sets.push(`name = $${idx++}`); values.push(params.name); }
    if (params.description !== undefined) { sets.push(`description = $${idx++}`); values.push(params.description); }
    if (params.price !== undefined) { sets.push(`price = $${idx++}`); values.push(params.price); }
    if (params.durationMinutes !== undefined) { sets.push(`duration_minutes = $${idx++}`); values.push(params.durationMinutes); }
    if (params.category !== undefined) { sets.push(`category = $${idx++}`); values.push(params.category); }
    if (params.isActive !== undefined) { sets.push(`is_active = $${idx++}`); values.push(params.isActive); }
    if (params.instructions !== undefined) { sets.push(`instructions = $${idx++}`); values.push(params.instructions); }

    if (sets.length === 0) {
      const existing = await this.getService(orgId, id);
      if (!existing) throw new Error('Salon service not found.');
      return existing;
    }

    sets.push(`updated_at = CURRENT_TIMESTAMP`);
    values.push(orgId, id);

    const row = await db.getOne(
      `UPDATE salon_services SET ${sets.join(', ')} WHERE organization_id = $${idx++} AND id = $${idx++} RETURNING *`,
      values
    );

    if (!row) throw new Error('Salon service not found.');
    return this.formatService(row);
  }

  static async deleteService(orgId: string, id: string): Promise<void> {
    // Soft-delete: deactivate
    const count = await db.execute(
      `UPDATE salon_services SET is_active = false, updated_at = CURRENT_TIMESTAMP WHERE organization_id = $1 AND id = $2`,
      [orgId, id]
    );
    if (count === 0) throw new Error('Salon service not found.');
  }

  static async deleteStaff(orgId: string, id: string): Promise<void> {
    // Soft-delete: deactivate
    const count = await db.execute(
      `UPDATE salon_staff SET is_active = false, updated_at = CURRENT_TIMESTAMP WHERE organization_id = $1 AND id = $2`,
      [orgId, id]
    );
    if (count === 0) throw new Error('Staff member not found.');
  }

  // ── Staff ─────────────────────────────────────────────────────────────────

  static async createStaff(
    orgId: string,
    params: {
      name: string;
      phone?: string;
      email?: string;
      isActive?: boolean;
      workingDays?: number[];
      workingHoursStart?: string;
      workingHoursEnd?: string;
    }
  ): Promise<SalonStaffRecord> {
    const id = uuidv4();
    const row = await db.getOne(
      `INSERT INTO salon_staff
         (id, organization_id, name, phone, email, is_active, working_days, working_hours_start, working_hours_end, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
       RETURNING *`,
      [
        id,
        orgId,
        params.name,
        params.phone ?? null,
        params.email ?? null,
        params.isActive !== undefined ? params.isActive : true,
        JSON.stringify(params.workingDays ?? [1, 2, 3, 4, 5, 6]),
        params.workingHoursStart ?? '09:00',
        params.workingHoursEnd ?? '18:00',
      ]
    );
    return this.formatStaff(row!);
  }

  static async listStaff(orgId: string): Promise<SalonStaffRecord[]> {
    const result = await db.query(
      `SELECT * FROM salon_staff WHERE organization_id = $1 ORDER BY created_at ASC`,
      [orgId]
    );
    return result.rows.map((r) => this.formatStaff(r));
  }

  static async getStaff(orgId: string, id: string): Promise<SalonStaffRecord | null> {
    const row = await db.getOne(
      `SELECT * FROM salon_staff WHERE organization_id = $1 AND id = $2`,
      [orgId, id]
    );
    return row ? this.formatStaff(row) : null;
  }

  static async updateStaff(
    orgId: string,
    id: string,
    params: {
      name?: string;
      phone?: string;
      email?: string;
      isActive?: boolean;
      workingDays?: number[];
      workingHoursStart?: string;
      workingHoursEnd?: string;
    }
  ): Promise<SalonStaffRecord> {
    const sets: string[] = [];
    const values: any[] = [];
    let idx = 1;

    if (params.name !== undefined) { sets.push(`name = $${idx++}`); values.push(params.name); }
    if (params.phone !== undefined) { sets.push(`phone = $${idx++}`); values.push(params.phone); }
    if (params.email !== undefined) { sets.push(`email = $${idx++}`); values.push(params.email); }
    if (params.isActive !== undefined) { sets.push(`is_active = $${idx++}`); values.push(params.isActive); }
    if (params.workingDays !== undefined) { sets.push(`working_days = $${idx++}`); values.push(JSON.stringify(params.workingDays)); }
    if (params.workingHoursStart !== undefined) { sets.push(`working_hours_start = $${idx++}`); values.push(params.workingHoursStart); }
    if (params.workingHoursEnd !== undefined) { sets.push(`working_hours_end = $${idx++}`); values.push(params.workingHoursEnd); }

    if (sets.length === 0) {
      const existing = await this.getStaff(orgId, id);
      if (!existing) throw new Error('Staff member not found.');
      return existing;
    }

    sets.push(`updated_at = CURRENT_TIMESTAMP`);
    values.push(orgId, id);

    const row = await db.getOne(
      `UPDATE salon_staff SET ${sets.join(', ')} WHERE organization_id = $${idx++} AND id = $${idx++} RETURNING *`,
      values
    );

    if (!row) throw new Error('Staff member not found.');
    return this.formatStaff(row);
  }

  // ── Staff-Service Qualifications ──────────────────────────────────────────

  static async assignServiceToStaff(orgId: string, staffId: string, serviceId: string): Promise<void> {
    // Verify both belong to org
    const staff = await this.getStaff(orgId, staffId);
    if (!staff) throw new Error('Staff member not found.');
    const service = await this.getService(orgId, serviceId);
    if (!service) throw new Error('Salon service not found.');

    await db.execute(
      `INSERT INTO salon_staff_services (staff_id, service_id, organization_id, created_at)
       VALUES ($1, $2, $3, CURRENT_TIMESTAMP)
       ON CONFLICT (staff_id, service_id) DO NOTHING`,
      [staffId, serviceId, orgId]
    );
  }

  static async removeServiceFromStaff(orgId: string, staffId: string, serviceId: string): Promise<void> {
    const count = await db.execute(
      `DELETE FROM salon_staff_services
       WHERE organization_id = $1 AND staff_id = $2 AND service_id = $3`,
      [orgId, staffId, serviceId]
    );
    if (count === 0) throw new Error('Staff-service assignment not found.');
  }

  static async getStaffServices(orgId: string, staffId: string): Promise<SalonServiceRecord[]> {
    const result = await db.query(
      `SELECT ss.*
       FROM salon_services ss
       INNER JOIN salon_staff_services sss ON sss.service_id = ss.id
       WHERE sss.organization_id = $1 AND sss.staff_id = $2
       ORDER BY ss.name ASC`,
      [orgId, staffId]
    );
    return result.rows.map((r) => this.formatService(r));
  }

  // ── Staff Availability ────────────────────────────────────────────────────

  static async getStaffAvailability(
    orgId: string,
    staffId: string,
    dateStr: string,
    durationMinutes: number = 30
  ): Promise<AvailableSlot[]> {
    const staff = await this.getStaff(orgId, staffId);
    if (!staff || !staff.isActive) return [];

    if (!isValidDateStr(dateStr)) {
      throw new Error('Invalid date format. Expected valid YYYY-MM-DD calendar date.');
    }

    const org = await db.getOne<{ timezone?: string }>('SELECT timezone FROM organizations WHERE id = $1', [orgId]);
    const tz = normalizeTimezone(org?.timezone);
    const dayOfWeek = getDateStrWeekday(dateStr); // 0=Sun..6=Sat

    // Check if staff works on this day in the business calendar
    if (!staff.workingDays.includes(dayOfWeek)) return [];

    // Parse staff working hours in business local wall clock
    const [startHour, startMin] = staff.workingHoursStart.split(':').map(Number);
    const [endHour, endMin] = staff.workingHoursEnd.split(':').map(Number);
    const startMinutesOfDay = startHour * 60 + startMin;
    const endMinutesOfDay = endHour * 60 + endMin;

    const slotDuration =
      typeof durationMinutes === 'number' && Number.isFinite(durationMinutes) && durationMinutes > 0
        ? Math.round(durationMinutes)
        : 30;

    // Fetch existing appointments for this staff overlapping the local day in org timezone
    const dayBounds = getLocalDayUtcBounds(dateStr, tz);
    if (!dayBounds) return [];
    const { dayStartISO, dayEndISO } = dayBounds;

    const existingAppts = await db.query(
      `SELECT start_time, end_time FROM appointments
       WHERE organization_id = $1
         AND staff_id = $2
         AND status IN ('CONFIRMED', 'REQUESTED')
         AND start_time <= $4 AND end_time >= $3`,
      [orgId, staffId, dayStartISO, dayEndISO]
    );

    const bookedIntervals: Array<{ start: number; end: number }> = existingAppts.rows.map((a: any) => ({
      start: new Date(a.start_time).getTime(),
      end: new Date(a.end_time).getTime(),
    }));

    // Include native org-wide and staff-specific calendar blocks / holidays
    const nativeBlocks = await AppointmentService.getBlockingCalendarIntervals(
      orgId,
      dayStartISO,
      dayEndISO,
      staffId
    );
    if (nativeBlocks.length > 0) {
      bookedIntervals.push(...nativeBlocks);
    }

    // Optional external calendar busy periods (non-blocking best-effort)
    try {
      const gcalBusy = await IntegrationService.getGoogleCalendarBusyPeriods(orgId, dayStartISO, dayEndISO);
      if (gcalBusy && gcalBusy.length > 0) {
        bookedIntervals.push(...gcalBusy);
      }
    } catch (err) {
      console.warn('[SalonService] Non-blocking external calendar check failed during staff availability:', err);
    }

    // Generate slots in org's timezone -> UTC instants
    const slots: AvailableSlot[] = [];
    let currentMin = startMinutesOfDay;

    while (currentMin + slotDuration <= endMinutesOfDay) {
      const slotStartHour = Math.floor(currentMin / 60);
      const slotStartMinute = currentMin % 60;
      const zonedStart = zonedLocalTimeToUtc(dateStr, slotStartHour, slotStartMinute, tz);

      if (zonedStart.ok) {
        for (const opt of zonedStart.options) {
          const slotStartMs = new Date(opt.utcIso).getTime();
          const slotEndMs = slotStartMs + slotDuration * 60000;
          const slotEndISO = new Date(slotEndMs).toISOString();

          const hasConflict = bookedIntervals.some(
            (booked) => slotStartMs < booked.end && slotEndMs > booked.start
          );
          const isPast = slotStartMs <= Date.now();

          slots.push({
            startTime: opt.utcIso,
            endTime: slotEndISO,
            available: !hasConflict && !isPast,
          });
        }
      }

      currentMin += slotDuration;
    }

    return slots;
  }

  // ── Book Salon Appointment ────────────────────────────────────────────────

  static async bookSalonAppointment(params: {
    organizationId: string;
    staffId?: string;
    serviceId?: string;
    serviceName: string;
    customerName: string;
    customerEmail: string;
    customerPhone?: string;
    startTime: string;
    endTime?: string;
    notes?: string;
    partySize?: number;
    seatingPreference?: string;
    durationMinutes?: number;
    verifyAvailabilityBeforeInsert?: boolean;
    requireConfiguredService?: boolean;
    allowUnconfiguredTableReservation?: boolean;
    dispatchPostBookingSideEffects?: boolean;
    deferPostBookingSideEffects?: boolean;
    userId?: string;
    conversationId?: string;
    source?: 'AI' | 'MANUAL';
  }): Promise<any> {
    const {
      organizationId,
      staffId,
      serviceId,
      serviceName,
      customerName,
      customerEmail,
      customerPhone,
      startTime,
      notes,
      partySize,
      seatingPreference,
      conversationId,
      source = 'AI',
    } = params;

    const startMs = new Date(startTime).getTime();
    if (isNaN(startMs)) {
      throw new Error('Invalid appointment start time format.');
    }
    const normalizedStartTime = new Date(startMs).toISOString();

    const org = await db.getOne<{ name?: string; business_type?: string; timezone?: string }>(
      'SELECT name, business_type, timezone FROM organizations WHERE id = $1',
      [organizationId]
    );
    const timezone = normalizeTimezone(org?.timezone);

    const meta = await AppointmentService.validateServiceForBookingOrAvailability({
      organizationId,
      serviceName,
      serviceId,
      explicitDurationMinutes: params.requireConfiguredService ? undefined : params.durationMinutes,
      allowUnconfiguredTableReservation: params.allowUnconfiguredTableReservation,
      partySize,
    });

    const effectiveServiceName = meta.matchedConfigured && meta.serviceName ? meta.serviceName : serviceName;
    const resolvedDuration =
      params.durationMinutes !== undefined && Number.isFinite(params.durationMinutes) && params.durationMinutes > 0 && !(meta.hasConfiguredServices && meta.matchedConfigured)
        ? params.durationMinutes
        : meta.durationMinutes;
    const endTime =
      params.endTime && !(meta.hasConfiguredServices && meta.matchedConfigured)
        ? new Date(params.endTime).toISOString()
        : new Date(startMs + Math.round(resolvedDuration) * 60000).toISOString();

    const endMs = new Date(endTime).getTime();
    if (isNaN(endMs) || endMs <= startMs) {
      throw new Error('Appointment end time must be after start time.');
    }

    if (params.verifyAvailabilityBeforeInsert) {
      await AppointmentService.verifySlotWithinHoursAndExternalCalendar({
        organizationId,
        startMs,
        endMs,
        timezone,
        staffId: staffId || null,
      });
    }

    let bookedRow: any;
    const lockScopeKey = staffId
      ? `appt_staff:${organizationId}:${staffId}`
      : partySize !== undefined && partySize !== null
      ? `appt_rest:${organizationId}`
      : `appt_org:${organizationId}`;

    try {
      bookedRow = await db.withTransaction(async (tx) => {
        // Acquire advisory lock FIRST so calendar block & overlap reads serialize atomically
        await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [lockScopeKey]);

        // Atomic native calendar block & holiday check (org-wide + staff-specific if staffId provided)
        await AppointmentService.assertNoCalendarBlockConflict(
          organizationId,
          normalizedStartTime,
          endTime,
          staffId || null,
          tx
        );

        // BOOKING MODEL:
        //   1. Staff-assigned (staffId provided): Check staff overlap under staff lock.
        //   2. Restaurant (partySize provided, staffId null): Check total party capacity under restaurant lock.
        //   3. Unassigned (both null): Check org-level overlap + buffer under org lock.
        if (staffId) {
          const staffConflict = await tx.getOne(
            `SELECT id FROM appointments
             WHERE organization_id = $1
               AND staff_id = $2
               AND status IN ('CONFIRMED', 'REQUESTED')
               AND start_time < $3
               AND end_time > $4
             FOR UPDATE`,
            [organizationId, staffId, endTime, normalizedStartTime]
          );
          if (staffConflict) {
            throw new Error('The requested staff member is already booked at this time.');
          }
        } else if (partySize !== undefined && partySize !== null) {
          const requestedParty = Number(partySize);
          if (!Number.isFinite(requestedParty) || requestedParty < 1) {
            throw new Error('Invalid party size.');
          }
          const bookingSettings = await tx.getOne<{ reservation_settings: any }>(
            'SELECT reservation_settings FROM business_settings WHERE organization_id = $1',
            [organizationId]
          );
          let maxConcurrentGuests = 20;
          if (bookingSettings?.reservation_settings) {
            try {
              const rs =
                typeof bookingSettings.reservation_settings === 'string'
                  ? JSON.parse(bookingSettings.reservation_settings)
                  : bookingSettings.reservation_settings;
              maxConcurrentGuests = rs?.maxPartySize || rs?.max_party_size || 20;
            } catch {}
          }
          if (requestedParty > maxConcurrentGuests) {
            throw new Error(`Maximum party size is ${maxConcurrentGuests}. Please contact us for larger groups.`);
          }
          const overlapping = await tx.query<{ party_size: any }>(
            `SELECT COALESCE(party_size, 1) AS party_size
             FROM appointments
             WHERE organization_id = $1
               AND staff_id IS NULL
               AND status IN ('CONFIRMED', 'REQUESTED')
               AND start_time < $2
               AND end_time > $3
             FOR UPDATE`,
            [organizationId, endTime, normalizedStartTime]
          );
          const currentGuests = overlapping.rows.reduce(
            (sum, row) => sum + (Number(row.party_size) || 1),
            0
          );
          if (currentGuests + requestedParty > maxConcurrentGuests) {
            throw new Error(
              `Sorry, we don't have capacity for a party of ${requestedParty} at that time. We currently have ${currentGuests} of ${maxConcurrentGuests} seats reserved. Please try a different time.`
            );
          }
        } else {
          // Unassigned org-level booking shares exact lock, buffer & conflict check with AppointmentService
          const bufferMinutes = await AppointmentService.getRuleBufferMinutes(
            organizationId,
            startMs,
            timezone,
            tx
          );
          const bufferedStart = new Date(startMs - bufferMinutes * 60000).toISOString();
          const bufferedEnd = new Date(endMs + bufferMinutes * 60000).toISOString();
          const orgConflict = await tx.getOne(
            `SELECT id FROM appointments
             WHERE organization_id = $1
               AND status IN ('CONFIRMED', 'REQUESTED')
               AND start_time < $2
               AND end_time > $3
             FOR UPDATE`,
            [organizationId, bufferedEnd, bufferedStart]
          );
          if (orgConflict) {
            throw new Error('This appointment slot has already been booked. Please choose another time.');
          }
        }

        // Insert appointment
        const id = uuidv4();
        const persistedServiceId = isGenuineServiceId(meta.serviceId)
          ? meta.serviceId
          : isGenuineServiceId(serviceId)
            ? serviceId.trim()
            : null;
        const row = await tx.getOne(
          `INSERT INTO appointments
             (id, organization_id, service_id, service_name, customer_name, customer_email, customer_phone,
              start_time, end_time, status, notes, staff_id, party_size, seating_preference, conversation_id,
              source, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'CONFIRMED', $10, $11, $12, $13, $14, $15,
                   CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
           RETURNING *`,
          [
            id,
            organizationId,
            persistedServiceId,
            effectiveServiceName,
            customerName,
            customerEmail,
            customerPhone ?? null,
            normalizedStartTime,
            endTime,
            notes ?? null,
            staffId ?? null,
            partySize ?? null,
            seatingPreference ?? null,
            conversationId ?? null,
            source,
          ]
        );

        return row;
      });
    } catch (err: any) {
      if (err?.code === '23P01' || String(err?.message || '').includes('appointments_staff_no_overlap_excl')) {
        throw new Error(
          staffId
            ? 'The requested staff member is already booked at this time.'
            : 'This appointment slot has already been booked. Please choose another time.'
        );
      }
      if (String(err?.message || '').includes('appointments_org_unassigned_no_overlap_excl')) {
        throw new Error('This appointment slot has already been booked. Please choose another time.');
      }
      throw err;
    }

    await AuditService.log({
      organizationId,
      userId: params.userId,
      action: AuditAction.APPOINTMENT_CREATED,
      entityType: 'APPOINTMENT',
      entityId: bookedRow.id,
      metadata: {
        customerName,
        customerEmail,
        customerPhone: customerPhone || undefined,
        partySize: partySize ?? undefined,
        staffId: staffId ?? undefined,
        source,
        startTime: normalizedStartTime,
        endTime,
        durationMinutes: Math.round(resolvedDuration),
        serviceName: effectiveServiceName,
      },
    });

    const normalizedResult = {
      ...bookedRow,
      organizationId: bookedRow.organization_id || organizationId,
      serviceId: bookedRow.service_id || meta.serviceId || serviceId,
      serviceName: bookedRow.service_name || effectiveServiceName,
      customerName: bookedRow.customer_name || customerName,
      customerEmail: bookedRow.customer_email || customerEmail,
      customerPhone: bookedRow.customer_phone ?? customerPhone,
      startTime:
        bookedRow.start_time instanceof Date
          ? bookedRow.start_time.toISOString()
          : String(bookedRow.start_time || normalizedStartTime),
      endTime:
        bookedRow.end_time instanceof Date
          ? bookedRow.end_time.toISOString()
          : String(bookedRow.end_time || endTime),
      durationMinutes: Math.round(resolvedDuration),
      partySize: bookedRow.party_size ?? partySize ?? undefined,
      source,
      status: bookedRow.status || 'CONFIRMED',
      createdAt:
        bookedRow.created_at instanceof Date
          ? bookedRow.created_at.toISOString()
          : String(bookedRow.created_at || new Date().toISOString()),
      updatedAt:
        bookedRow.updated_at instanceof Date
          ? bookedRow.updated_at.toISOString()
          : String(bookedRow.updated_at || new Date().toISOString()),
    };

    if (params.deferPostBookingSideEffects) {
      AppointmentService.enqueuePostBookingSideEffects({
        appointment: normalizedResult,
        organizationId,
        businessName: org?.name || 'ONCEClic Business',
        businessType: org?.business_type || 'services',
        timezone,
        price: meta.price,
        durationMinutes: Math.round(resolvedDuration),
        depositAmount: meta.depositAmount,
        partySize: partySize ?? undefined,
      });
    } else if (params.dispatchPostBookingSideEffects) {
      await AppointmentService.dispatchPostBookingSideEffects({
        appointment: normalizedResult,
        organizationId,
        businessName: org?.name || 'ONCEClic Business',
        businessType: org?.business_type || 'services',
        timezone,
        price: meta.price,
        durationMinutes: Math.round(resolvedDuration),
        depositAmount: meta.depositAmount,
        partySize: partySize ?? undefined,
      });
    }

    return normalizedResult;
  }

  /** Alias matching route handler expectation */
  static async getStaffAvailableSlots(
    orgId: string,
    staffId: string,
    dateStr: string,
    durationMinutes: number = 30
  ): Promise<AvailableSlot[]> {
    return this.getStaffAvailability(orgId, staffId, dateStr, durationMinutes);
  }
}
