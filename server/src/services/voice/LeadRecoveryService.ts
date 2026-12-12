import { v4 as uuidv4 } from 'uuid';
import { db } from '../../db';
import {
  AuditAction,
  ValidatedPreCallIntake,
  VoiceLeadNotificationRecord,
  validateAndNormalizeCustomerName,
  validateAndNormalizeEmailAddress,
  validateAndNormalizePhoneNumber,
} from '@onceclic/shared';
import { AuditService } from '../AuditService';
import { ResendEmailService } from '../ResendEmailService';
import { CallBookingState } from './ModularVoiceService';

export interface LeadRecoveryDispatchResult {
  attempted: boolean;
  emailSent: boolean;
  isSimulated?: boolean;
  skippedBooked?: boolean;
  skippedNoRecipient?: boolean;
  duplicateSuppressed?: boolean;
  recipientEmailConfigured: boolean;
  status: 'SENT' | 'SIMULATED' | 'FAILED' | 'SKIPPED_BOOKED' | 'SKIPPED_NO_RECIPIENT' | 'NOT_APPLICABLE';
  notificationId?: string;
  recipientEmail?: string;
  reason?: string;
  error?: string;
}

export class LeadRecoveryService {
  /**
   * Resolve the trusted business-owner notification email strictly from tenant configuration.
   * Priority:
   *   1. business_settings.notification_email (explicit business notification setting)
   *   2. organizations.email (business contact email)
   * Resolve the explicitly configured business owner notification email for a tenant.
   * Uses ONLY business_settings.notification_email (no silent fallback to organizations.email or user login emails).
   * Never accepts or falls back to arbitrary client-supplied recipients.
   */
  static async resolveTrustedNotificationRecipient(
    organizationId: string
  ): Promise<{ email: string; name?: string; source: 'notification_email' } | null> {
    const org = await db.getOne<{ id: string; name?: string }>(
      'SELECT id, name FROM organizations WHERE id = $1',
      [organizationId]
    );
    if (!org) return null;

    try {
      const settings = await db.getOne<{ notification_email?: string | null }>(
        'SELECT notification_email FROM business_settings WHERE organization_id = $1',
        [organizationId]
      );
      if (settings?.notification_email) {
        const check = validateAndNormalizeEmailAddress(settings.notification_email);
        if (check.valid && check.value) {
          return {
            email: check.value,
            name: org.name || undefined,
            source: 'notification_email',
          };
        }
      }
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (!(err?.code === '42703' || /column\s+.*notification_email/i.test(msg))) {
        throw err;
      }
    }

    return null;
  }

  /**
   * Determine if a confirmed/requested appointment exists for this tenant-scoped voice call session.
   */
  static async findBookedAppointmentForSession(
    organizationId: string,
    callId: string
  ): Promise<{ id: string; serviceName: string; startTime: string; status: string } | null> {
    if (!organizationId || !callId) return null;
    const rows = await db.query<{
      id: string;
      service_name: string;
      start_time: string;
      status: string;
    }>(
      `SELECT id, service_name, start_time, status
       FROM appointments
       WHERE organization_id = $1 AND conversation_id = $2`,
      [organizationId, callId]
    );

    const active = (rows.rows || []).find(
      (r) => r.status === 'CONFIRMED' || r.status === 'REQUESTED'
    );
    if (!active) return null;
    return {
      id: active.id,
      serviceName: active.service_name,
      startTime: active.start_time,
      status: active.status,
    };
  }

