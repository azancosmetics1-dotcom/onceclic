import { Router, Request, Response } from 'express';
import { authMiddleware } from '../middleware/authMiddleware';
import { tenantIsolationMiddleware } from '../middleware/tenantIsolationMiddleware';
import { requirePermission } from '../middleware/rbacMiddleware';
import { AppointmentService } from '../services/AppointmentService';
import { SalonService } from '../services/SalonService';
import { AppointmentStatus, AvailabilityRule } from '@onceclic/shared';
import { db } from '../db';
import { v4 as uuidv4 } from 'uuid';

const router = Router();

router.use(authMiddleware);
router.use(tenantIsolationMiddleware);

// List appointments
router.get('/', requirePermission('appointments:read'), async (req: Request, res: Response, next) => {
  try {
    const status = req.query.status as AppointmentStatus | undefined;
    const startDate = req.query.startDate as string | undefined;
    const endDate = req.query.endDate as string | undefined;

    const appointments = await AppointmentService.listAppointments({
      organizationId: req.organizationId!,
      status,
      startDate,
      endDate,
    });

    res.json({ success: true, data: appointments });
  } catch (err) {
    next(err);
  }
});

// Query available slots
router.get('/slots', requirePermission('appointments:read'), async (req: Request, res: Response, next) => {
  try {
    const date = req.query.date as string;
    const serviceId = typeof req.query.serviceId === 'string' ? req.query.serviceId.trim() : undefined;
    const serviceName = typeof req.query.serviceName === 'string' ? req.query.serviceName.trim() : undefined;
    let duration = req.query.duration ? parseInt(req.query.duration as string, 10) : 30;
    let parsedPartySize: number | undefined;
    if (req.query.partySize !== undefined && req.query.partySize !== '') {
      const n = Number(req.query.partySize);
      if (!Number.isInteger(n) || n < 1) {
        return res.status(400).json({ success: false, error: 'partySize must be a positive integer.' });
      }
      parsedPartySize = n;
    }

    if (!date) {
      return res.status(400).json({ success: false, error: 'Date parameter (YYYY-MM-DD) is required.' });
    }

    if (serviceId || serviceName) {
      try {
        const meta = await AppointmentService.validateServiceForBookingOrAvailability({
          organizationId: req.organizationId!,
          serviceName,
          serviceId,
        });
        duration = meta.durationMinutes;
      } catch (svcErr: any) {
        return res.status(400).json({
          success: false,
          error: svcErr?.message || 'Requested service is not configured for this organization.',
        });
      }
    }

    const slots = await AppointmentService.getAvailableSlots(req.organizationId!, date, duration, parsedPartySize);
    res.json({ success: true, data: slots, durationMinutes: duration });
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

// Book appointment (enforces configured service duration, operating hours, external calendar check & DB locking)
router.post('/', requirePermission('appointments:manage'), async (req: Request, res: Response, next) => {
  try {
    const {
      serviceId,
      serviceName,
      customerName,
      customerEmail,
      customerPhone,
      startTime,
      endTime,
      notes,
      partySize,
      seatingPreference,
    } = req.body;

    if ((!serviceName && !serviceId) || !customerName || (!customerEmail && !customerPhone) || !startTime) {
      return res.status(400).json({
        success: false,
        error: 'Service, customer name, customer phone or email, and start time are required.',
      });
    }

    const orgRow = await db.getOne<{ business_type?: string }>(
      'SELECT business_type FROM organizations WHERE id = $1',
      [req.organizationId!]
    );
    const settingsRow = await db.getOne<{ industry_type?: string }>(
      'SELECT industry_type FROM business_settings WHERE organization_id = $1',
      [req.organizationId!]
    );
    const effectiveType = `${orgRow?.business_type || ''} ${settingsRow?.industry_type || ''}`.toLowerCase();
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

    const cleanEmail = typeof customerEmail === 'string' ? customerEmail.trim() : '';
    const cleanPhone = typeof customerPhone === 'string' ? customerPhone.trim() : '';
    const effectiveEmail =
      cleanEmail || `${cleanPhone.replace(/[^\d]/g, '') || 'guest'}@manual-booking.onceclic.com`;

    const appointment =
      isRestaurant || resolvedPartySize !== undefined
        ? await SalonService.bookSalonAppointment({
            organizationId: req.organizationId!,
            serviceId,
            serviceName: serviceName || serviceId,
            customerName: String(customerName).trim(),
            customerEmail: effectiveEmail,
            customerPhone: cleanPhone || undefined,
            startTime,
            endTime,
            verifyAvailabilityBeforeInsert: true,
            requireConfiguredService: true,
            partySize: resolvedPartySize,
            seatingPreference: typeof seatingPreference === 'string' ? seatingPreference.trim() : undefined,
            source: 'MANUAL',
            notes,
            userId: req.user?.id,
            dispatchPostBookingSideEffects: true,
          })
        : await AppointmentService.bookAppointment({
            organizationId: req.organizationId!,
            serviceId,
            serviceName: serviceName || serviceId,
            customerName: String(customerName).trim(),
            customerEmail: cleanEmail || undefined,
            customerPhone: cleanPhone || undefined,
            startTime,
            endTime,
            verifyAvailabilityBeforeInsert: true,
            requireConfiguredService: true,
            source: 'MANUAL',
            notes,
            userId: req.user?.id,
          });

    res.status(201).json({ success: true, data: appointment });
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (/already been booked|conflicts with an external calendar|staff member is already booked|not available|don't have capacity|seats reserved/i.test(msg)) {
      return res.status(409).json({ success: false, error: msg });
    }
    if (/unable to verify|calendar.*failed|access token could not be refreshed/i.test(msg)) {
      return res.status(503).json({ success: false, error: msg });
    }
    if (/outside business|outside staff|in the past|not configured|invalid|after start time|required|maximum party size/i.test(msg)) {
      return res.status(400).json({ success: false, error: msg });
    }
    next(err);
  }
});

// Update appointment status
router.patch('/:id/status', requirePermission('appointments:manage'), async (req: Request, res: Response, next) => {
  try {
    const { status } = req.body;
    if (!status || !Object.values(AppointmentStatus).includes(status)) {
      return res.status(400).json({ success: false, error: 'Valid appointment status is required.' });
    }

    const updated = await AppointmentService.updateStatus(
      req.organizationId!,
      req.params.id,
      status as AppointmentStatus,
      req.user?.id
    );

    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
});

// Reschedule appointment
router.patch('/:id/reschedule', requirePermission('appointments:manage'), async (req: Request, res: Response, next) => {
  try {
    const { startTime, endTime } = req.body;
    if (!startTime) {
      return res.status(400).json({ success: false, error: 'New start time is required for rescheduling.' });
    }

    const updated = await AppointmentService.rescheduleAppointment({
      organizationId: req.organizationId!,
      appointmentId: req.params.id,
      newStartTime: startTime,
      newEndTime: endTime,
      userId: req.user?.id,
    });

    res.json({ success: true, message: 'Appointment rescheduled successfully.', data: updated });
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (/Appointment not found/i.test(msg)) {
      return res.status(404).json({ success: false, error: msg });
    }
    if (/already been booked|not available|conflicts with an external calendar|already booked/i.test(msg)) {
      return res.status(409).json({ success: false, error: msg });
    }
    if (/unable to verify|calendar.*failed|unable to synchronize|access token could not be refreshed/i.test(msg)) {
      return res.status(503).json({ success: false, error: msg });
    }
    if (/outside business|outside staff|in the past|invalid/i.test(msg)) {
      return res.status(400).json({ success: false, error: msg });
    }
    next(err);
  }
});

// Cancel appointment
router.post('/:id/cancel', requirePermission('appointments:manage'), async (req: Request, res: Response, next) => {
  try {
    const updated = await AppointmentService.cancelAppointment(
      req.organizationId!,
      req.params.id,
      req.user?.id
    );

    res.json({ success: true, message: 'Appointment cancelled successfully.', data: updated });
  } catch (err) {
    next(err);
  }
});

// Get availability rules
router.get('/rules', requirePermission('appointments:read'), async (req: Request, res: Response, next) => {
  try {
    const rulesRes = await db.query(
      `SELECT id, organization_id as "organizationId", day_of_week as "dayOfWeek",
              start_time as "startTime", end_time as "endTime",
              slot_duration_minutes as "slotDurationMinutes", buffer_minutes as "bufferMinutes",
              is_available as "isAvailable"
       FROM availability_rules
       WHERE organization_id = $1
       ORDER BY day_of_week ASC`,
      [req.organizationId]
    );

    res.json({ success: true, data: rulesRes.rows });
  } catch (err) {
    next(err);
  }
});

// Update availability rules
router.put('/rules', requirePermission('appointments:manage'), async (req: Request, res: Response, next) => {
  try {
    const { rules } = req.body as { rules: AvailabilityRule[] };
    if (!Array.isArray(rules)) {
      return res.status(400).json({ success: false, error: 'Rules array is required.' });
    }

    for (const r of rules) {
      const existing = await db.getOne(
        'SELECT id FROM availability_rules WHERE organization_id = $1 AND day_of_week = $2',
        [req.organizationId, r.dayOfWeek]
      );

      if (existing) {
        await db.execute(
          `UPDATE availability_rules
           SET start_time = $1, end_time = $2, slot_duration_minutes = $3,
               buffer_minutes = $4, is_available = $5, updated_at = CURRENT_TIMESTAMP
           WHERE id = $6`,
          [r.startTime, r.endTime, r.slotDurationMinutes || 30, r.bufferMinutes || 0, r.isAvailable, existing.id]
        );
      } else {
        await db.execute(
          `INSERT INTO availability_rules (
             id, organization_id, day_of_week, start_time, end_time, slot_duration_minutes, buffer_minutes, is_available, created_at, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
          [
            uuidv4(),
            req.organizationId,
            r.dayOfWeek,
            r.startTime,
            r.endTime,
            r.slotDurationMinutes || 30,
            r.bufferMinutes || 0,
            r.isAvailable,
          ]
        );
      }
    }

    res.json({ success: true, message: 'Availability rules updated successfully.' });
  } catch (err) {
    next(err);
  }
});

export default router;