  /**
   * Process lead recovery idempotently when a voice session ends (expiry, disconnect, or reconciliation).
   * - Never sends an unbooked lead email if an appointment was booked for this session.
   * - Enforces database-level uniqueness by call_id so duplicate end events never send duplicate emails.
   * - Strictly isolates data by organizationId.
   * - Handles missing recipient or email provider failures safely without crashing cleanup.
   */
  static async processUnbookedSessionLead(params: {
    organizationId: string;
    callId: string;
    reason?: string;
    sessionStartedAt?: string;
    bookingState?: CallBookingState;
    intake?: ValidatedPreCallIntake;
    sessionMetadata?: Record<string, any> | null;
  }): Promise<LeadRecoveryDispatchResult> {
    const { organizationId, callId } = params;
    if (!organizationId || !callId) {
      return {
        attempted: false,
        emailSent: false,
        recipientEmailConfigured: false,
        status: 'NOT_APPLICABLE',
        reason: 'Missing organizationId or callId',
      };
    }

    // 1. Check whether an appointment succeeded in this tenant session
    const bookedRow = await this.findBookedAppointmentForSession(organizationId, callId);
    const metaIntake: ValidatedPreCallIntake | undefined =
      params.intake || params.sessionMetadata?.intake || undefined;
    const bookedInState = Boolean(
      params.bookingState?.bookingConfirmed ||
      params.bookingState?.appointmentId ||
      params.sessionMetadata?.bookedAppointmentId
    );

    if (bookedRow || bookedInState) {
      return {
        attempted: false,
        emailSent: false,
        skippedBooked: true,
        recipientEmailConfigured: true,
        status: 'SKIPPED_BOOKED',
        reason: 'Appointment was successfully booked during the session.',
      };
    }

    // 2. Collect strictly validated customer & intake details scoped strictly to this tenant session
    const state = params.bookingState;
    const rawName = state?.customerName || metaIntake?.customerName || '';
    const nameCheck = validateAndNormalizeCustomerName(rawName);
    const customerName = nameCheck.valid && nameCheck.value ? nameCheck.value : '';

    const rawPhone = state?.customerPhone || metaIntake?.customerPhone;
    const phoneCheck = validateAndNormalizePhoneNumber(rawPhone);
    const customerPhone = phoneCheck.valid && phoneCheck.value ? phoneCheck.value : undefined;

    const rawEmail = state?.customerEmail || metaIntake?.customerEmail;
    const emailCheck = validateAndNormalizeEmailAddress(rawEmail);
    const customerEmail = emailCheck.valid && emailCheck.value ? emailCheck.value : undefined;

    if (!customerName && !customerPhone && !customerEmail) {
      return {
        attempted: false,
        emailSent: false,
        recipientEmailConfigured: false,
        status: 'NOT_APPLICABLE',
        reason: 'No customer intake or contact information present on session.',
      };
    }

    const serviceId = state?.serviceId || metaIntake?.serviceId || undefined;
    const serviceName = state?.serviceName || metaIntake?.serviceName || undefined;
    const preferredDate = state?.dateStr || metaIntake?.preferredDate || undefined;
    const preferredTime =
      state?.timeStr ||
      state?.requestedTimeDisplay ||
      metaIntake?.preferredTimeDisplay ||
      metaIntake?.preferredTimeHhmm ||
      undefined;

    const additionalNotes: string[] = [];
    if (
      state?.customerPhone &&
      metaIntake?.customerPhone &&
      state.customerPhone !== metaIntake.customerPhone
    ) {
      additionalNotes.push(`Updated phone during call: ${state.customerPhone}`);
    } else if (state?.customerPhone && !metaIntake?.customerPhone) {
      additionalNotes.push(`Phone provided during call: ${state.customerPhone}`);
    }
    if (
      state?.customerEmail &&
      metaIntake?.customerEmail &&
      state.customerEmail.toLowerCase() !== metaIntake.customerEmail.toLowerCase()
    ) {
      additionalNotes.push(`Updated email during call: ${state.customerEmail}`);
    } else if (state?.customerEmail && !metaIntake?.customerEmail) {
      additionalNotes.push(`Email provided during call: ${state.customerEmail}`);
    }

    const bookingAttempted = Boolean(
      state?.bookingAttempted ||
      params.sessionMetadata?.bookingAttempted ||
      state?.dateStr ||
      state?.requestedTimeDisplay ||
      state?.awaitingSlotSelection ||
      state?.awaitingBookingConfirmation ||
      state?.availableSlots?.length ||
      metaIntake?.preferredDate ||
      metaIntake?.preferredTimeHhmm
    );

    const endReason = params.reason || 'MAX_DURATION_EXCEEDED';
    const bookingStatus = state?.bookingStatus || 'NOT_BOOKED';
    const incompleteReason = this.describeIncompleteReason({
      endReason,
      bookingStatus,
      state,
      metaIntake,
    });
    const sessionTimestamp = params.sessionStartedAt || new Date().toISOString();

    // 3. Atomic idempotency check & claim on voice_lead_notifications (UNIQUE by call_id)
    try {
      const existing = await db.getOne<any>(
        'SELECT id, organization_id, status, recipient_email, error_message, failure_reason FROM voice_lead_notifications WHERE call_id = $1',
        [callId]
      );
      if (existing) {
        if (existing.organization_id !== organizationId) {
          throw new Error('Tenant isolation violation on lead recovery notification.');
        }
        return {
          attempted: false,
          duplicateSuppressed: true,
          emailSent: existing.status === 'SENT',
          isSimulated: existing.status === 'SIMULATED',
          skippedBooked: existing.status === 'SKIPPED_BOOKED',
          skippedNoRecipient: existing.status === 'SKIPPED_NO_RECIPIENT',
          recipientEmailConfigured: Boolean(existing.recipient_email),
          status: existing.status,
          notificationId: existing.id,
          recipientEmail: existing.recipient_email || undefined,
          reason: existing.failure_reason || undefined,
          error: existing.error_message || undefined,
        };
      }
    } catch (err: any) {
      if (err?.message?.includes('Tenant isolation')) throw err;
    }

    const notificationId = uuidv4();
    let claimed = false;
    try {
      const insertRes = await db.query(
        `INSERT INTO voice_lead_notifications (
           id, organization_id, call_id, status, customer_name, customer_phone, customer_email,
           service_id, service_name, preferred_date, preferred_time, session_timestamp,
           booking_attempted, booking_status, failure_reason, created_at, updated_at
         ) VALUES ($1, $2, $3, 'FAILED', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'PENDING_DISPATCH', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
         ON CONFLICT DO NOTHING`,
        [
          notificationId,
          organizationId,
          callId,
          customerName || 'Website Visitor',
          customerPhone || null,
          customerEmail || null,
          serviceId || null,
          serviceName || null,
          preferredDate || null,
          preferredTime || null,
          sessionTimestamp,
          bookingAttempted,
          bookingStatus,
        ]
      );
      claimed = (insertRes?.rowCount ?? 1) > 0;
    } catch (claimErr: any) {
      const msg = String(claimErr?.message || '');
      if (claimErr?.code === '23505' || /duplicate key|uq_voice_lead_notif_call_id/i.test(msg)) {
        return {
          attempted: false,
          duplicateSuppressed: true,
          emailSent: false,
          recipientEmailConfigured: false,
          status: 'FAILED',
          reason: 'Lead notification already processed for this call.',
        };
      }
      if (!(claimErr?.code === '42P01' || /relation\s+.*voice_lead_notifications.*\s+does not exist/i.test(msg))) {
        console.warn('[LeadRecoveryService] Claim warning:', msg);
      }
      claimed = true; // Still attempt safe fallback if table not migrated yet
    }

    if (!claimed) {
      const existing = await db.getOne<any>(
        'SELECT id, organization_id, status, recipient_email, error_message, failure_reason FROM voice_lead_notifications WHERE call_id = $1',
        [callId]
      );
      return {
        attempted: false,
        duplicateSuppressed: true,
        emailSent: existing?.status === 'SENT',
        isSimulated: existing?.status === 'SIMULATED',
        recipientEmailConfigured: Boolean(existing?.recipient_email),
        status: existing?.status || 'FAILED',
        notificationId: existing?.id,
        recipientEmail: existing?.recipient_email || undefined,
      };
    }

    // 4. Load tenant organization name & timezone (strictly scoped by organizationId)
    const org = await db.getOne<{ id: string; name?: string; timezone?: string }>(
      'SELECT id, name, timezone FROM organizations WHERE id = $1',
      [organizationId]
    );
    const businessName = org?.name || 'ONCEClic Business';
    const timezone = org?.timezone || 'UTC';

    // 5. Resolve trusted business-owner notification recipient (explicitly configured only)
    const recipient = await this.resolveTrustedNotificationRecipient(organizationId);
    if (!recipient || !recipient.email) {
      const failureReason = 'NO_VALID_OWNER_NOTIFICATION_EMAIL';
      const errorMessage =
        'No valid business owner notification email is configured in Settings. Lead recovery email was skipped.';
      console.warn(`[LeadRecoveryService] ${errorMessage} (org=${organizationId}, callId=${callId})`);

      await this.updateNotificationRecord(callId, {
        status: 'SKIPPED_NO_RECIPIENT',
        recipientEmail: null,
        failureReason,
        errorMessage,
      });

      await AuditService.log({
        organizationId,
        action: AuditAction.VOICE_LEAD_RECOVERY_FAILED,
        entityType: 'VOICE_LEAD_NOTIFICATION',
        entityId: notificationId,
        metadata: {
          callId,
          status: 'SKIPPED_NO_RECIPIENT',
          failureReason,
          errorMessage,
        },
      });

      return {
        attempted: false,
        emailSent: false,
        skippedNoRecipient: true,
        recipientEmailConfigured: false,
        status: 'SKIPPED_NO_RECIPIENT',
        notificationId,
        reason: failureReason,
        error: errorMessage,
      };
    }

    // 6. Send email safely — handle delivery failures without crashing session cleanup
    try {
      const dispatch = await ResendEmailService.sendOwnerVoiceLeadRecoveryAlert({
        ownerEmail: recipient.email,
        ownerName: recipient.name,
        organizationId,
        businessName,
        callId,
        customerName: customerName || 'Website Visitor',
        customerPhone,
        customerEmail,
        serviceName,
        preferredDate,
        preferredTime,
        sessionTimestamp,
        timezone,
        bookingAttempted,
        bookingStatus,
        incompleteReason,
        additionalContactsSummary: additionalNotes.length > 0 ? additionalNotes.join('; ') : undefined,
      });

      if (!dispatch.success) {
        const errorMessage = dispatch.error || 'Email delivery provider rejected the notification.';
        console.error(
          `[LeadRecoveryService] Email delivery failed for org=${organizationId}, callId=${callId}: ${errorMessage}`
        );

        await this.updateNotificationRecord(callId, {
          status: 'FAILED',
          recipientEmail: recipient.email,
          failureReason: 'EMAIL_DELIVERY_FAILED',
          errorMessage,
        });

        await AuditService.log({
          organizationId,
          action: AuditAction.VOICE_LEAD_RECOVERY_FAILED,
          entityType: 'VOICE_LEAD_NOTIFICATION',
          entityId: notificationId,
          metadata: {
            callId,
            to: recipient.email,
            failureReason: 'EMAIL_DELIVERY_FAILED',
            error: errorMessage,
          },
        });

        return {
          attempted: true,
          emailSent: false,
          recipientEmailConfigured: true,
          status: 'FAILED',
          notificationId,
          recipientEmail: recipient.email,
          reason: 'EMAIL_DELIVERY_FAILED',
          error: errorMessage,
        };
      }

      const finalStatus = dispatch.isSimulated ? 'SIMULATED' : 'SENT';
      await this.updateNotificationRecord(callId, {
        status: finalStatus,
        recipientEmail: recipient.email,
        failureReason: dispatch.isSimulated ? 'SIMULATED_NO_LIVE_EMAIL_KEY' : null,
        errorMessage: null,
        providerMessageId: dispatch.id || null,
      });

      await AuditService.log({
        organizationId,
        action: AuditAction.VOICE_LEAD_RECOVERY_SENT,
        entityType: 'VOICE_LEAD_NOTIFICATION',
        entityId: notificationId,
        metadata: {
          callId,
          to: recipient.email,
          recipientSource: recipient.source,
          dispatchId: dispatch.id,
          isSimulated: Boolean(dispatch.isSimulated),
        },
      });

      return {
        attempted: true,
        emailSent: !dispatch.isSimulated,
        isSimulated: Boolean(dispatch.isSimulated),
        recipientEmailConfigured: true,
        status: finalStatus,
        notificationId,
        recipientEmail: recipient.email,
      };
    } catch (err: any) {
      const errorMessage = err?.message || 'Unexpected exception while sending owner lead notification.';
      console.error(
        `[LeadRecoveryService] Exception dispatching lead recovery for org=${organizationId}, callId=${callId}: ${errorMessage}`
      );

      await this.updateNotificationRecord(callId, {
        status: 'FAILED',
        recipientEmail: recipient.email,
        failureReason: 'EMAIL_DELIVERY_EXCEPTION',
        errorMessage,
      });

      await AuditService.log({
        organizationId,
        action: AuditAction.VOICE_LEAD_RECOVERY_FAILED,
        entityType: 'VOICE_LEAD_NOTIFICATION',
        entityId: notificationId,
        metadata: {
          callId,
          to: recipient.email,
          failureReason: 'EMAIL_DELIVERY_EXCEPTION',
          error: errorMessage,
        },
      });

      return {
        attempted: true,
        emailSent: false,
        recipientEmailConfigured: true,
        status: 'FAILED',
        notificationId,
        recipientEmail: recipient.email,
        reason: 'EMAIL_DELIVERY_EXCEPTION',
        error: errorMessage,
      };
    }
  }

  private static describeIncompleteReason(params: {
    endReason: string;
    bookingStatus: string;
    state?: CallBookingState;
    metaIntake?: ValidatedPreCallIntake;
  }): string {
    if (params.state?.lastFailureReason) {
      return params.state.lastFailureReason;
    }
    if (params.endReason === 'MAX_DURATION_EXCEEDED' || params.endReason === 'RECONCILED_ABANDONED_SESSION') {
      if (params.state?.awaitingBookingConfirmation) {
        return 'The 7-minute voice session ended before the customer gave final booking confirmation.';
      }
      if (params.state?.awaitingSlotSelection) {
        return 'The 7-minute voice session ended while the customer was choosing an available time slot.';
      }
      if (!params.state?.dateStr && !params.metaIntake?.preferredDate) {
        return 'The 7-minute voice session ended before a preferred appointment date was finalized.';
      }
      return 'The 7-minute voice session limit expired before the appointment was completed.';
    }
    return `Voice session ended (${params.endReason}) before the appointment was completed.`;
  }

  private static async updateNotificationRecord(
    callId: string,
    updates: {
      status: 'SENT' | 'SIMULATED' | 'FAILED' | 'SKIPPED_NO_RECIPIENT';
      recipientEmail: string | null;
      failureReason: string | null;
      errorMessage: string | null;
      providerMessageId?: string | null;
    }
  ): Promise<void> {
    try {
      await db.execute(
        `UPDATE voice_lead_notifications
         SET status = $1,
             recipient_email = $2,
             failure_reason = $3,
             error_message = $4,
             provider_message_id = $5,
             updated_at = CURRENT_TIMESTAMP
         WHERE call_id = $6`,
        [
          updates.status,
          updates.recipientEmail,
          updates.failureReason,
          updates.errorMessage,
          updates.providerMessageId ?? null,
          callId,
        ]
      );
    } catch {
      // Safe no-op if migration not applied yet
    }
  }

  static async listForOrganization(
    organizationId: string,
    limit: number = 30
  ): Promise<VoiceLeadNotificationRecord[]> {
    try {
      const res = await db.query<any>(
        `SELECT id, organization_id as "organizationId", call_id as "callId",
                recipient_email as "recipientEmail", status,
                customer_name as "customerName", customer_phone as "customerPhone",
                customer_email as "customerEmail", service_id as "serviceId",
                service_name as "serviceName", preferred_date as "preferredDate",
                preferred_time as "preferredTime", session_timestamp as "sessionTimestamp",
                booking_attempted as "bookingAttempted", booking_status as "bookingStatus",
                failure_reason as "failureReason", provider_message_id as "providerMessageId",
                error_message as "errorMessage", created_at as "createdAt", updated_at as "updatedAt"
         FROM voice_lead_notifications
         WHERE organization_id = $1
         ORDER BY created_at DESC
         LIMIT $2`,
        [organizationId, limit]
      );
      return res.rows || [];
    } catch {
      return [];
    }
  }
}
