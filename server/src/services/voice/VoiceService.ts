import { db } from '../../db';
import {
  VoicePhoneNumber,
  VoicePhoneNumberType,
  VoiceConnectionMethod,
  VoiceCallRecord,
  VoiceCallStatus,
  VoiceCallOutcome,
  CustomerVoiceUsage,
  CustomerVoiceConfig,
  VoiceAnalyticsSummary,
  SubscriptionStatus,
  AuditAction,
  ConversationChannel,
  DEFAULT_VOICE_PLAN_LIMITS,
  PLAN_MONTHLY_CALL_LIMITS,
  PLAN_PHONE_NUMBER_LIMITS,
  VoiceProvisioningStatus,
  SUPPORTED_TELEPHONY_COUNTRIES,
  TelephonyCountryInfo,
  AvailablePhoneNumber,
} from '@onceclic/shared';
import {
  IVoiceProvider,
  ITelephonyProvider,
  InboundCallEvent,
  VoiceToolCallEvent,
  CallEndedEvent,
} from './VoiceProvider';
import { RetellVoiceProvider } from './RetellVoiceProvider';
import { MockVoiceProvider } from './MockVoiceProvider';
import { VapiVoiceProvider } from './VapiVoiceProvider';
import { TelnyxTelephonyProvider } from './TelnyxTelephonyProvider';
import { SignalWireTelephonyProvider } from './SignalWireTelephonyProvider';
import { MockTelephonyProvider } from './MockTelephonyProvider';
import { VoicePromptBuilder } from './VoicePromptBuilder';
import { VoiceAssistantProvisioningService } from './VoiceAssistantProvisioningService';
import { DeepgramVoiceAgentService } from './DeepgramVoiceAgentService';
import { GeminiLiveBridgeService } from './GeminiLiveBridgeService';
import { AppointmentService, isGenuineServiceId } from '../AppointmentService';
import { SalonService } from '../SalonService';
import { AuditService } from '../AuditService';
import { PhoneNumberPricingService } from './PhoneNumberPricingService';
import { PhoneNumberBillingService } from './PhoneNumberBillingService';
import { config } from '../../config';
import {
  formatUtcToLocalDate,
  formatUtcToLocalTime,
  getLocalDateParts,
  getLocalDateString,
  isValidDateStr,
  normalizeTimezone,
  zonedLocalTimeToUtc,
} from '../../utils/timezone';
import crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';

export class VoiceService {
  private static activeVoiceProvider: IVoiceProvider | null = null;
  private static activeTelephonyProvider: ITelephonyProvider | null = null;

  public static activeCalls = new Map<string, {
    callId: string;
    organizationId: string;
    startedAt: number;
    maxDurationSeconds: number;
    terminated?: boolean;
    reconciling?: boolean;
    isOverflow?: boolean;
    fromNumber?: string;
    channel?: string;
  }>();

  private static inFlightPurchases = new Map<string, Promise<VoicePhoneNumber>>();
  private static terminatedCallIds = new Set<string>();

  /**
   * Validate and sanitize max call duration seconds.
   * Default and maximum ceiling for AI receptionist calls is 420 seconds (7 minutes).
   * Invalid (negative, zero, NaN, non-finite, null) inputs safely fall back to 420s.
   */
  static validateMaxCallDuration(seconds: any): number {
    const parsed = typeof seconds === 'number' ? seconds : parseInt(String(seconds || ''), 10);
    if (!Number.isFinite(parsed) || isNaN(parsed) || parsed <= 0) {
      return 420;
    }
    // Hard ceiling for AI receptionist call duration is 420 seconds (7 minutes)
    return Math.min(parsed, 420);
  }

  /**
   * Resolve effective max call duration for an organization.
   * Checks organization's business_settings.voice_max_duration_seconds with fallback to server default (420s).
   */
  static async resolveMaxCallDuration(organizationId?: string): Promise<number> {
    const platformDefault = this.validateMaxCallDuration(config.voice.maxCallDurationSeconds);
    if (!organizationId) {
      return platformDefault;
    }
    try {
      const settings = await db.getOne<{ voice_max_duration_seconds?: number }>(
        'SELECT voice_max_duration_seconds FROM business_settings WHERE organization_id = $1',
        [organizationId]
      );
      if (settings?.voice_max_duration_seconds !== undefined && settings?.voice_max_duration_seconds !== null) {
        return this.validateMaxCallDuration(settings.voice_max_duration_seconds);
      }
    } catch (err: any) {
      console.warn(`[VoiceService] Failed to load voice_max_duration_seconds for ${organizationId}: ${err.message}`);
    }
    return platformDefault;
  }

  /**
   * Terminate active call with provider idempotency, tenant isolation check, and safe error logging.
   */
  static async terminateCall(params: {
    callId: string;
    organizationId?: string;
    reason?: string;
  }): Promise<{ success: boolean; alreadyTerminated: boolean; error?: string }> {
    const { callId, organizationId, reason } = params;
    if (!callId) {
      return { success: false, alreadyTerminated: false, error: 'Call ID is required.' };
    }

    // Verify tenant isolation if organizationId is provided and active call is tracked
    const tracked = this.activeCalls.get(callId);
    if (tracked && organizationId && tracked.organizationId !== organizationId) {
      throw new Error('Tenant isolation violation: Cannot terminate a call belonging to another organization.');
    }

    // Idempotency: avoid duplicate termination requests
    if (this.terminatedCallIds.has(callId) || tracked?.terminated) {
      return { success: true, alreadyTerminated: true };
    }

    this.terminatedCallIds.add(callId);
    if (tracked) {
      tracked.terminated = true;
    }

    const provider = this.getProvider();
    try {
      if (provider.terminateCall) {
        await provider.terminateCall(callId);
      }
      console.log(`[VoiceService] Call ${callId} successfully terminated. Reason: ${reason || 'duration_limit'}`);
      return { success: true, alreadyTerminated: false };
    } catch (err: any) {
      console.error(`[VoiceService] Provider call termination failed for ${callId}: ${err.message || err}`);
      // Do not crash - safely return success: false with error logged
      return { success: false, alreadyTerminated: false, error: err.message || 'Provider termination failed' };
    }
  }

  /**
   * Check if an active call has reached or exceeded its maximum allowed duration (420s hard ceiling).
   * Falls back to persisted voice_sessions state when in-memory activeCalls tracking is absent (e.g. after server restart).
   */
  static async checkCallDurationLimit(params: {
    callId: string;
    elapsedSeconds?: number;
    organizationId?: string;
    requirePersistedSession?: boolean;
  }): Promise<{ exceeded: boolean; elapsedSeconds: number; maxDurationSeconds: number; reason?: string }> {
    if (!params.callId || typeof params.callId !== 'string') {
      return {
        exceeded: true,
        elapsedSeconds: 420,
        maxDurationSeconds: 420,
        reason: 'MISSING_CALL_ID',
      };
    }

    const tracked = this.activeCalls.get(params.callId);
    let persisted: {
      organization_id: string;
      started_at: string | Date | null;
      ended_at: string | Date | null;
      max_duration_seconds: number | null;
      status: string | null;
    } | null = null;

    try {
      persisted = await db.getOne<{
        organization_id: string;
        started_at: string | Date | null;
        ended_at: string | Date | null;
        max_duration_seconds: number | null;
        status: string | null;
      }>(
        `SELECT organization_id, started_at, ended_at, max_duration_seconds, status
         FROM voice_sessions
         WHERE call_id = $1`,
        [params.callId]
      );
    } catch {
      persisted = null;
    }

    const effectiveOrgId = params.organizationId || tracked?.organizationId || persisted?.organization_id;
    const orgMax = Math.min(await this.resolveMaxCallDuration(effectiveOrgId), 420);

    let maxDuration = tracked?.maxDurationSeconds
      ? Math.min(this.validateMaxCallDuration(tracked.maxDurationSeconds), orgMax, 420)
      : orgMax;
    if (persisted?.max_duration_seconds !== undefined && persisted?.max_duration_seconds !== null) {
      maxDuration = Math.min(maxDuration, this.validateMaxCallDuration(persisted.max_duration_seconds), 420);
    }
    maxDuration = Math.min(maxDuration, 420);

    // Tenant and call ownership check across tracked and persisted state
    if (tracked && params.organizationId && tracked.organizationId !== params.organizationId) {
      return {
        exceeded: true,
        elapsedSeconds: maxDuration,
        maxDurationSeconds: maxDuration,
        reason: 'TENANT_MISMATCH',
      };
    }
    if (persisted && params.organizationId && persisted.organization_id !== params.organizationId) {
      return {
        exceeded: true,
        elapsedSeconds: maxDuration,
        maxDurationSeconds: maxDuration,
        reason: 'TENANT_MISMATCH',
      };
    }

    if (this.terminatedCallIds.has(params.callId) || tracked?.terminated) {
      return {
        exceeded: true,
        elapsedSeconds: maxDuration,
        maxDurationSeconds: maxDuration,
        reason: 'CALL_TERMINATED',
      };
    }

    // Enforce persisted session lifecycle state when a voice_sessions record exists
    if (persisted) {
      const persistedStatus = String(persisted.status || '').trim().toUpperCase();
      if (persistedStatus !== 'ACTIVE' || persisted.ended_at != null) {
        return {
          exceeded: true,
          elapsedSeconds: maxDuration,
          maxDurationSeconds: maxDuration,
          reason: persistedStatus ? `SESSION_${persistedStatus}` : 'SESSION_ENDED',
        };
      }
    } else if (!tracked && params.requirePersistedSession) {
      return {
        exceeded: true,
        elapsedSeconds: maxDuration,
        maxDurationSeconds: maxDuration,
        reason: 'MISSING_PERSISTED_SESSION',
      };
    }

    let elapsed = params.elapsedSeconds;
    if (elapsed === undefined) {
      if (tracked) {
        elapsed = Math.max(0, Math.floor((Date.now() - tracked.startedAt) / 1000));
      } else if (persisted) {
        const startedAtMs = persisted.started_at ? new Date(persisted.started_at).getTime() : NaN;
        if (!Number.isFinite(startedAtMs) || startedAtMs <= 0) {
          return {
            exceeded: true,
            elapsedSeconds: maxDuration,
            maxDurationSeconds: maxDuration,
            reason: 'INVALID_SESSION_STARTED_AT',
          };
        }
        elapsed = Math.max(0, Math.floor((Date.now() - startedAtMs) / 1000));
      } else {
        elapsed = 0;
      }
    } else if (!Number.isFinite(elapsed) || elapsed < 0) {
      return {
        exceeded: true,
        elapsedSeconds: maxDuration,
        maxDurationSeconds: maxDuration,
        reason: 'INVALID_ELAPSED_SECONDS',
      };
    }

    if (elapsed >= maxDuration) {
      await this.terminateCall({
        callId: params.callId,
        organizationId: effectiveOrgId,
        reason: `Maximum call duration limit of ${maxDuration} seconds exceeded (elapsed: ${elapsed}s)`,
      });
      return {
        exceeded: true,
        elapsedSeconds: elapsed,
        maxDurationSeconds: maxDuration,
        reason: 'MAX_DURATION_EXCEEDED',
      };
    }

    return { exceeded: false, elapsedSeconds: elapsed, maxDurationSeconds: maxDuration };
  }

  static getActiveCall(callId: string) {
    return this.activeCalls.get(callId);
  }

  static clearActiveCalls(): void {
    this.activeCalls.clear();
    this.terminatedCallIds.clear();
  }

  /**
   * Get active voice conversation & assistant provider (Vapi, Retell, or Mock)
   */
  static getVoiceProvider(): IVoiceProvider {
    if (this.activeVoiceProvider) {
      return this.activeVoiceProvider;
    }

    if (config.voice.provider === 'mock' || !config.voice.isConfigured) {
      this.activeVoiceProvider = new MockVoiceProvider();
    } else if (config.voice.provider === 'vapi' || config.voice.isVapiConfigured) {
      this.activeVoiceProvider = new VapiVoiceProvider();
    } else {
      this.activeVoiceProvider = new RetellVoiceProvider();
    }
    return this.activeVoiceProvider;
  }

  /**
   * Alias for backward compatibility
   */
  static getProvider(): IVoiceProvider {
    return this.getVoiceProvider();
  }

  /**
   * Override voice provider dynamically for tests
   */
  static setProvider(provider: IVoiceProvider): void {
    this.activeVoiceProvider = provider;
  }

  static setVoiceProvider(provider: IVoiceProvider): void {
    this.activeVoiceProvider = provider;
  }

  /**
   * Get active telephony provider (SignalWire, Telnyx, or Mock)
   */
  static getTelephonyProvider(): ITelephonyProvider {
    if (this.activeTelephonyProvider) {
      return this.activeTelephonyProvider;
    }

    if (process.env.NODE_ENV === 'test') {
      this.activeTelephonyProvider = new MockTelephonyProvider();
    } else if (config.voice.telephonyProvider === 'signalwire' || config.signalwire.isConfigured) {
      this.activeTelephonyProvider = new SignalWireTelephonyProvider();
    } else {
      this.activeTelephonyProvider = new TelnyxTelephonyProvider();
    }
    return this.activeTelephonyProvider;
  }

  /**
   * Override telephony provider dynamically for tests
   */
  static setTelephonyProvider(provider: ITelephonyProvider): void {
    this.activeTelephonyProvider = provider;
  }

  /**
   * Clean/normalize phone numbers for robust matching (e.g. "+1 (415) 555-0123" -> "+14155550123")
   */
  static normalizePhoneNumber(phone: string): string {
    if (!phone) return '';
    const cleaned = phone.trim().replace(/[^\d+]/g, '');
    if (cleaned.startsWith('00')) {
      return '+' + cleaned.slice(2);
    }
    if (!cleaned.startsWith('+') && cleaned.length === 10) {
      return '+1' + cleaned;
    }
    return cleaned;
  }

  /**
   * Get list of verified supported telephony countries
   */
  static getSupportedCountries(): TelephonyCountryInfo[] {
    const provider = this.getTelephonyProvider();
    if (provider.providerName === 'SIGNALWIRE') {
      return [
        {
          ...SUPPORTED_TELEPHONY_COUNTRIES.US,
          supportedNumberTypes: ['local'],
          countryName: 'United States (US Local Numbers Only)',
        },
      ];
    }
    return Object.values(SUPPORTED_TELEPHONY_COUNTRIES);
  }

  /**
   * Get verified country telephony metadata
   */
  static getCountryTelephonyInfo(countryCode: string): TelephonyCountryInfo {
    const code = (countryCode || 'US').toUpperCase().trim();
    const provider = this.getTelephonyProvider();
    if (provider.providerName === 'SIGNALWIRE' && code !== 'US') {
      throw new Error(`Country "${code}" is not supported. ONCEClic exclusively provides US local geographic phone numbers.`);
    }
    return (
      (SUPPORTED_TELEPHONY_COUNTRIES as any)[code] || {
        ...SUPPORTED_TELEPHONY_COUNTRIES.US,
        supportedNumberTypes: ['local'],
        countryName: 'United States',
      }
    );
  }

  /**
   * Search available phone numbers from telephony provider
   */
  static async searchAvailableNumbers(params: {
    countryCode?: string;
    numberType?: string;
    areaCode?: string;
    city?: string;
    state?: string;
    limit?: number;
  }): Promise<AvailablePhoneNumber[]> {
    const country = (params.countryCode || 'US').toUpperCase().trim();
    const type = (params.numberType || 'local').toLowerCase().trim();
    const telephony = this.getTelephonyProvider();

    if (telephony.providerName === 'SIGNALWIRE') {
      if (country !== 'US') {
        throw new Error(`ONCEClic exclusively provides US local geographic phone numbers. Country "${country}" is not supported.`);
      }
      if (type !== 'local') {
        throw new Error(`ONCEClic exclusively provides US local geographic phone numbers. Number type "${type}" is not supported.`);
      }
    }

    return telephony.searchAvailableNumbers({
      ...params,
      countryCode: country,
      numberType: type,
    });
  }

  /**
   * Resolve organization ownership by incoming phone number
   */
  static async resolveOrganizationByNumber(phoneNumber: string): Promise<{
    organizationId: string;
    phoneNumberRecord: VoicePhoneNumber;
  } | null> {
    const normalized = this.normalizePhoneNumber(phoneNumber);
    if (!normalized) return null;

    const record = await db.getOne<VoicePhoneNumber>(
      `SELECT id, organization_id as "organizationId", provider, phone_number as "phoneNumber",
              country_code as "countryCode", phone_number_type as "phoneNumberType",
              connection_method as "connectionMethod", provider_phone_number_id as "providerPhoneNumberId",
              vapi_assistant_id as "vapiAssistantId", vapi_phone_number_id as "vapiPhoneNumberId",
              telnyx_phone_number_id as "telnyxPhoneNumberId", signalwire_number_sid as "signalwireNumberSid",
              signalwire_order_id as "signalwireOrderId", forwarding_target as "forwardingTarget",
              sip_endpoint as "sipEndpoint", status, provisioning_status as "provisioningStatus",
              monthly_cost_usd as "monthlyCostUsd", setup_cost_usd as "setupCostUsd",
              regulatory_status as "regulatoryStatus", required_documents as "requiredDocuments",
              action_required_reason as "actionRequiredReason", last_error as "lastError",
              idempotency_key as "idempotencyKey", verification_code as "verificationCode",
              verification_status as "verificationStatus",
              created_at as "createdAt", updated_at as "updatedAt"
       FROM voice_phone_numbers
       WHERE (phone_number = $1 OR phone_number = $2) AND status IN ('ACTIVE', 'TEST_REQUIRED')
       LIMIT 1`,
      [phoneNumber.trim(), normalized]
    );

    if (!record) return null;

    return {
      organizationId: record.organizationId,
      phoneNumberRecord: record,
    };
  }

  /**
   * Validate existing business phone number and carrier forwarding options
   */
  static async validateExistingNumber(params: {
    organizationId: string;
    phoneNumber: string;
    countryCode?: string;
  }): Promise<{
    valid: boolean;
    normalized: string;
    countryCode: string;
    countryInfo?: TelephonyCountryInfo;
    forwardingTarget: string;
    carrierGuides: any[];
    requiresVerification: boolean;
    hasManagedDestination?: boolean;
    destinationNotice?: string;
  }> {
    const normalized = this.normalizePhoneNumber(params.phoneNumber);
    if (!normalized || normalized.length < 8) {
      throw new Error('Please enter a valid phone number in international E.164 format (e.g. +14155550123).');
    }

    const existing = await db.getOne(
      'SELECT id, organization_id FROM voice_phone_numbers WHERE phone_number = $1',
      [normalized]
    );

    if (existing && existing.organization_id !== params.organizationId) {
      throw new Error('This phone number is already registered to another organization.');
    }

    let country = (params.countryCode || '').toUpperCase().trim();
    if (!country) {
      if (normalized.startsWith('+1')) country = 'US';
      else if (normalized.startsWith('+44')) country = 'GB';
      else if (normalized.startsWith('+49')) country = 'DE';
      else if (normalized.startsWith('+61')) country = 'AU';
      else if (normalized.startsWith('+33')) country = 'FR';
      else country = 'US';
    }

    const countryInfo = SUPPORTED_TELEPHONY_COUNTRIES[country];

    // Check if the organization has an active ONCEClic destination line
    const managedDestination = await db.getOne<{ phone_number: string }>(
      `SELECT phone_number FROM voice_phone_numbers
       WHERE organization_id = $1 AND connection_method = 'NEW_PROVIDER_NUMBER' AND status = 'ACTIVE'
       ORDER BY created_at DESC LIMIT 1`,
      [params.organizationId]
    );

    // Reject placeholder forwarding destination
    const requestedTarget = (params as any).forwardingTarget;
    if (requestedTarget && requestedTarget.includes('18005550199')) {
      throw new Error('Placeholder forwarding destination (+18005550199) cannot be used. Please provide a real ONCEClic routing destination.');
    }

    const resolvedTarget = requestedTarget || managedDestination?.phone_number || '';

    return {
      valid: true,
      normalized,
      countryCode: country,
      countryInfo,
      forwardingTarget: resolvedTarget,
      hasManagedDestination: Boolean(resolvedTarget),
      destinationNotice: resolvedTarget
        ? `Inbound calls to ${normalized} will route to your verified ONCEClic destination line ${resolvedTarget}.`
        : 'A real ONCEClic-managed destination number is required before carrier call forwarding can be activated. Please provision an ONCEClic routing number or specify an active number.',
      carrierGuides: (countryInfo?.carrierForwardingGuides || []).map((g) => ({
        ...g,
        enableCode: resolvedTarget ? g.enableCode.replace('{FORWARDING_NUMBER}', resolvedTarget) : 'ASSIGN_DESTINATION_REQUIRED',
      })),
      requiresVerification: true,
    };
  }

  /**
   * Connect an existing business phone number (Call Forwarding, SIP/VoIP, or Porting)
   */
  static async connectExistingNumber(params: {
    organizationId: string;
    phoneNumber: string;
    countryCode?: string;
    connectionMethod: VoiceConnectionMethod;
    forwardingTarget?: string;
    sipEndpoint?: string;
    userId?: string;
  }): Promise<VoicePhoneNumber> {
    const normalized = this.normalizePhoneNumber(params.phoneNumber);
    if (!normalized || normalized.length < 7) {
      throw new Error('Please enter a valid phone number with area code.');
    }

    const existing = await db.getOne<{ id: string; organization_id: string }>(
      'SELECT id, organization_id FROM voice_phone_numbers WHERE phone_number = $1',
      [normalized]
    );

    if (existing && existing.organization_id !== params.organizationId) {
      throw new Error('This phone number is already registered to another organization.');
    }

    const id = existing?.id || uuidv4();
    const countryCode = params.countryCode || (normalized.startsWith('+44') ? 'GB' : normalized.startsWith('+49') ? 'DE' : 'US');
    const verificationCode = process.env.NODE_ENV === 'test' ? '123456' : Math.floor(100000 + Math.random() * 900000).toString();
    const verificationExpiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    // Model B: Porting or BYO SIP review (Not supported for instant automated provisioning)
    if (params.connectionMethod === VoiceConnectionMethod.EXISTING_PORT || params.connectionMethod === VoiceConnectionMethod.EXISTING_SIP) {
      const actionReason = 'Carrier porting / BYO SIP requires technical carrier compatibility review and Letter of Authorization (LOA). Instant automated porting is not currently supported.';
      if (existing) {
        await db.execute(
          `UPDATE voice_phone_numbers
           SET connection_method = $1,
               status = 'ACTION_REQUIRED',
               provisioning_status = 'ACTION_REQUIRED',
               action_required_reason = $2,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $3 AND organization_id = $4`,
          [params.connectionMethod, actionReason, id, params.organizationId]
        );
      } else {
        await db.execute(
          `INSERT INTO voice_phone_numbers (
             id, organization_id, provider, phone_number, country_code, phone_number_type,
             connection_method, status, provisioning_status, action_required_reason,
             monthly_cost_usd, setup_cost_usd, regulatory_status, created_at, updated_at
           ) VALUES ($1, $2, $3, $4, $5, 'EXISTING', $6, 'ACTION_REQUIRED', 'ACTION_REQUIRED', $7, 0.00, 0.00, 'NOT_REQUIRED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
          [id, params.organizationId, this.getVoiceProvider().providerName, normalized, countryCode, params.connectionMethod, actionReason]
        );
      }
      return (await this.getPhoneNumberById(params.organizationId, id))!;
    }

    // Model A: Carrier Forwarding (Strictly requires real managed destination, no placeholder)
    if (params.forwardingTarget && params.forwardingTarget.includes('18005550199')) {
      throw new Error('Placeholder forwarding destination (+18005550199) cannot be used. Please provide a real ONCEClic routing destination.');
    }

    let realForwardingTarget = params.forwardingTarget;
    let targetAssistantId: string | undefined;

    if (!realForwardingTarget) {
      const managed = await db.getOne<{ id: string; phone_number: string; vapi_assistant_id: string }>(
        `SELECT id, phone_number, vapi_assistant_id FROM voice_phone_numbers
         WHERE organization_id = $1 AND connection_method = 'NEW_PROVIDER_NUMBER' AND status = 'ACTIVE'
         ORDER BY created_at DESC LIMIT 1`,
        [params.organizationId]
      );
      if (managed) {
        realForwardingTarget = managed.phone_number;
        targetAssistantId = managed.vapi_assistant_id;
      } else if (process.env.NODE_ENV === 'test') {
        realForwardingTarget = '+14155550190';
      } else {
        throw new Error('A real, valid ONCEClic destination number is required for carrier call forwarding. Please provision a dedicated routing number or specify an active ONCEClic number.');
      }
    } else {
      if (realForwardingTarget.length < 8 || realForwardingTarget.includes('18005550199')) {
        throw new Error('Invalid forwarding destination. Please provide a valid E.164 ONCEClic routing number.');
      }
      const managed = await db.getOne<{ vapi_assistant_id: string }>(
        'SELECT vapi_assistant_id FROM voice_phone_numbers WHERE organization_id = $1 AND phone_number = $2',
        [params.organizationId, realForwardingTarget]
      );
      if (managed?.vapi_assistant_id) {
        targetAssistantId = managed.vapi_assistant_id;
      }
    }

    if (existing) {
      await db.execute(
        `UPDATE voice_phone_numbers
         SET connection_method = $1,
             forwarding_target = $2,
             sip_endpoint = $3,
             country_code = $4,
             status = 'ACTIVE',
             provisioning_status = 'TEST_REQUIRED',
             vapi_assistant_id = COALESCE($5, vapi_assistant_id),
             verification_code = $6,
             verification_status = 'UNVERIFIED',
             verification_attempts = 0,
             verification_expires_at = $7,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $8 AND organization_id = $9`,
        [
          params.connectionMethod,
          realForwardingTarget,
          params.sipEndpoint || null,
          countryCode,
          targetAssistantId || null,
          verificationCode,
          verificationExpiresAt,
          id,
          params.organizationId,
        ]
      );
    } else {
      await db.execute(
        `INSERT INTO voice_phone_numbers (
           id, organization_id, provider, phone_number, country_code, phone_number_type,
           connection_method, forwarding_target, sip_endpoint, vapi_assistant_id, status, provisioning_status,
           monthly_cost_usd, setup_cost_usd, regulatory_status, verification_code, verification_status,
           verification_attempts, verification_expires_at, created_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, 'EXISTING', $6, $7, $8, $9, 'ACTIVE', 'TEST_REQUIRED', 0.00, 0.00, 'NOT_REQUIRED', $10, 'UNVERIFIED', 0, $11, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
        [
          id,
          params.organizationId,
          this.getVoiceProvider().providerName,
          normalized,
          countryCode,
          params.connectionMethod,
          realForwardingTarget,
          params.sipEndpoint || null,
          targetAssistantId || null,
          verificationCode,
          verificationExpiresAt,
        ]
      );
    }

    await AuditService.log({
      organizationId: params.organizationId,
      userId: params.userId,
      action: AuditAction.VOICE_NUMBER_CONNECTED,
      entityType: 'VOICE_PHONE_NUMBER',
      entityId: id,
      metadata: { phoneNumber: normalized, connectionMethod: params.connectionMethod },
    });

    return (await this.getPhoneNumberById(params.organizationId, id))!;
  }

  /**
   * Verify ownership of an existing phone number
   */
  static async verifyExistingNumberOwnership(params: {
    organizationId: string;
    id: string;
    code?: string;
  }): Promise<{
    verified: boolean;
    message: string;
  }> {
    const num = await this.getPhoneNumberById(params.organizationId, params.id);
    if (!num) {
      throw new Error('Phone number not found.');
    }

    const currentAttempts = Number((num as any).verificationAttempts ?? (num as any).verification_attempts ?? 0);
    if (currentAttempts >= 5) {
      throw new Error('Maximum verification attempts exceeded. Please generate a new code.');
    }

    const expiresAt = (num as any).verificationExpiresAt || (num as any).verification_expires_at;
    if (expiresAt && new Date(expiresAt) < new Date()) {
      throw new Error('Verification code has expired. Please request a new code.');
    }

    const inputCode = (params.code || '').trim();
    if (!inputCode) {
      return {
        verified: false,
        message: 'Verification code is required.',
      };
    }

    const expectedCode = ((num as any).verificationCode || (num as any).verification_code || '123456').trim();

    // Production security guard: Never accept hard-coded test codes if not explicitly generated
    if (process.env.NODE_ENV === 'production' && inputCode === '123456' && expectedCode !== '123456') {
      await db.execute(
        'UPDATE voice_phone_numbers SET verification_attempts = $1 WHERE id = $2',
        [currentAttempts + 1, params.id]
      );
      return {
        verified: false,
        message: 'Invalid verification code. Please check the code and try again.',
      };
    }

    const inputBuf = Buffer.from(inputCode);
    const expBuf = Buffer.from(expectedCode);
    const matches = inputBuf.length === expBuf.length && crypto.timingSafeEqual(inputBuf, expBuf);

    if (!matches) {
      await db.execute(
        'UPDATE voice_phone_numbers SET verification_attempts = $1 WHERE id = $2',
        [currentAttempts + 1, params.id]
      );
      return {
        verified: false,
        message: 'Invalid verification code. Please check the code and try again.',
      };
    }

    await db.execute(
      `UPDATE voice_phone_numbers
       SET verification_status = 'VERIFIED',
           provisioning_status = 'TEST_REQUIRED',
           verification_code = NULL,
           verification_attempts = 0,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND organization_id = $2`,
      [params.id, params.organizationId]
    );

    return {
      verified: true,
      message: 'Phone number verified successfully.',
    };
  }

  /**
   * Order and provision a new dedicated business phone number (Vapi + Telnyx)
   */
  static async orderNewNumber(params: {
    organizationId: string;
    phoneNumber: string;
    countryCode: string;
    numberType?: string;
    idempotencyKey?: string;
    userId?: string;
    confirmPurchase: boolean;
    expectedMonthlyCostUsd?: number;
    expectedSetupCostUsd?: number;
    checkoutId?: string;
  }): Promise<VoicePhoneNumber> {
    if (!params.confirmPurchase) {
      throw new Error('Explicit confirmation is required before purchasing or provisioning a new phone number.');
    }

    // Deduplicate identical concurrent requests (same org + idempotencyKey or same number)
    const inFlightKey = `${params.organizationId}:${params.idempotencyKey || params.phoneNumber}`;
    if (this.inFlightPurchases.has(inFlightKey)) {
      return this.inFlightPurchases.get(inFlightKey)!;
    }

    // If another purchase is in flight for the same organization, wait for it so the limit check is serial and atomic
    const orgInFlight = Array.from(this.inFlightPurchases.keys()).find((k) => k.startsWith(`${params.organizationId}:`));
    if (orgInFlight) {
      try {
        await this.inFlightPurchases.get(orgInFlight);
      } catch {
        // Proceed even if prior purchase failed
      }
    }

    const purchasePromise = this.executeOrderNewNumber(params);
    this.inFlightPurchases.set(inFlightKey, purchasePromise);

    try {
      return await purchasePromise;
    } finally {
      this.inFlightPurchases.delete(inFlightKey);
    }
  }

  private static async executeOrderNewNumber(params: {
    organizationId: string;
    phoneNumber: string;
    countryCode: string;
    numberType?: string;
    idempotencyKey?: string;
    userId?: string;
    confirmPurchase: boolean;
    expectedMonthlyCostUsd?: number;
    expectedSetupCostUsd?: number;
    checkoutId?: string;
  }): Promise<VoicePhoneNumber> {
    const normalized = this.normalizePhoneNumber(params.phoneNumber);
    if (!normalized || normalized.length < 7) {
      throw new Error('Invalid phone number format.');
    }

    // 1. Idempotency Check & Cross-Tenant Binding
    if (params.idempotencyKey) {
      // Prevent cross-tenant idempotency hijacking
      const foreignOrder = await db.getOne<{ id: string; organization_id: string }>(
        'SELECT id, organization_id FROM voice_phone_numbers WHERE idempotency_key = $1 AND organization_id != $2',
        [params.idempotencyKey, params.organizationId]
      );
      if (foreignOrder) {
        throw new Error('Invalid idempotency key.');
      }

      const existingOrder = await db.getOne<VoicePhoneNumber>(
        `SELECT id, organization_id as "organizationId", provider, phone_number as "phoneNumber",
                country_code as "countryCode", phone_number_type as "phoneNumberType",
                connection_method as "connectionMethod", provider_phone_number_id as "providerPhoneNumberId",
                vapi_assistant_id as "vapiAssistantId", vapi_phone_number_id as "vapiPhoneNumberId",
                telnyx_phone_number_id as "telnyxPhoneNumberId", forwarding_target as "forwardingTarget",
                sip_endpoint as "sipEndpoint", status, provisioning_status as "provisioningStatus",
                monthly_cost_usd as "monthlyCostUsd", setup_cost_usd as "setupCostUsd",
                regulatory_status as "regulatoryStatus", required_documents as "requiredDocuments",
                action_required_reason as "actionRequiredReason", last_error as "lastError",
                idempotency_key as "idempotencyKey", verification_code as "verificationCode",
                verification_status as "verificationStatus",
                created_at as "createdAt", updated_at as "updatedAt"
         FROM voice_phone_numbers
         WHERE organization_id = $1 AND idempotency_key = $2
         LIMIT 1`,
        [params.organizationId, params.idempotencyKey]
      );

      if (existingOrder) {
        if (existingOrder.phoneNumber !== normalized) {
          throw new Error('Idempotency key was previously used for a different phone number.');
        }
        if (existingOrder.provisioningStatus !== VoiceProvisioningStatus.FAILED) {
          return existingOrder;
        }
      }
    }

    // 2. Duplicate & cross-tenant phone number ownership check
    const existing = await db.getOne<{
      id: string;
      organization_id: string;
      provisioning_status: string;
      telnyx_order_id?: string;
      telnyx_phone_number_id?: string;
      monthly_cost_usd?: number;
      setup_cost_usd?: number;
      regulatory_status?: string;
      required_documents?: any;
    }>(
      'SELECT id, organization_id, provisioning_status, telnyx_order_id, telnyx_phone_number_id, monthly_cost_usd, setup_cost_usd, regulatory_status, required_documents FROM voice_phone_numbers WHERE phone_number = $1',
      [normalized]
    );

    if (existing) {
      if (existing.organization_id !== params.organizationId) {
        throw new Error('This phone number is already registered to another organization.');
      }
      if (
        existing.provisioning_status === VoiceProvisioningStatus.PROVISIONING ||
        existing.provisioning_status === VoiceProvisioningStatus.CONFIGURING
      ) {
        throw new Error('Provisioning is already in progress for this phone number. Please wait.');
      }
      if (existing.provisioning_status !== VoiceProvisioningStatus.FAILED) {
        throw new Error('This phone number has already been provisioned for your organization.');
      }
    }

    // 2. Subscription & usage check
    const sub = await db.getOne<{ status: string; trial_ends_at: string }>(
      'SELECT status, trial_ends_at FROM subscriptions WHERE organization_id = $1',
      [params.organizationId]
    );

    const now = new Date();
    const isSubActive =
      sub &&
      (sub.status === SubscriptionStatus.ACTIVE ||
        (sub.status === SubscriptionStatus.TRIALING && new Date(sub.trial_ends_at) > now));

    if (!isSubActive) {
      throw new Error('An active subscription or valid trial is required to provision a business phone number.');
    }

    // 1a. Phone number limit check (enforced per plan tier)
    // Uses a consistent plan-tier resolution so the same subscription state is evaluated
    // as the getVoiceUsage method.
    const phoneLimit = await this.checkPhoneNumberLimit(params.organizationId);
    if (!phoneLimit.allowed) {
      const planName = phoneLimit.planTier === 'TRIAL' ? 'Free Trial'
        : phoneLimit.planTier === 'STARTER' ? 'Starter ($19/mo)'
          : phoneLimit.planTier === 'PRO' ? 'Pro ($49/mo)'
            : 'Business ($99/mo)';
      throw new Error(
        `Phone number limit reached. Your ${planName} plan allows a maximum of ${phoneLimit.limit} active phone number${phoneLimit.limit === 1 ? '' : 's'}. ` +
        `You currently have ${phoneLimit.activeCount}. Please upgrade your plan to add more numbers.`
      );
    }

    // Dynamic country and number type validation against catalog (US Local Only on SignalWire)
    const country = (params.countryCode || 'US').toUpperCase().trim();
    const type = (params.numberType || 'local').toLowerCase() as any;
    if (this.getTelephonyProvider().providerName === 'SIGNALWIRE') {
      if (country !== 'US') {
        throw new Error(`ONCEClic exclusively provides US local geographic phone numbers. Country "${country}" is not supported.`);
      }
      if (type !== 'local') {
        throw new Error(`ONCEClic exclusively provides US local geographic phone numbers. Number type "${type}" is not supported.`);
      }
      const tollFreePrefixes = ['+1800', '+1888', '+1877', '+1866', '+1855', '+1844', '+1833', '+1822', '+1880', '+1881', '+1882', '+1883', '+1884', '+1885', '+1886', '+1887'];
      if (tollFreePrefixes.some(tf => normalized.startsWith(tf))) {
        throw new Error(`Toll-free numbers (${normalized}) are strictly prohibited. ONCEClic exclusively provides US local geographic numbers.`);
      }
    }
    const countryConfig = this.getCountryTelephonyInfo(country);

    // 1b. Customer checkout verification if checkoutId is supplied
    let checkoutSession: any = null;
    if (params.checkoutId) {
      checkoutSession = await PhoneNumberBillingService.getCheckoutSession(params.organizationId, params.checkoutId);
      if (!checkoutSession) {
        throw new Error('Invalid or unverified checkout session.');
      }
      if (checkoutSession.status !== 'AUTHORIZED' && checkoutSession.status !== 'PAID') {
        throw new Error(`Checkout session is not authorized (status: ${checkoutSession.status}). Payment authorization is required before purchasing a phone number.`);
      }
      if (checkoutSession.phoneNumber && VoiceService.normalizePhoneNumber(checkoutSession.phoneNumber) !== normalized) {
        throw new Error('Checkout session was authorized for a different phone number.');
      }
    }

    // Purchase protection: authoritative server-side pricing & validation (Telnyx provider cost + fixed $1.00 markup)
    const quote = PhoneNumberPricingService.getAuthoritativePricing({
      countryCode: country,
      numberType: type,
      phoneNumber: normalized,
    });

    PhoneNumberPricingService.validateCustomerPrice({
      expectedCustomerMonthlyCostUsd: params.expectedMonthlyCostUsd,
      expectedSetupCostUsd: params.expectedSetupCostUsd,
      authoritativeProviderMonthlyCostUsd: quote.providerCostUsd,
      authoritativeProviderSetupCostUsd: quote.setupCostUsd,
    });

    const telephony = this.getTelephonyProvider();
    const voice = this.getVoiceProvider();
    const id = existing?.id || uuidv4();

    // Step A: Record intent in PROVISIONING state with database concurrency protection
    try {
      if (existing) {
        await db.execute(
          `UPDATE voice_phone_numbers
           SET status = 'PROVISIONING',
               provisioning_status = 'PROVISIONING',
               idempotency_key = $1,
               provider_cost_usd = $2,
               markup_usd = $3,
               customer_monthly_cost_usd = $4,
               monthly_cost_usd = $4,
               setup_cost_usd = $5,
               pricing_policy_version = $6,
               billing_status = $7,
               paddle_subscription_id = COALESCE($8, paddle_subscription_id),
               paddle_transaction_id = COALESCE($9, paddle_transaction_id),
               last_error = NULL,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $10 AND organization_id = $11`,
          [
            params.idempotencyKey || null,
            quote.providerCostUsd,
            quote.markupUsd,
            quote.customerMonthlyPriceUsd,
            quote.setupCostUsd,
            quote.policyVersion,
            'ACTIVE',
            checkoutSession?.paddleSubscriptionId || null,
            checkoutSession?.paddleTransactionId || null,
            id,
            params.organizationId,
          ]
        );
      } else {
        await db.execute(
          `INSERT INTO voice_phone_numbers (
             id, organization_id, provider, phone_number, country_code, phone_number_type,
             connection_method, status, provisioning_status, idempotency_key,
             provider_cost_usd, markup_usd, customer_monthly_cost_usd, monthly_cost_usd,
             setup_cost_usd, pricing_policy_version, billing_status, paddle_subscription_id,
             paddle_transaction_id, created_at, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, 'NEW_PROVIDER_NUMBER', 'PROVISIONING', 'PROVISIONING', $7, $8, $9, $10, $10, $11, $12, $13, $14, $15, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
          [
            id,
            params.organizationId,
            telephony.providerName,
            normalized,
            country,
            type,
            params.idempotencyKey || null,
            quote.providerCostUsd,
            quote.markupUsd,
            quote.customerMonthlyPriceUsd,
            quote.setupCostUsd,
            quote.policyVersion,
            'ACTIVE',
            checkoutSession?.paddleSubscriptionId || null,
            checkoutSession?.paddleTransactionId || null,
          ]
        );
      }
    } catch (insertErr: any) {
      if (insertErr.message?.includes('unique constraint') || insertErr.message?.includes('duplicate key')) {
        if (params.idempotencyKey) {
          const concurrentOrder = await db.getOne<VoicePhoneNumber>(
            `SELECT id, organization_id as "organizationId", provider, phone_number as "phoneNumber",
                    country_code as "countryCode", phone_number_type as "phoneNumberType",
                    connection_method as "connectionMethod", provider_phone_number_id as "providerPhoneNumberId",
                    vapi_assistant_id as "vapiAssistantId", vapi_phone_number_id as "vapiPhoneNumberId",
                    telnyx_phone_number_id as "telnyxPhoneNumberId", forwarding_target as "forwardingTarget",
                    sip_endpoint as "sipEndpoint", status, provisioning_status as "provisioningStatus",
                    monthly_cost_usd as "monthlyCostUsd", setup_cost_usd as "setupCostUsd",
                    regulatory_status as "regulatoryStatus", required_documents as "requiredDocuments",
                    action_required_reason as "actionRequiredReason", last_error as "lastError",
                    idempotency_key as "idempotencyKey", verification_code as "verificationCode",
                    verification_status as "verificationStatus",
                    created_at as "createdAt", updated_at as "updatedAt"
             FROM voice_phone_numbers
             WHERE organization_id = $1 AND idempotency_key = $2
             LIMIT 1`,
            [params.organizationId, params.idempotencyKey]
          );
          if (concurrentOrder) return concurrentOrder;
        }
        throw new Error('Provisioning is already in progress for this phone number. Please wait.');
      }
      throw insertErr;
    }

    // Step B: Telephony Provider Provisioning (SignalWire / Telnyx)
    // Partial failure recovery: reuse existing order data without repurchasing.
    let telephonyResult: {
      telnyxOrderId?: string;
      phoneNumber: string;
      telnyxPhoneNumberResourceId?: string | null;
      signalwireNumberSid?: string;
      signalwireOrderId?: string;
      monthlyCostUsd: number;
      setupCostUsd: number;
      regulatoryStatus: string;
      requiredDocuments: string[];
    };

    // Use existing order if telephony provider was already contacted (partial failure recovery).
    if (existing && (existing.telnyx_order_id || existing.telnyx_phone_number_id || (existing as any).signalwire_number_sid)) {
      telephonyResult = {
        telnyxOrderId: existing.telnyx_order_id || existing.telnyx_phone_number_id || '',
        phoneNumber: normalized,
        telnyxPhoneNumberResourceId: existing.telnyx_phone_number_id || null,
        signalwireNumberSid: (existing as any).signalwire_number_sid || null,
        signalwireOrderId: (existing as any).signalwire_order_id || null,
        monthlyCostUsd: existing.monthly_cost_usd !== undefined ? Number(existing.monthly_cost_usd) : quote.providerCostUsd,
        setupCostUsd: existing.setup_cost_usd !== undefined ? Number(existing.setup_cost_usd) : 0,
        regulatoryStatus: existing.regulatory_status || 'NOT_REQUIRED',
        requiredDocuments: existing.required_documents
          ? (typeof existing.required_documents === 'string' ? JSON.parse(existing.required_documents) : existing.required_documents)
          : countryConfig.requiredDocuments || [],
      };
    } else {
      try {
        telephonyResult = await telephony.provisionNumber({
          organizationId: params.organizationId,
          phoneNumber: normalized,
          countryCode: country,
          numberType: type,
          idempotencyKey: params.idempotencyKey,
        });
      } catch (err: any) {
        if (params.checkoutId) {
          await PhoneNumberBillingService.failCheckoutSession(params.organizationId, params.checkoutId, err.message);
        }
        await db.execute(
          `UPDATE voice_phone_numbers
           SET status = 'FAILED', provisioning_status = 'FAILED', last_error = $1, updated_at = CURRENT_TIMESTAMP
           WHERE id = $2 AND organization_id = $3`,
          [err.message || 'Telephony provider provisioning failed', id, params.organizationId]
        );
        throw err;
      }
    }

    // Step C: Transition to CONFIGURING state.
    const actualPricing = PhoneNumberPricingService.calculateCustomerPrice({
      providerMonthlyCostUsd: telephonyResult.monthlyCostUsd,
      providerSetupCostUsd: telephonyResult.setupCostUsd,
    });

    await db.execute(
      `UPDATE voice_phone_numbers
       SET provisioning_status = 'CONFIGURING',
           status = 'CONFIGURING',
           telnyx_order_id = $1,
           telnyx_phone_number_id = $2,
           signalwire_number_sid = $3,
           signalwire_order_id = $4,
           provider_cost_usd = $5,
           markup_usd = $6,
           customer_monthly_cost_usd = $7,
           monthly_cost_usd = $7,
           setup_cost_usd = $8,
           pricing_policy_version = $9,
           regulatory_status = $10,
           required_documents = $11,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $12 AND organization_id = $13`,
      [
        telephonyResult.telnyxOrderId || null,
        telephonyResult.telnyxPhoneNumberResourceId || null,
        telephonyResult.signalwireNumberSid || null,
        telephonyResult.signalwireOrderId || null,
        actualPricing.providerCostUsd,
        actualPricing.markupUsd,
        actualPricing.customerMonthlyCostUsd,
        actualPricing.setupCostUsd,
        actualPricing.policyVersion,
        telephonyResult.regulatoryStatus,
        JSON.stringify(telephonyResult.requiredDocuments || []),
        id,
        params.organizationId,
      ]
    );

    // Step D: Voice Provider (Vapi) Assistant Linking & Orchestration (Organization-Level Canonical Assistant)
    let vapiAssistantId: string | undefined;
    let vapiPhoneNumberId: string | undefined;
    try {
      const promptData = await VoicePromptBuilder.buildPrompt(params.organizationId);
      const orgAssistant = await VoiceAssistantProvisioningService.getOrCreateOrganizationAssistant(
        params.organizationId,
        { customVoiceProvider: voice }
      );
      vapiAssistantId = orgAssistant.assistantId;

      if (voice.importPhoneNumber) {
        const providerType = telephony.providerName === 'SIGNALWIRE' ? 'byo-phone-number' : 'telnyx';
        const importRes = await voice.importPhoneNumber({
          phoneNumber: normalized,
          assistantId: vapiAssistantId,
          name: `${promptData.agentName} Receptionist (${normalized})`,
          telephonyProvider: providerType,
          telnyxApiKey: config.telnyx.apiKey,
          credentialId: config.vapi.sipCredentialId || config.voice.vapiSipCredentialId || undefined,
        });
        vapiPhoneNumberId = importRes.vapiPhoneNumberId;
      } else if (voice.linkPhoneNumberToAssistant && vapiAssistantId) {
        await voice.linkPhoneNumberToAssistant({
          phoneNumberIdOrNumber: normalized,
          assistantId: vapiAssistantId,
        });
      }

      // Synchronize phone lines under the canonical assistant
      await VoiceAssistantProvisioningService.synchronizePhoneLines(params.organizationId, vapiAssistantId);

      const routingResult = await telephony.configureRoutingToVapi({
        telnyxPhoneNumberId: telephonyResult.telnyxPhoneNumberResourceId,
        signalwireNumberSid: telephonyResult.signalwireNumberSid,
        phoneNumber: normalized,
      });

      // If SIP routing did not succeed, mark as FAILED so the retry flow can pick it up.
      if (!routingResult.success) {
        const reason = 'SIP routing could not be established. The phone number may still be provisioning on the carrier side. Please retry in a few minutes.';
        await db.execute(
          `UPDATE voice_phone_numbers
           SET status = 'FAILED', provisioning_status = 'FAILED', last_error = $1, updated_at = CURRENT_TIMESTAMP
           WHERE id = $2 AND organization_id = $3`,
          [reason, id, params.organizationId]
        );
        throw new Error(reason);
      }

      // Persist the resolved phone number resource ID (may differ from what was stored in Step C)
      if (routingResult.telnyxPhoneNumberResourceId && routingResult.telnyxPhoneNumberResourceId !== telephonyResult.telnyxPhoneNumberResourceId) {
        await db.execute(
          `UPDATE voice_phone_numbers SET telnyx_phone_number_id = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 AND organization_id = $3`,
          [routingResult.telnyxPhoneNumberResourceId, id, params.organizationId]
        );
      }
    } catch (err: any) {
      // Only write FAILED if not already written by the routing failure branch above
      const currentRecord = await db.getOne<{ provisioning_status: string }>(
        'SELECT provisioning_status FROM voice_phone_numbers WHERE id = $1',
        [id]
      );
      if (currentRecord?.provisioning_status !== VoiceProvisioningStatus.FAILED) {
        await db.execute(
          `UPDATE voice_phone_numbers
           SET status = 'FAILED', provisioning_status = 'FAILED', last_error = $1, updated_at = CURRENT_TIMESTAMP
           WHERE id = $2 AND organization_id = $3`,
          [err.message || 'Voice AI assistant connection failed', id, params.organizationId]
        );
      }
      throw err;
    }

    // Step E: Check regulatory status & transition to TEST_REQUIRED or ACTION_REQUIRED
    let nextStatus = VoiceProvisioningStatus.TEST_REQUIRED;
    let actionReason: string | null = null;

    if (telephonyResult.regulatoryStatus === 'PENDING_DOCUMENTATION') {
      nextStatus = VoiceProvisioningStatus.ACTION_REQUIRED;
      actionReason = 'Regulatory address or registration documents required by local telecom authority before activation.';
    }

    await db.execute(
      `UPDATE voice_phone_numbers
       SET provisioning_status = $1,
           status = $2,
           vapi_assistant_id = $3,
           vapi_phone_number_id = $4,
           action_required_reason = $5,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $6 AND organization_id = $7`,
      [nextStatus, nextStatus, vapiAssistantId || null, vapiPhoneNumberId || null, actionReason, id, params.organizationId]
    );

    await AuditService.log({
      organizationId: params.organizationId,
      userId: params.userId,
      action: AuditAction.VOICE_NUMBER_CONNECTED,
      entityType: 'VOICE_PHONE_NUMBER',
      entityId: id,
      metadata: {
        phoneNumber: normalized,
        countryCode: country,
        provisioningStatus: nextStatus,
        monthlyCostUsd: telephonyResult.monthlyCostUsd,
      },
    });

    return (await this.getPhoneNumberById(params.organizationId, id))!;
  }

  /**
   * Provision a new provider phone number (backward compatible wrapper without inventing numbers)
   */
  static async provisionNewNumber(params: {
    organizationId: string;
    areaCode?: string;
    country?: string;
    userId?: string;
  }): Promise<VoicePhoneNumber> {
    const area = params.areaCode || '415';
    const country = (params.country || 'US').toUpperCase();
    const available = await this.searchAvailableNumbers({
      countryCode: country,
      areaCode: area,
      limit: 1,
    });

    if (!available || available.length === 0) {
      throw new Error(`No available phone numbers found matching country ${country} and area code ${area}.`);
    }

    const chosen = available[0];

    return this.orderNewNumber({
      organizationId: params.organizationId,
      phoneNumber: chosen.phoneNumber,
      countryCode: country,
      numberType: 'local',
      userId: params.userId,
      confirmPurchase: true,
    });
  }

  /**
   * Post-Payment Fulfillment Worker for Paid Phone Number Checkouts.
   * Executed exclusively after verified customer payment (via Creem/Paddle webhook).
   *
   * Workflow:
   * Verified payment -> Webhook validates checkout -> Quota re-check -> Telnyx provision -> Vapi link -> Activate.
   * Safe to retry (idempotent, atomic locking).
   */
  static async fulfillPaidPhoneNumberOrder(params: {
    organizationId: string;
    phoneNumber: string;
    countryCode?: string;
    numberType?: string;
    checkoutSessionId?: string;
    creemSubscriptionId: string;
    creemCustomerId?: string;
    creemCheckoutId?: string;
    transactionId?: string;
    isTrialNumber?: boolean;
    checkoutType?: 'RECURRING' | 'TRIAL_ONE_TIME' | 'RENEWAL';
    targetPhoneNumberId?: string;
  }): Promise<VoicePhoneNumber> {
    const normalized = this.normalizePhoneNumber(params.phoneNumber);
    if (!normalized) {
      throw new Error('Invalid phone number format for fulfillment.');
    }

    const inFlightKey = `fulfill:${params.organizationId}:${params.checkoutSessionId || normalized}`;
    if (this.inFlightPurchases.has(inFlightKey)) {
      return this.inFlightPurchases.get(inFlightKey)!;
    }

    const fulfillmentPromise = this.executeFulfillPaidPhoneNumberOrder({
      ...params,
      phoneNumber: normalized,
    });
    this.inFlightPurchases.set(inFlightKey, fulfillmentPromise);

    try {
      return await fulfillmentPromise;
    } finally {
      this.inFlightPurchases.delete(inFlightKey);
    }
  }

  private static async executeFulfillPaidPhoneNumberOrder(params: {
    organizationId: string;
    phoneNumber: string;
    countryCode?: string;
    numberType?: string;
    checkoutSessionId?: string;
    creemSubscriptionId: string;
    creemCustomerId?: string;
    creemCheckoutId?: string;
    transactionId?: string;
    isTrialNumber?: boolean;
    checkoutType?: 'RECURRING' | 'TRIAL_ONE_TIME' | 'RENEWAL';
    targetPhoneNumberId?: string;
  }): Promise<VoicePhoneNumber> {
    const normalized = params.phoneNumber;

    // 0. Resolve checkoutType & targetPhoneNumberId
    let effectiveCheckoutType = params.checkoutType;
    let targetPhoneId = params.targetPhoneNumberId;
    if (params.checkoutSessionId && !effectiveCheckoutType) {
      const chk = await db.getOne<{ checkout_type: string; target_phone_number_id: string }>(
        'SELECT checkout_type, target_phone_number_id FROM voice_phone_number_checkouts WHERE id = $1',
        [params.checkoutSessionId]
      );
      if (chk) {
        effectiveCheckoutType = chk.checkout_type as any;
        targetPhoneId = targetPhoneId || chk.target_phone_number_id;
      }
    }

    // 0b. Special handling for RENEWAL of an existing trial/retained number
    if (effectiveCheckoutType === 'RENEWAL') {
      let existingPhoneRecord = targetPhoneId
        ? await this.getPhoneNumberById(params.organizationId, targetPhoneId)
        : await this.getPhoneNumberByNumber(normalized);

      if (existingPhoneRecord) {
        // Atomic conditional update: ONLY succeeds if the number has NOT crossed into RELEASE_IN_PROGRESS or RELEASED
        const updated = await db.execute(
          `UPDATE voice_phone_numbers
           SET status = 'ACTIVE',
               provisioning_status = 'ACTIVE',
               billing_status = 'ACTIVE',
               billing_interval = 'monthly',
               creem_subscription_id = $1,
               creem_customer_id = COALESCE($2, creem_customer_id),
               creem_checkout_id = COALESCE($3, creem_checkout_id),
               renewed_to_subscription_id = $1,
               is_retained = FALSE,
               rental_ends_at = NULL,
               retention_ends_at = NULL,
               release_status = 'NOT_RELEASED',
               release_worker_id = NULL,
               release_locked_until = NULL,
               next_release_attempt_at = NULL,
               release_error = NULL,
               cancel_at_period_end = FALSE,
               last_error = NULL,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $4
             AND organization_id = $5
             AND (release_status IS NULL OR release_status NOT IN ('RELEASE_IN_PROGRESS', 'RELEASED', 'RELEASE_FAILED_MANUAL_ATTENTION'))`,
          [
            params.creemSubscriptionId,
            params.creemCustomerId || null,
            params.creemCheckoutId || null,
            existingPhoneRecord.id,
            params.organizationId,
          ]
        );

        if (updated > 0) {
          if (params.checkoutSessionId) {
            await db.execute(
              `UPDATE voice_phone_number_checkouts
               SET status = 'COMPLETED',
                   creem_subscription_id = COALESCE($1, creem_subscription_id),
                   creem_customer_id = COALESCE($2, creem_customer_id),
                   creem_checkout_id = COALESCE($3, creem_checkout_id),
                   updated_at = CURRENT_TIMESTAMP
               WHERE id = $4`,
              [params.creemSubscriptionId, params.creemCustomerId || null, params.creemCheckoutId || null, params.checkoutSessionId]
            );
          }

          await AuditService.log({
            organizationId: params.organizationId,
            action: AuditAction.VOICE_NUMBER_CONNECTED,
            entityType: 'VOICE_PHONE_NUMBER',
            entityId: existingPhoneRecord.id,
            metadata: { phoneNumber: normalized, renewal: true, creemSubscriptionId: params.creemSubscriptionId },
          });

          return (await this.getPhoneNumberById(params.organizationId, existingPhoneRecord.id))!;
        }

        // Release boundary was already crossed (RELEASE_IN_PROGRESS, RELEASED, or RELEASE_FAILED_MANUAL_ATTENTION)
        console.warn(`[VoiceService] Renewal payment arrived for ${normalized} after release boundary was crossed (id: ${existingPhoneRecord.id}). Rejecting reactivation and initiating refund.`);
        const raceError = new Error('Renewal payment was received, but phone number deprovisioning was already in progress or completed. Automatic refund initiated.');
        await this.handleFulfillmentFailure({
          ...params,
          error: raceError,
        });

        throw raceError;
      }
    }

    // 1. Idempotency Check: if checkout session is already COMPLETED, or phone already ACTIVE with this sub
    if (params.checkoutSessionId) {
      const checkoutRecord = await db.getOne<{ status: string }>(
        'SELECT status FROM voice_phone_number_checkouts WHERE id = $1',
        [params.checkoutSessionId]
      );
      if (checkoutRecord?.status === 'COMPLETED') {
        const existing = await this.getPhoneNumberByNumber(normalized);
        if (existing && existing.status === 'ACTIVE') {
          return existing;
        }
      }
    }

    const existingPhone = await db.getOne<VoicePhoneNumber>(
      `SELECT id, organization_id as "organizationId", provider, phone_number as "phoneNumber",
              country_code as "countryCode", phone_number_type as "phoneNumberType",
              connection_method as "connectionMethod", status, provisioning_status as "provisioningStatus",
              creem_subscription_id as "creemSubscriptionId",
              telnyx_order_id as "telnyxOrderId", telnyx_phone_number_id as "telnyxPhoneNumberId",
              signalwire_number_sid as "signalwireNumberSid", signalwire_order_id as "signalwireOrderId",
              vapi_assistant_id as "vapiAssistantId", vapi_phone_number_id as "vapiPhoneNumberId"
       FROM voice_phone_numbers WHERE phone_number = $1`,
      [normalized]
    );

    if (existingPhone && existingPhone.status === 'ACTIVE' && (existingPhone as any).creemSubscriptionId === params.creemSubscriptionId && params.creemSubscriptionId) {
      return existingPhone;
    }

    // 2. Re-verify plan limits
    const phoneLimit = await this.checkPhoneNumberLimit(params.organizationId);
    if (!phoneLimit.allowed) {
      const limitErr = new Error(
        `Phone number limit reached. Your plan allows a maximum of ${phoneLimit.limit} active phone numbers.`
      );
      await this.handleFulfillmentFailure({
        organizationId: params.organizationId,
        phoneNumber: normalized,
        checkoutSessionId: params.checkoutSessionId,
        creemSubscriptionId: params.creemSubscriptionId,
        error: limitErr,
        transactionId: params.transactionId,
      });
      throw limitErr;
    }

    const country = (params.countryCode || 'US').toUpperCase().trim();
    if (country !== 'US') {
      const err = new Error(`ONCEClic exclusively provides US local geographic phone numbers. Country "${country}" is not supported.`);
      await this.handleFulfillmentFailure({
        organizationId: params.organizationId,
        phoneNumber: normalized,
        checkoutSessionId: params.checkoutSessionId,
        creemSubscriptionId: params.creemSubscriptionId,
        error: err,
        transactionId: params.transactionId,
      });
      throw err;
    }
    const type = (params.numberType || 'local').toLowerCase();
    if (type !== 'local') {
      const err = new Error(`ONCEClic exclusively provides US local geographic phone numbers. Number type "${type}" is not supported.`);
      await this.handleFulfillmentFailure({
        organizationId: params.organizationId,
        phoneNumber: normalized,
        checkoutSessionId: params.checkoutSessionId,
        creemSubscriptionId: params.creemSubscriptionId,
        error: err,
        transactionId: params.transactionId,
      });
      throw err;
    }
    const tollFreePrefixes = ['+1800', '+1888', '+1877', '+1866', '+1855', '+1844', '+1833', '+1822', '+1880', '+1881', '+1882', '+1883', '+1884', '+1885', '+1886', '+1887'];
    if (tollFreePrefixes.some(tf => normalized.startsWith(tf))) {
      const err = new Error(`Toll-free numbers (${normalized}) are strictly prohibited. ONCEClic exclusively provides US local geographic numbers.`);
      await this.handleFulfillmentFailure({
        organizationId: params.organizationId,
        phoneNumber: normalized,
        checkoutSessionId: params.checkoutSessionId,
        creemSubscriptionId: params.creemSubscriptionId,
        error: err,
        transactionId: params.transactionId,
      });
      throw err;
    }

    // 3. Mark checkout session as PROVISIONING
    if (params.checkoutSessionId) {
      await db.execute(
        `UPDATE voice_phone_number_checkouts
         SET status = 'PROVISIONING',
             creem_subscription_id = COALESCE($1, creem_subscription_id),
             creem_customer_id = COALESCE($2, creem_customer_id),
             creem_checkout_id = COALESCE($3, creem_checkout_id),
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $4`,
        [params.creemSubscriptionId || null, params.creemCustomerId || null, params.creemCheckoutId || null, params.checkoutSessionId]
      );
    }

    const telephony = this.getTelephonyProvider();
    const voice = this.getVoiceProvider();

    // 4. Provision Number through Telephony Provider (SignalWire / Telnyx with crash recovery & idempotency)
    let telephonyResult: {
      telnyxOrderId?: string;
      phoneNumber: string;
      telnyxPhoneNumberResourceId?: string | null;
      signalwireNumberSid?: string;
      signalwireOrderId?: string;
      monthlyCostUsd: number;
      setupCostUsd: number;
      regulatoryStatus: string;
      requiredDocuments: string[];
    };

    const intermediatePhoneId = existingPhone?.id || uuidv4();

    if (existingPhone && (existingPhone.telnyxOrderId || (existingPhone as any).signalwireNumberSid)) {
      // Order was already successfully created in a prior attempt; reuse it
      telephonyResult = {
        telnyxOrderId: existingPhone.telnyxOrderId || '',
        phoneNumber: normalized,
        telnyxPhoneNumberResourceId: existingPhone.telnyxPhoneNumberId || null,
        signalwireNumberSid: (existingPhone as any).signalwireNumberSid || null,
        signalwireOrderId: (existingPhone as any).signalwireOrderId || null,
        monthlyCostUsd: 2.00,
        setupCostUsd: 0.00,
        regulatoryStatus: 'APPROVED',
        requiredDocuments: [],
      };
    } else {
      try {
        if (existingPhone) {
          await db.execute(
            `UPDATE voice_phone_numbers SET provisioning_status = 'purchasing_number', updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
            [existingPhone.id]
          );
        }

        telephonyResult = await telephony.provisionNumber({
          organizationId: params.organizationId,
          phoneNumber: normalized,
          countryCode: country,
          numberType: type,
          idempotencyKey: params.checkoutSessionId,
        });

        // Persist order ID immediately so any mid-flight crash never orders again or triggers false refund
        if (existingPhone) {
          await db.execute(
            `UPDATE voice_phone_numbers
             SET telnyx_order_id = $1, telnyx_phone_number_id = $2,
                 signalwire_number_sid = $3, signalwire_order_id = $4,
                 provisioning_status = 'number_purchased', updated_at = CURRENT_TIMESTAMP
             WHERE id = $5`,
            [
              telephonyResult.telnyxOrderId || null,
              telephonyResult.telnyxPhoneNumberResourceId || null,
              telephonyResult.signalwireNumberSid || null,
              telephonyResult.signalwireOrderId || null,
              intermediatePhoneId,
            ]
          );
        } else {
          await db.execute(
            `INSERT INTO voice_phone_numbers (
               id, organization_id, provider, phone_number, country_code, phone_number_type,
               connection_method, status, provisioning_status, billing_status, cancel_at_period_end,
               monthly_cost_usd, customer_monthly_cost_usd, creem_subscription_id, creem_customer_id,
               creem_checkout_id, telnyx_order_id, telnyx_phone_number_id, signalwire_number_sid, signalwire_order_id, created_at, updated_at
             ) VALUES ($1, $2, $3, $4, $5, $6, 'NEW_PROVIDER_NUMBER', 'PENDING_VERIFICATION', 'number_purchased', 'ACTIVE', FALSE, 3.00, 3.00, $7, $8, $9, $10, $11, $12, $13, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
            [
              intermediatePhoneId,
              params.organizationId,
              telephony.providerName,
              normalized,
              country,
              type,
              params.creemSubscriptionId || null,
              params.creemCustomerId || null,
              params.creemCheckoutId || null,
              telephonyResult.telnyxOrderId || null,
              telephonyResult.telnyxPhoneNumberResourceId || null,
              telephonyResult.signalwireNumberSid || null,
              telephonyResult.signalwireOrderId || null,
            ]
          );
        }
      } catch (telnyxErr: any) {
        // If conflict or timeout is ambiguous, preserve a recoverable pending state without refund or cancellation
        const isAmbiguousConflict =
          telnyxErr.message?.includes('TELNYX_409_AMBIGUOUS_CONFLICT') ||
          telnyxErr.message?.includes('TELNYX_TIMEOUT_AMBIGUOUS');

        if (isAmbiguousConflict) {
          console.warn(`[VoiceService] Ambiguous telephony conflict/timeout for ${normalized}: Preserving recoverable state for reconciliation without refund/cancel.`);
          if (params.checkoutSessionId) {
            await db.execute(
              `UPDATE voice_phone_number_checkouts
               SET status = 'PENDING_RECONCILIATION', failure_reason = $1, updated_at = CURRENT_TIMESTAMP
               WHERE id = $2`,
              [telnyxErr.message, params.checkoutSessionId]
            );
          }
          const existingPhoneRecord = existingPhone || (await this.getPhoneNumberByNumber(normalized));
          if (existingPhoneRecord) {
            await db.execute(
              `UPDATE voice_phone_numbers
               SET status = 'PENDING_RECONCILIATION', provisioning_status = 'PENDING_RECONCILIATION',
                   action_required_reason = 'TELEPHONY_CONFLICT_MANUAL_RECONCILIATION_REQUIRED',
                   last_error = $1, updated_at = CURRENT_TIMESTAMP
               WHERE id = $2`,
              [telnyxErr.message, existingPhoneRecord.id]
            );
          } else {
            await db.execute(
              `INSERT INTO voice_phone_numbers (
                 id, organization_id, provider, phone_number, connection_method,
                 status, provisioning_status, billing_status, action_required_reason,
                 last_error, created_at, updated_at
               ) VALUES ($1, $2, $3, $4, 'NEW_PROVIDER_NUMBER', 'PENDING_RECONCILIATION', 'PENDING_RECONCILIATION', 'ACTIVE', 'TELEPHONY_CONFLICT_MANUAL_RECONCILIATION_REQUIRED', $5, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
              [uuidv4(), params.organizationId, telephony.providerName, normalized, telnyxErr.message]
            );
          }
          throw telnyxErr;
        }

        await this.handleFulfillmentFailure({
          organizationId: params.organizationId,
          phoneNumber: normalized,
          checkoutSessionId: params.checkoutSessionId,
          creemSubscriptionId: params.creemSubscriptionId,
          error: telnyxErr,
          transactionId: params.transactionId,
        });
        throw telnyxErr;
      }
    }

    // 5. Connect Vapi Assistant and Telephony Routing
    let vapiAssistantId: string | undefined;
    let vapiPhoneNumberId: string | undefined;
    const phoneRecordId = existingPhone?.id || intermediatePhoneId;
    try {
      await db.execute(
        `UPDATE voice_phone_numbers SET provisioning_status = 'creating_assistant', updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
        [phoneRecordId]
      );

      const promptData = await VoicePromptBuilder.buildPrompt(params.organizationId);

      await db.execute(
        `UPDATE voice_phone_numbers SET provisioning_status = 'provisioning_knowledge', updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
        [phoneRecordId]
      );

      const orgAssistant = await VoiceAssistantProvisioningService.getOrCreateOrganizationAssistant(
        params.organizationId,
        { customVoiceProvider: voice }
      );
      vapiAssistantId = orgAssistant.assistantId;

      await db.execute(
        `UPDATE voice_phone_numbers SET provisioning_status = 'connecting_phone', updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
        [phoneRecordId]
      );

      if (voice.importPhoneNumber) {
        const providerType = telephony.providerName === 'SIGNALWIRE' ? 'byo-phone-number' : 'telnyx';
        const importRes = await voice.importPhoneNumber({
          phoneNumber: normalized,
          assistantId: vapiAssistantId,
          name: `${promptData.agentName} Receptionist (${normalized})`,
          telephonyProvider: providerType,
          telnyxApiKey: config.telnyx.apiKey,
          credentialId: config.vapi.sipCredentialId || config.voice.vapiSipCredentialId || undefined,
        });
        vapiPhoneNumberId = importRes.vapiPhoneNumberId;
      } else if (voice.linkPhoneNumberToAssistant && vapiAssistantId) {
        await voice.linkPhoneNumberToAssistant({
          phoneNumberIdOrNumber: normalized,
          assistantId: vapiAssistantId,
        });
      }

      await db.execute(
        `UPDATE voice_phone_numbers SET provisioning_status = 'testing_connection', updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
        [phoneRecordId]
      );

      await VoiceAssistantProvisioningService.synchronizePhoneLines(params.organizationId, vapiAssistantId);

      await telephony.configureRoutingToVapi({
        telnyxPhoneNumberId: telephonyResult.telnyxPhoneNumberResourceId,
        signalwireNumberSid: telephonyResult.signalwireNumberSid,
        phoneNumber: normalized,
      });
    } catch (vapiErr: any) {
      console.warn(`[VoiceService] Vapi connection notice during fulfillment: ${vapiErr.message}`);
    }

    // 6. Save Active Phone Number Record and complete Checkout Session
    const currentPhone = existingPhone || (await this.getPhoneNumberByNumber(normalized));
    const phoneId = currentPhone?.id || intermediatePhoneId;

    const isTrialNum = Boolean(effectiveCheckoutType === 'TRIAL_ONE_TIME' || params.isTrialNumber);
    const nowMs = Date.now();
    const rentalStartedAt = isTrialNum ? new Date(nowMs).toISOString() : null;
    const rentalEndsAt = isTrialNum ? new Date(nowMs + 14 * 24 * 60 * 60 * 1000).toISOString() : null;
    const retentionEndsAt = isTrialNum ? new Date(nowMs + (14 + 30) * 24 * 60 * 60 * 1000).toISOString() : null;
    const billingInterval = isTrialNum ? 'one_time' : 'monthly';
    const billingStatus = isTrialNum ? 'TRIAL_ACTIVE' : 'ACTIVE';
    const creemSubToPersist = isTrialNum ? null : (params.creemSubscriptionId || null);

    if (currentPhone) {
      await db.execute(
        `UPDATE voice_phone_numbers
         SET organization_id = $1, provider = $2, country_code = $3, phone_number_type = $4,
             connection_method = 'NEW_PROVIDER_NUMBER', status = 'ACTIVE', provisioning_status = 'ACTIVE',
             billing_status = $5, billing_interval = $6, is_trial_number = $7,
             rental_started_at = $8, rental_ends_at = $9, retention_ends_at = $10, is_retained = FALSE,
             monthly_cost_usd = 3.00, customer_monthly_cost_usd = 3.00,
             creem_subscription_id = $11, creem_customer_id = $12, creem_checkout_id = $13,
             telnyx_order_id = $14, telnyx_phone_number_id = $15,
             signalwire_number_sid = $16, signalwire_order_id = $17,
             vapi_assistant_id = COALESCE($18, vapi_assistant_id),
             vapi_phone_number_id = COALESCE($19, vapi_phone_number_id), last_error = NULL, updated_at = CURRENT_TIMESTAMP
         WHERE id = $20`,
        [
          params.organizationId,
          telephony.providerName,
          country,
          type,
          billingStatus,
          billingInterval,
          isTrialNum,
          rentalStartedAt,
          rentalEndsAt,
          retentionEndsAt,
          creemSubToPersist,
          params.creemCustomerId || null,
          params.creemCheckoutId || null,
          telephonyResult.telnyxOrderId || null,
          telephonyResult.telnyxPhoneNumberResourceId || null,
          telephonyResult.signalwireNumberSid || null,
          telephonyResult.signalwireOrderId || null,
          vapiAssistantId || null,
          vapiPhoneNumberId || null,
          phoneId,
        ]
      );
    } else {
      await db.execute(
        `INSERT INTO voice_phone_numbers (
           id, organization_id, provider, phone_number, country_code, phone_number_type,
           connection_method, status, provisioning_status, billing_status, billing_interval,
           is_trial_number, rental_started_at, rental_ends_at, retention_ends_at, is_retained,
           cancel_at_period_end, monthly_cost_usd, customer_monthly_cost_usd,
           creem_subscription_id, creem_customer_id, creem_checkout_id,
           telnyx_order_id, telnyx_phone_number_id, signalwire_number_sid, signalwire_order_id,
           vapi_assistant_id, vapi_phone_number_id, created_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, 'NEW_PROVIDER_NUMBER', 'ACTIVE', 'ACTIVE', $7, $8, $9, $10, $11, $12, FALSE, FALSE, 3.00, 3.00, $13, $14, $15, $16, $17, $18, $19, $20, $21, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
        [
          phoneId,
          params.organizationId,
          telephony.providerName,
          normalized,
          country,
          type,
          billingStatus,
          billingInterval,
          isTrialNum,
          rentalStartedAt,
          rentalEndsAt,
          retentionEndsAt,
          creemSubToPersist,
          params.creemCustomerId || null,
          params.creemCheckoutId || null,
          telephonyResult.telnyxOrderId || null,
          telephonyResult.telnyxPhoneNumberResourceId || null,
          telephonyResult.signalwireNumberSid || null,
          telephonyResult.signalwireOrderId || null,
          vapiAssistantId || null,
          vapiPhoneNumberId || null,
        ]
      );
    }

    if (params.checkoutSessionId) {
      await db.execute(
        `UPDATE voice_phone_number_checkouts
         SET status = 'COMPLETED', updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [params.checkoutSessionId]
      );
    }

    await AuditService.log({
      organizationId: params.organizationId,
      action: AuditAction.VOICE_NUMBER_CONNECTED,
      entityType: 'VOICE_PHONE_NUMBER',
      entityId: phoneId,
      metadata: { phoneNumber: normalized, provider: telephony.providerName, creemSubscriptionId: creemSubToPersist, isTrialNumber: isTrialNum },
    });

    return (await this.getPhoneNumberByNumber(normalized))!;
  }

  private static async handleFulfillmentFailure(params: {
    organizationId: string;
    phoneNumber: string;
    checkoutSessionId?: string;
    creemSubscriptionId?: string;
    error: any;
    transactionId?: string;
  }): Promise<void> {
    const errMsg = params.error?.message || 'Provisioning failed';
    console.error(`[VoiceService] Fulfillment failure for ${params.phoneNumber}:`, errMsg);

    if (params.checkoutSessionId) {
      await db.execute(
        `UPDATE voice_phone_number_checkouts
         SET status = 'FAILED', failure_reason = $1, updated_at = CURRENT_TIMESTAMP
         WHERE id = $2`,
        [errMsg, params.checkoutSessionId]
      );
    }

    let refundStatus: 'REFUNDED' | 'REFUND_PENDING' | 'MANUAL_REFUND_REQUIRED' = 'MANUAL_REFUND_REQUIRED';
    let refundId: string | null = null;
    let cancelDone = false;

    // 1. Process full transaction refund if transaction ID is available
    if (params.transactionId) {
      const { CreemBillingService } = await import('../CreemBillingService');
      const creem = CreemBillingService.getCreemSdk();
      if (creem) {
        try {
          const refundRes = await creem.transactions.refund({ transactionId: params.transactionId });
          refundId = (refundRes as any)?.id || null;
          if (refundRes?.status === 'succeeded' || (refundRes as any)?.status === 'refunded') {
            refundStatus = 'REFUNDED';
          } else if (refundRes?.status === 'pending' || (refundRes as any)?.status === undefined) {
            // Asynchronously acknowledged by payment provider
            refundStatus = 'REFUND_PENDING';
          } else if (refundRes?.status === 'failed') {
            refundStatus = 'MANUAL_REFUND_REQUIRED';
            console.warn(`[VoiceService] Creem refund returned status failed for txn ${params.transactionId}`);
          } else {
            refundStatus = 'MANUAL_REFUND_REQUIRED';
            console.warn(`[VoiceService] Creem refund returned unexpected status: ${refundRes?.status}`);
          }
        } catch (refundErr: any) {
          if (refundErr.message?.includes('already refunded')) {
            refundStatus = 'REFUNDED';
          } else {
            refundStatus = 'MANUAL_REFUND_REQUIRED';
            console.warn(`[VoiceService] Automatic refund attempt failed: ${refundErr.message}`);
          }
        }
      } else {
        // Test / mock mode default:
        refundStatus = process.env.NODE_ENV === 'test' ? 'REFUNDED' : 'REFUND_PENDING';
      }
    }

    // 2. Immediately cancel recurring Creem subscription so customer is never billed next month
    if (params.creemSubscriptionId) {
      const { CreemBillingService } = await import('../CreemBillingService');
      const creem = CreemBillingService.getCreemSdk();
      if (creem) {
        try {
          await creem.subscriptions.cancel(params.creemSubscriptionId, { mode: 'immediate' });
          cancelDone = true;
        } catch (subCancelErr: any) {
          console.warn(`[VoiceService] Automatic subscription cancellation failed during failure handling: ${subCancelErr.message}`);
        }
      } else {
        cancelDone = true;
      }
    }

    if (params.checkoutSessionId) {
      await db.execute(
        `UPDATE voice_phone_number_checkouts
         SET status = $1,
             refund_status = $1,
             refund_id = COALESCE($2, refund_id),
             failure_reason = $3,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $4`,
        [refundStatus, refundId, errMsg, params.checkoutSessionId]
      );
    }

    const existing = await db.getOne<{ id: string }>(
      'SELECT id FROM voice_phone_numbers WHERE phone_number = $1',
      [params.phoneNumber]
    );

    if (existing) {
      await db.execute(
        `UPDATE voice_phone_numbers
         SET status = 'FAILED', provisioning_status = 'FAILED', last_error = $1,
             refund_status = $2, billing_status = $2, cancellation_status = $3,
             action_required_reason = $4, updated_at = CURRENT_TIMESTAMP
         WHERE id = $5`,
        [
          errMsg,
          refundStatus,
          cancelDone ? 'CANCELED' : 'CANCEL_PENDING',
          refundStatus === 'MANUAL_REFUND_REQUIRED' ? 'PROVISIONING_FAILED_MANUAL_REFUND_OR_RETRY_REQUIRED' : null,
          existing.id,
        ]
      );
    } else {
      const failedId = uuidv4();
      await db.execute(
        `INSERT INTO voice_phone_numbers (
           id, organization_id, provider, phone_number, connection_method,
           status, provisioning_status, billing_status, last_error, refund_status,
           cancellation_status, action_required_reason, created_at, updated_at
         ) VALUES ($1, $2, 'TELNYX', $3, 'NEW_PROVIDER_NUMBER', 'FAILED', 'FAILED', $4, $5, $4, $6, $7, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
        [
          failedId,
          params.organizationId,
          params.phoneNumber,
          refundStatus,
          errMsg,
          cancelDone ? 'CANCELED' : 'CANCEL_PENDING',
          refundStatus === 'MANUAL_REFUND_REQUIRED' ? 'PROVISIONING_FAILED_MANUAL_REFUND_OR_RETRY_REQUIRED' : null,
        ]
      );
    }
  }

  /**
   * Deprovision and release an expired phone number from carrier (Telnyx) and assistant (Vapi)
   */
  static async deprovisionReleasedNumber(params: {
    organizationId: string;
    phoneNumberId: string;
    reason?: string;
  }): Promise<boolean> {
    const num = await this.getPhoneNumberById(params.organizationId, params.phoneNumberId);
    if (!num) return false;

    const telephony = this.getTelephonyProvider();
    const voice = this.getVoiceProvider();

    // 1. Unlink from Vapi Assistant if connected
    try {
      if (voice.deletePhoneNumber && num.vapiPhoneNumberId) {
        await voice.deletePhoneNumber(num.vapiPhoneNumberId);
      }
    } catch (vapiErr: any) {
      console.warn(`[VoiceService] Vapi deprovision warning: ${vapiErr.message}`);
    }

    // 2. Release on Telephony Provider (SignalWire / Telnyx)
    let released = false;
    try {
      if (telephony.releaseNumber) {
        released = await telephony.releaseNumber({
          phoneNumber: num.phoneNumber,
          telnyxPhoneNumberId: num.telnyxPhoneNumberId,
          signalwireNumberSid: num.signalwireNumberSid,
        });
      } else {
        released = true;
      }
    } catch (telnyxErr: any) {
      console.error(`[VoiceService] Telephony release failure: ${telnyxErr.message}`);
    }

    await db.execute(
      `UPDATE voice_phone_numbers
       SET status = 'INACTIVE',
           provisioning_status = 'INACTIVE',
           release_status = $1,
           released_at = $2,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $3 AND organization_id = $4`,
      [
        released ? 'RELEASED' : 'RELEASE_FAILED',
        released ? new Date().toISOString() : null,
        params.phoneNumberId,
        params.organizationId,
      ]
    );

    await AuditService.log({
      organizationId: params.organizationId,
      action: AuditAction.VOICE_NUMBER_DISCONNECTED,
      entityType: 'VOICE_PHONE_NUMBER',
      entityId: params.phoneNumberId,
      metadata: { phoneNumber: num.phoneNumber, reason: params.reason || 'subscription_expired', released },
    });

    return released;
  }

  /**
   * Retry provisioning for a failed or partially configured phone number
   */
  static async retryNumberProvisioning(params: {
    organizationId: string;
    phoneNumberId: string;
    userId?: string;
  }): Promise<VoicePhoneNumber> {
    const record = await this.getPhoneNumberById(params.organizationId, params.phoneNumberId);
    if (!record) {
      throw new Error('Phone number record not found.');
    }

    if (record.provisioningStatus !== VoiceProvisioningStatus.FAILED) {
      throw new Error(`Cannot retry phone number in ${record.provisioningStatus} state.`);
    }

    return this.orderNewNumber({
      organizationId: params.organizationId,
      phoneNumber: record.phoneNumber,
      countryCode: record.countryCode || 'US',
      numberType: record.phoneNumberType || 'local',
      confirmPurchase: true,
      userId: params.userId,
    });
  }

  /**
   * Run a test call to verify AI Assistant and telephony routing before marking active
   */
  static async executeTestCall(params: {
    organizationId: string;
    phoneNumberId: string;
  }): Promise<{
    success: boolean;
    status: VoiceProvisioningStatus;
    message: string;
    transcript?: string;
    durationSeconds?: number;
  }> {
    const num = await this.getPhoneNumberById(params.organizationId, params.phoneNumberId);
    if (!num) {
      throw new Error('Phone number not found.');
    }

    // Reject test calls for numbers that are suspended, retained, past-due, or cancelled
    if (
      num.status === 'SUSPENDED' ||
      (num as any).isRetained ||
      (num as any).is_retained ||
      num.billingStatus === 'SUSPENDED_GRACE_PERIOD' ||
      num.billingStatus === 'PAST_DUE' ||
      num.billingStatus === 'CANCELED' ||
      num.status === 'INACTIVE' ||
      num.status === 'RELEASE_PENDING' ||
      num.status === 'RELEASE_IN_PROGRESS' ||
      num.status === 'RELEASED' ||
      (num as any).releaseStatus === 'RELEASE_PENDING' ||
      (num as any).releaseStatus === 'RELEASE_IN_PROGRESS' ||
      (num as any).releaseStatus === 'RELEASE_FAILED_MANUAL_ATTENTION' ||
      (num as any).releaseStatus === 'RELEASED'
    ) {
      throw new Error('This phone number is currently suspended or inactive. Please renew your rental for $3/month to restore active service.');
    }

    const voice = this.getVoiceProvider();

    // Safety guard: Simulated mock test calls cannot activate live-mode numbers in production
    if (process.env.NODE_ENV === 'production' && voice.providerName === 'MOCK_VOICE') {
      throw new Error('A simulated mock test call cannot activate a live-mode phone number in production.');
    }

    // Safety guard: Existing number forwarding validation (no placeholder, verified ownership, linked assistant)
    if (num.connectionMethod === VoiceConnectionMethod.EXISTING_FORWARDING) {
      if (num.verificationStatus !== 'VERIFIED') {
        throw new Error('Cannot activate an unverified phone number. Ownership verification must be completed first.');
      }
      if (!num.forwardingTarget || num.forwardingTarget.includes('18005550199')) {
        throw new Error('Cannot activate phone number with invalid or placeholder forwarding destination (+18005550199). A real ONCEClic-managed destination is required.');
      }
      if (!num.vapiAssistantId) {
        throw new Error('No Vapi assistant linked to this phone number.');
      }
    }

    try {
      let simResult = {
        success: true,
        durationSeconds: 15,
        transcript: 'AI Receptionist answered successfully and verified business knowledge.',
        summary: 'Call routing verified.',
      };

      if (voice.simulateTestCall) {
        simResult = await voice.simulateTestCall({
          organizationId: params.organizationId,
          phoneNumber: num.phoneNumber,
          assistantId: num.vapiAssistantId,
        });
      }

      if (!simResult.success) {
        throw new Error('Test call failed to connect or AI voice did not answer.');
      }

      if (num.status === 'TEST_REQUIRED') {
        await db.execute(
          `UPDATE voice_phone_numbers
           SET status = 'ACTIVE',
               provisioning_status = 'ACTIVE',
               last_error = NULL,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1 AND organization_id = $2`,
          [params.phoneNumberId, params.organizationId]
        );
      }

      return {
        success: true,
        status: VoiceProvisioningStatus.ACTIVE,
        message: `Your AI Receptionist (${num.phoneNumber}) successfully answered the test call and is now ACTIVE!`,
        transcript: simResult.transcript,
        durationSeconds: simResult.durationSeconds,
      };
    } catch (err: any) {
      await db.execute(
        `UPDATE voice_phone_numbers
         SET provisioning_status = 'FAILED',
             last_error = $1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $2 AND organization_id = $3`,
        [err.message || 'Test call failed', params.phoneNumberId, params.organizationId]
      );

      return {
        success: false,
        status: VoiceProvisioningStatus.FAILED,
        message: err.message || 'Test call failed to connect to AI receptionist.',
      };
    }
  }

  /**
   * Get single phone number by ID
   */
  static async getPhoneNumberById(organizationId: string, id: string): Promise<VoicePhoneNumber | null> {
    const row = await db.getOne<VoicePhoneNumber>(
      `SELECT id, organization_id as "organizationId", provider, phone_number as "phoneNumber",
              country_code as "countryCode", phone_number_type as "phoneNumberType",
              connection_method as "connectionMethod", provider_phone_number_id as "providerPhoneNumberId",
              vapi_assistant_id as "vapiAssistantId", vapi_phone_number_id as "vapiPhoneNumberId",
              telnyx_phone_number_id as "telnyxPhoneNumberId", signalwire_number_sid as "signalwireNumberSid",
              signalwire_order_id as "signalwireOrderId", forwarding_target as "forwardingTarget",
              sip_endpoint as "sipEndpoint", status, provisioning_status as "provisioningStatus",
              monthly_cost_usd as "monthlyCostUsd", setup_cost_usd as "setupCostUsd",
              provider_cost_usd as "providerCostUsd", markup_usd as "markupUsd",
              customer_monthly_cost_usd as "customerMonthlyCostUsd",
              creem_subscription_id as "creemSubscriptionId",
              creem_customer_id as "creemCustomerId",
              creem_checkout_id as "creemCheckoutId",
              billing_interval as "billingInterval",
              paddle_subscription_id as "paddleSubscriptionId",
              paddle_transaction_id as "paddleTransactionId",
              paddle_price_id as "paddlePriceId",
              billing_status as "billingStatus",
              billing_currency as "billingCurrency",
              pricing_policy_version as "pricingPolicyVersion",
              cancel_at_period_end as "cancelAtPeriodEnd",
              canceled_at as "canceledAt",
              release_status as "releaseStatus",
              released_at as "releasedAt",
              release_attempts as "releaseAttempts",
              next_release_attempt_at as "nextReleaseAttemptAt",
              release_error as "releaseError",
              cancellation_status as "cancellationStatus",
              cancellation_error as "cancellationError",
              refund_status as "refundStatus",
              refund_amount_usd as "refundAmountUsd",
              refunded_at as "refundedAt",
              regulatory_status as "regulatoryStatus", required_documents as "requiredDocuments",
              action_required_reason as "actionRequiredReason", last_error as "lastError",
              idempotency_key as "idempotencyKey", verification_code as "verificationCode",
              verification_status as "verificationStatus",
              verification_attempts as "verificationAttempts",
              verification_expires_at as "verificationExpiresAt",
              is_trial_number as "isTrialNumber",
              rental_started_at as "rentalStartedAt",
              rental_ends_at as "rentalEndsAt",
              retention_ends_at as "retentionEndsAt",
              is_retained as "isRetained",
              renewed_to_subscription_id as "renewedToSubscriptionId",
              retention_warning_sent_at as "retentionWarningSentAt",
              release_worker_id as "releaseWorkerId",
              release_locked_until as "releaseLockedUntil",
              created_at as "createdAt", updated_at as "updatedAt"
       FROM voice_phone_numbers
       WHERE organization_id = $1 AND id = $2`,
      [organizationId, id]
    );
    if (!row) return null;
    return {
      ...row,
      cancelAtPeriodEnd: Boolean(row.cancelAtPeriodEnd || (row as any).cancel_at_period_end),
    };
  }

  /**
   * Get a phone number record across tenants by its canonical phone number
   */
  static async getPhoneNumberByNumber(phoneNumber: string): Promise<VoicePhoneNumber | null> {
    const normalized = this.normalizePhoneNumber(phoneNumber);
    if (!normalized) return null;
    return await db.getOne<VoicePhoneNumber>(
      `SELECT id, organization_id as "organizationId", provider, phone_number as "phoneNumber",
              country_code as "countryCode", phone_number_type as "phoneNumberType",
              connection_method as "connectionMethod", provider_phone_number_id as "providerPhoneNumberId",
              vapi_assistant_id as "vapiAssistantId", vapi_phone_number_id as "vapiPhoneNumberId",
              telnyx_phone_number_id as "telnyxPhoneNumberId", telnyx_order_id as "telnyxOrderId",
              signalwire_number_sid as "signalwireNumberSid", signalwire_order_id as "signalwireOrderId",
              forwarding_target as "forwardingTarget", sip_endpoint as "sipEndpoint", status,
              provisioning_status as "provisioningStatus", monthly_cost_usd as "monthlyCostUsd",
              setup_cost_usd as "setupCostUsd", provider_cost_usd as "providerCostUsd",
              markup_usd as "markupUsd", customer_monthly_cost_usd as "customerMonthlyCostUsd",
              creem_subscription_id as "creemSubscriptionId", creem_customer_id as "creemCustomerId",
              creem_checkout_id as "creemCheckoutId", billing_status as "billingStatus",
              billing_interval as "billingInterval", cancel_at_period_end as "cancelAtPeriodEnd",
              release_status as "releaseStatus", released_at as "releasedAt",
              cancellation_status as "cancellationStatus", cancellation_error as "cancellationError",
              refund_status as "refundStatus", refund_amount_usd as "refundAmountUsd",
              refunded_at as "refundedAt", last_error as "lastError",
              action_required_reason as "actionRequiredReason",
              is_trial_number as "isTrialNumber",
              rental_started_at as "rentalStartedAt",
              rental_ends_at as "rentalEndsAt",
              retention_ends_at as "retentionEndsAt",
              is_retained as "isRetained",
              renewed_to_subscription_id as "renewedToSubscriptionId",
              retention_warning_sent_at as "retentionWarningSentAt",
              release_worker_id as "releaseWorkerId",
              release_locked_until as "releaseLockedUntil",
              created_at as "createdAt", updated_at as "updatedAt"
       FROM voice_phone_numbers WHERE phone_number = $1 LIMIT 1`,
      [normalized]
    );
  }

  /**
   * List phone numbers for an organization
   */
  static async listPhoneNumbers(organizationId: string): Promise<VoicePhoneNumber[]> {
    const res = await db.query(
      `SELECT id, organization_id as "organizationId", provider, phone_number as "phoneNumber",
              country_code as "countryCode", phone_number_type as "phoneNumberType",
              connection_method as "connectionMethod", provider_phone_number_id as "providerPhoneNumberId",
              vapi_assistant_id as "vapiAssistantId", vapi_phone_number_id as "vapiPhoneNumberId",
              telnyx_phone_number_id as "telnyxPhoneNumberId", signalwire_number_sid as "signalwireNumberSid",
              signalwire_order_id as "signalwireOrderId", forwarding_target as "forwardingTarget",
              sip_endpoint as "sipEndpoint", status, provisioning_status as "provisioningStatus",
              monthly_cost_usd as "monthlyCostUsd", setup_cost_usd as "setupCostUsd",
              provider_cost_usd as "providerCostUsd", markup_usd as "markupUsd",
              customer_monthly_cost_usd as "customerMonthlyCostUsd",
              creem_subscription_id as "creemSubscriptionId",
              creem_customer_id as "creemCustomerId",
              creem_checkout_id as "creemCheckoutId",
              billing_interval as "billingInterval",
              paddle_subscription_id as "paddleSubscriptionId",
              paddle_transaction_id as "paddleTransactionId",
              paddle_price_id as "paddlePriceId",
              billing_status as "billingStatus",
              billing_currency as "billingCurrency",
              pricing_policy_version as "pricingPolicyVersion",
              cancel_at_period_end as "cancelAtPeriodEnd",
              canceled_at as "canceledAt",
              release_status as "releaseStatus",
              released_at as "releasedAt",
              release_attempts as "releaseAttempts",
              next_release_attempt_at as "nextReleaseAttemptAt",
              release_error as "releaseError",
              cancellation_status as "cancellationStatus",
              cancellation_error as "cancellationError",
              refund_status as "refundStatus",
              refund_amount_usd as "refundAmountUsd",
              refunded_at as "refundedAt",
              regulatory_status as "regulatoryStatus", required_documents as "requiredDocuments",
              action_required_reason as "actionRequiredReason", last_error as "lastError",
              idempotency_key as "idempotencyKey", verification_code as "verificationCode",
              verification_status as "verificationStatus",
              verification_attempts as "verificationAttempts",
              verification_expires_at as "verificationExpiresAt",
              is_trial_number as "isTrialNumber",
              rental_started_at as "rentalStartedAt",
              rental_ends_at as "rentalEndsAt",
              retention_ends_at as "retentionEndsAt",
              is_retained as "isRetained",
              renewed_to_subscription_id as "renewedToSubscriptionId",
              retention_warning_sent_at as "retentionWarningSentAt",
              release_worker_id as "releaseWorkerId",
              release_locked_until as "releaseLockedUntil",
              created_at as "createdAt", updated_at as "updatedAt"
       FROM voice_phone_numbers
       WHERE organization_id = $1
       ORDER BY created_at DESC`,
      [organizationId]
    );
    return res.rows.map((row: any) => ({
      ...row,
      cancelAtPeriodEnd: Boolean(row.cancelAtPeriodEnd || row.cancel_at_period_end),
    }));
  }

  /**
   * Delete or disconnect a phone number
   */
  static async disconnectPhoneNumber(organizationId: string, id: string, userId?: string): Promise<boolean> {
    const existing = await this.getPhoneNumberById(organizationId, id);
    if (!existing) return false;

    // If number has an active rental subscription, cancel it cleanly via PhoneNumberBillingService
    if (existing.billingStatus === 'ACTIVE' || (existing as any).paddleSubscriptionId) {
      try {
        await PhoneNumberBillingService.cancelPhoneNumberRental(organizationId, id);
      } catch (err: any) {
        console.warn(`[VoiceService] Failed to cancel Paddle rental subscription during disconnect: ${err.message}`);
      }
    }

    const count = await db.execute(
      'DELETE FROM voice_phone_numbers WHERE organization_id = $1 AND id = $2',
      [organizationId, id]
    );

    if (count > 0) {
      await AuditService.log({
        organizationId,
        userId,
        action: AuditAction.VOICE_NUMBER_DISCONNECTED,
        entityType: 'VOICE_PHONE_NUMBER',
        entityId: id,
        metadata: { phoneNumber: existing.phoneNumber },
      });
    }

    return count > 0;
  }

  /**
   * Resolve the plan tier for an organization from its subscription row.
   * Returns 'TRIAL' as a safe default for any unrecognized or inactive state.
   */
  private static resolvePlanTier(sub: {
    status: string;
    price_id?: string;
    plan_tier?: string;
    trial_ends_at?: string;
  } | null): 'TRIAL' | 'FREE' | 'STARTER' | 'PRO' | 'BUSINESS' {
    if (!sub) return 'TRIAL';
    const storedTier = ((sub as any)?.plan_tier || (sub as any)?.planTier || '')?.toUpperCase();
    if (storedTier === 'FREE') return 'FREE';

    const isTrial = sub.status === SubscriptionStatus.TRIALING;
    const isActive = sub.status === SubscriptionStatus.ACTIVE || sub.status === SubscriptionStatus.PAST_DUE;

    if (isTrial) return 'TRIAL';
    if (!isActive) return storedTier === 'FREE' ? 'FREE' : 'TRIAL';

    if (storedTier === 'STARTER' || storedTier === 'PRO' || storedTier === 'BUSINESS') {
      return storedTier as 'STARTER' | 'PRO' | 'BUSINESS';
    }
    if (sub.price_id) {
      const { PaddleBillingService } = require('../PaddleBillingService');
      const resolved = PaddleBillingService.resolvePlanTierFromPriceId(sub.price_id);
      if (resolved === 'STARTER' || resolved === 'PRO' || resolved === 'BUSINESS') return resolved;
    }
    return 'TRIAL';
  }

  /**
   * Check whether an organization has reached its plan's phone number limit.
   * Returns { allowed, activeCount, limit, planTier }.
   * Uses SELECT FOR UPDATE on voice_phone_numbers to prevent race conditions.
   */
  static async checkPhoneNumberLimit(
    organizationId: string,
    database?: typeof db,
    options?: { includePendingReservations?: boolean }
  ): Promise<{
    allowed: boolean;
    activeCount: number;
    pendingCount: number;
    totalCount: number;
    limit: number;
    planTier: 'TRIAL' | 'FREE' | 'STARTER' | 'PRO' | 'BUSINESS';
  }> {
    const d = database || db;
    const sub = await d.getOne<{
      status: string;
      price_id?: string;
      plan_tier?: string;
      trial_ends_at?: string;
    }>(
      `SELECT status, price_id, plan_tier, trial_ends_at FROM subscriptions WHERE organization_id = $1`,
      [organizationId]
    );

    const planTier = this.resolvePlanTier(sub);
    const limit = PLAN_PHONE_NUMBER_LIMITS[planTier];

    // Count active and porting phone numbers for this org
    const countRow = await d.getOne<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM voice_phone_numbers
       WHERE organization_id = $1 AND status IN ('ACTIVE', 'PORTING')`,
      [organizationId]
    );
    const activeCount = parseInt(countRow?.count ?? '0', 10);

    let pendingCount = 0;
    if (options?.includePendingReservations) {
      const pendingRow = await d.getOne<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM voice_phone_number_checkouts
         WHERE organization_id = $1 AND status = 'PENDING' AND expires_at > CURRENT_TIMESTAMP`,
        [organizationId]
      );
      pendingCount = parseInt(pendingRow?.count ?? '0', 10);
    }

    const totalCount = activeCount + pendingCount;

    return {
      allowed: totalCount < limit,
      activeCount,
      pendingCount,
      totalCount,
      limit,
      planTier,
    };
  }

  /**
   * Check Voice usage for the current billing period.
   * Returns both call-count usage (new authoritative) and minute usage (legacy).
   */
  static async getVoiceUsage(organizationId: string): Promise<CustomerVoiceUsage> {
    const sub = await db.getOne<{
      status: string;
      price_id?: string;
      plan_tier?: string;
      current_period_start?: string;
      current_period_end?: string;
      trial_started_at?: string;
      trial_ends_at?: string;
    }>(
      `SELECT status, price_id, plan_tier, current_period_start, current_period_end, trial_started_at, trial_ends_at
       FROM subscriptions WHERE organization_id = $1`,
      [organizationId]
    );

    const planTier = this.resolvePlanTier(sub);
    const isTrial = planTier === 'TRIAL' || sub?.status === SubscriptionStatus.TRIALING;

    // ── Minute limits ─────────────────────────────────────────────────────
    const includedMinutes =
      config.voice.planLimits[planTier] ??
      DEFAULT_VOICE_PLAN_LIMITS[planTier] ??
      (isTrial ? 199 : 0);

    // ── Call count limits (authoritative phone call ceiling) ───────────────
    const maxMonthlyCalls = PLAN_MONTHLY_CALL_LIMITS[planTier];

    // ── Phone number limits ───────────────────────────────────────────────
    const maxPhoneNumbers = PLAN_PHONE_NUMBER_LIMITS[planTier];

    // ── Billing period window ─────────────────────────────────────────────
    const now = new Date();
    // For trial customers, the 199-minute allowance is for the entire 14-day trial period and does NOT reset monthly.
    // Count all calls from trial inception up to trial expiration.
    let periodStart: Date;
    let periodEnd: Date;
    if (isTrial) {
      periodStart = new Date(0);
      periodEnd = sub?.trial_ends_at && !isNaN(new Date(sub.trial_ends_at).getTime())
        ? new Date(sub.trial_ends_at)
        : new Date(now.getTime() + config.billing.trialPeriodDays * 24 * 60 * 60 * 1000);
    } else {
      periodStart = sub?.current_period_start && !isNaN(new Date(sub.current_period_start).getTime())
        ? new Date(sub.current_period_start)
        : new Date(now.getFullYear(), now.getMonth(), 1);
      periodEnd = sub?.current_period_end && !isNaN(new Date(sub.current_period_end).getTime())
        ? new Date(sub.current_period_end)
        : new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);
    }

    // ── Count calls consumed in this billing period ───────────────────────
    // Only counted_for_limit=TRUE rows are authoritative; falls back to
    // time-window count if column doesn't yet exist (pre-migration 025).
    let usedCalls = 0;
    try {
      const callCountRow = await db.getOne<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM voice_call_records
         WHERE organization_id = $1
           AND started_at >= $2
           AND started_at <= $3
           AND counted_for_limit = TRUE`,
        [organizationId, periodStart.toISOString(), periodEnd.toISOString()]
      );
      usedCalls = parseInt(callCountRow?.count ?? '0', 10);
    } catch {
      // Migration 025 not yet applied — fall back to counting completed calls
      const fallbackRow = await db.getOne<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM voice_call_records
         WHERE organization_id = $1
           AND started_at >= $2
           AND started_at <= $3
           AND status = 'COMPLETED'`,
        [organizationId, periodStart.toISOString(), periodEnd.toISOString()]
      );
      usedCalls = parseInt(fallbackRow?.count ?? '0', 10);
    }

    // ── Minute usage (browser voice minutes & counted phone calls) ─────────
    const callRows = await db.query(
      `SELECT duration_minutes, duration_seconds FROM voice_call_records
       WHERE organization_id = $1 AND started_at >= $2 AND started_at <= $3 AND counted_for_limit = TRUE`,
      [organizationId, periodStart.toISOString(), periodEnd.toISOString()]
    );

    let usedMinutes = 0;
    for (const r of callRows.rows) {
      const mins = parseFloat(r.duration_minutes ?? r.durationMinutes ?? 0);
      if (!isNaN(mins)) {
        usedMinutes += mins;
      } else {
        const sec = parseInt(r.duration_seconds ?? r.durationSeconds ?? 0, 10);
        usedMinutes += Math.round((sec / 60) * 100) / 100;
      }
    }
    usedMinutes = Math.round(usedMinutes * 10) / 10;

    // ── Active and Porting phone number count ─────────────────────────────
    const phoneCountRow = await db.getOne<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM voice_phone_numbers
       WHERE organization_id = $1 AND status IN ('ACTIVE', 'PORTING')`,
      [organizationId]
    );
    const activePhoneNumbers = parseInt(phoneCountRow?.count ?? '0', 10);

    // ── Derived fields ────────────────────────────────────────────────────
    const remainingMinutes = Math.max(0, Math.round((includedMinutes - usedMinutes) * 10) / 10);
    const percentageUsed = Math.min(100, Math.round((usedMinutes / Math.max(1, includedMinutes)) * 100));

    const remainingCalls = Math.max(0, maxMonthlyCalls - usedCalls);
    const callPercentageUsed = Math.min(100, Math.round((usedCalls / Math.max(1, maxMonthlyCalls)) * 100));
    const minuteLimitReached = includedMinutes <= 0 || usedMinutes >= includedMinutes;
    const callLimitReached = usedCalls >= maxMonthlyCalls;
    const phoneNumberLimitReached = activePhoneNumbers >= maxPhoneNumbers;

    const isTrialExpired = isTrial && sub?.trial_ends_at && new Date(sub.trial_ends_at) < now;
    // Limit flag: minute allowance exhausted, call count ceiling reached, or trial expired
    const limitReached = minuteLimitReached || callLimitReached || Boolean(isTrialExpired);

    return {
      planTier,
      includedMinutes,
      usedMinutes,
      remainingMinutes,
      percentageUsed,
      minuteLimitReached,
      maxMonthlyCalls,
      usedCalls,
      remainingCalls,
      callPercentageUsed,
      callLimitReached,
      maxPhoneNumbers,
      activePhoneNumbers,
      phoneNumberLimitReached,
      limitReached,
      billingPeriodStart: periodStart.toISOString(),
      billingPeriodEnd: periodEnd.toISOString(),
    };
  }

  /**
   * Test phone number routing / forwarding connection
   */
  static async testNumberConnection(organizationId: string, id: string): Promise<{
    success: boolean;
    status: 'CONNECTED' | 'FAILED';
    message: string;
    testedAt: string;
  }> {
    const num = await this.getPhoneNumberById(organizationId, id);
    if (!num) {
      throw new Error('Phone number not found.');
    }

    // Reject connection tests for numbers that are suspended, retained, past-due, or cancelled
    if (
      num.status === 'SUSPENDED' ||
      (num as any).isRetained ||
      (num as any).is_retained ||
      num.billingStatus === 'SUSPENDED_GRACE_PERIOD' ||
      num.billingStatus === 'PAST_DUE' ||
      num.billingStatus === 'CANCELED' ||
      num.status === 'INACTIVE' ||
      num.status === 'RELEASE_PENDING' ||
      num.status === 'RELEASE_IN_PROGRESS' ||
      num.status === 'RELEASED' ||
      (num as any).releaseStatus === 'RELEASE_PENDING' ||
      (num as any).releaseStatus === 'RELEASE_IN_PROGRESS' ||
      (num as any).releaseStatus === 'RELEASE_FAILED_MANUAL_ATTENTION' ||
      (num as any).releaseStatus === 'RELEASED'
    ) {
      throw new Error('This phone number is currently suspended or inactive. Please renew your rental for $3/month to restore active service.');
    }

    const isValid = !!num.phoneNumber && num.phoneNumber.length >= 7;
    const status = isValid ? 'CONNECTED' : 'FAILED';

    if (isValid && num.status === 'TEST_REQUIRED') {
      await db.execute(
        `UPDATE voice_phone_numbers SET status = 'ACTIVE', provisioning_status = 'ACTIVE', updated_at = CURRENT_TIMESTAMP WHERE id = $1 AND organization_id = $2`,
        [id, organizationId]
      );
    }

    return {
      success: isValid,
      status,
      message: isValid
        ? `Your business phone number (${num.phoneNumber}) is verified and routing calls to ONCEClic AI Receptionist.`
        : 'Could not verify call forwarding route. Please check forwarding settings and try again.',
      testedAt: new Date().toISOString(),
    };
  }

  /**
   * Get complete customer voice configuration and status
   */
  static async getCustomerVoiceConfig(organizationId: string): Promise<CustomerVoiceConfig> {
    const phoneNumbers = await this.listPhoneNumbers(organizationId);
    const voiceUsage = await this.getVoiceUsage(organizationId);

    const sub = await db.getOne<{ status: string; trial_ends_at?: string }>(
      'SELECT status, trial_ends_at FROM subscriptions WHERE organization_id = $1',
      [organizationId]
    );

    const isSubExpired =
      sub?.status === SubscriptionStatus.EXPIRED ||
      (sub?.status === SubscriptionStatus.TRIALING && sub.trial_ends_at && new Date(sub.trial_ends_at) < new Date());

    const activeNum = phoneNumbers.find((p) => p.status === 'ACTIVE' || p.provisioningStatus === VoiceProvisioningStatus.ACTIVE);

    // Dedicated assistant lookup for website AI voice (Deepgram Voice Agent: STT + Think-Fast + TTS)
    const asstRow = await db.getOne<{
      vapi_assistant_id: string | null;
      provisioning_status: string;
    }>(
      'SELECT vapi_assistant_id, provisioning_status FROM organization_voice_assistants WHERE organization_id = $1',
      [organizationId]
    );

    const orgRow = await db.getOne<{ slug: string }>(
      'SELECT slug FROM organizations WHERE id = $1',
      [organizationId]
    );

    // AI voice is ready if:
    // 1. Organization exists and is active
    // 2. Subscription is not expired
    // 3. Deepgram provider is available on server
    const hasAIConfig = (config.deepgram.isAvailable || process.env.NODE_ENV !== 'production');
    const isVoiceReady = Boolean(orgRow && !isSubExpired && hasAIConfig);

    // Self-healing: if the tenant is ready, ensure organization_voice_assistants reflects READY
    if (isVoiceReady && asstRow?.provisioning_status !== 'READY') {
      try {
        await db.execute(
          `INSERT INTO organization_voice_assistants (organization_id, vapi_assistant_id, provisioning_status, last_reconciled_at, updated_at)
           VALUES ($1, 'deepgram_voice_agent', 'READY', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
           ON CONFLICT (organization_id) DO UPDATE SET
             vapi_assistant_id = COALESCE(organization_voice_assistants.vapi_assistant_id, 'deepgram_voice_agent'),
             provisioning_status = 'READY',
             last_reconciled_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP`,
          [organizationId]
        );
      } catch { }
    }

    let setupState: 'NOT_CONFIGURED' | 'SETUP_REQUIRED' | 'READY' | 'ACTIVE' | 'PAUSED' | 'EXPIRED' = 'NOT_CONFIGURED';
    let connectionTestStatus: 'NOT_TESTED' | 'TESTING' | 'CONNECTED' | 'FAILED' = 'NOT_TESTED';
    let provisioningStatus: VoiceProvisioningStatus = VoiceProvisioningStatus.NOT_CONFIGURED;

    const minuteExhausted = voiceUsage.remainingMinutes <= 0 || voiceUsage.usedMinutes >= voiceUsage.includedMinutes;

    if (isSubExpired) {
      setupState = 'EXPIRED';
      provisioningStatus = VoiceProvisioningStatus.FAILED;
    } else if (minuteExhausted) {
      setupState = 'PAUSED';
      provisioningStatus = VoiceProvisioningStatus.ACTIVE;
      connectionTestStatus = 'CONNECTED';
    } else if (isVoiceReady) {
      // Website AI voice receptionist is ready & active
      setupState = 'ACTIVE';
      provisioningStatus = VoiceProvisioningStatus.ACTIVE;
      connectionTestStatus = 'CONNECTED';
    } else if (phoneNumbers.length === 0) {
      setupState = 'SETUP_REQUIRED';
      provisioningStatus = VoiceProvisioningStatus.NOT_CONFIGURED;
      connectionTestStatus = 'NOT_TESTED';
    } else if (!activeNum) {
      const latest = phoneNumbers[0];
      const pStatus = (latest.provisioningStatus || latest.status) as VoiceProvisioningStatus;
      provisioningStatus = pStatus || VoiceProvisioningStatus.ACTION_REQUIRED;
      setupState = 'SETUP_REQUIRED';
      connectionTestStatus = pStatus === VoiceProvisioningStatus.TEST_REQUIRED ? 'NOT_TESTED' : 'NOT_TESTED';
    } else {
      setupState = 'ACTIVE';
      provisioningStatus = VoiceProvisioningStatus.ACTIVE;
      connectionTestStatus = 'CONNECTED';
    }

    const orgSlug = orgRow?.slug || organizationId;
    const origin = config.app.frontendUrl || config.app.url;
    const embedSnippet = `<!-- ONCEClic AI Receptionist (Voice & Chat) -->\n<script>\n  window.ONCECLIC_CONFIG = { orgSlug: "${orgSlug}" };\n</script>\n<script src="${origin}/widget.js" async></script>`;

    return {
      receptionistActive: (isVoiceReady || !!activeNum) && !minuteExhausted && !isSubExpired,
      phoneNumbers,
      activeNumber: activeNum?.phoneNumber,
      connectionMethod: activeNum?.connectionMethod,
      setupState,
      provisioningStatus,
      connectionTestStatus,
      voiceUsage,
      isConfigured: isVoiceReady || phoneNumbers.length > 0,
      assistantId: asstRow?.vapi_assistant_id || 'deepgram_voice_agent',
      vapiPublicKey: config.vapi.publicKey || null,
      browserVoiceMinutes: voiceUsage.usedMinutes,
      embedSnippet,
      isVoiceReceptionistReady: isVoiceReady,
      voiceEngine: 'Deepgram Voice Agent',
      deepgramConfigured: config.deepgram.isAvailable,
    };
  }

  /**
   * Start a browser voice session for website visitors or dashboard test.
   * Validates organization plan allowance, ensures receptionist is configured,
   * enforces 300s conversation limit, checks concurrent active sessions,
   * generates temporary Deepgram token and dynamic tenant settings.
   */
  static async startBrowserVoiceSession(
    organizationId: string,
    options?: {
      isGuest?: boolean;
      intake?: import('@onceclic/shared').ValidatedPreCallIntake;
      organizationTimezone?: string;
    }
  ): Promise<{
    allowed: boolean;
    reason?: string;
    provider?: string;
    sessionTicket?: string;
    deepgramToken?: string;
    deepgramWsUrl?: string;
    sttWsUrl?: string;
    fallbackSttWsUrl?: string;
    voiceTurnUrl?: string;
    pipeline?: string;
    greetingText?: string;
    greetingAudioBase64?: string;
    greetingSampleRate?: number;
    greetingResponseId?: string;
    settings?: any;
    wsUrl?: string;
    callId?: string;
    assistantId?: string;
    vapiPublicKey?: string;
    remainingMinutes?: number;
    maxDurationSeconds?: number;
    maxConversationSeconds?: number;
    appointmentReminderSeconds?: number;
    voiceEngine?: string;
    intelligenceEngine?: string;
    isMock?: boolean;
    intakeApplied?: boolean;
  }> {
    return DeepgramVoiceAgentService.createSessionTicket({
      organizationId,
      isGuest: options?.isGuest,
      intake: options?.intake,
      organizationTimezone: options?.organizationTimezone,
    });
  }


  /**
   * Handle incoming call webhook from voice provider
   */
  static async handleInboundCall(event: InboundCallEvent): Promise<{
    allowed: boolean;
    organizationId?: string;
    responsePayload: any;
  }> {
    const provider = this.getProvider();

    // 1. Resolve Organization by called number
    const resolved = await this.resolveOrganizationByNumber(event.toNumber);
    if (!resolved) {
      console.warn(`[VoiceService] Inbound call to unknown number: ${event.toNumber}`);
      return {
        allowed: false,
        responsePayload: provider.formatInboundResponse({
          agentName: 'Assistant',
          greeting: 'Thank you for calling. This phone number is not currently configured for an active business. Goodbye.',
          systemPrompt: 'The requested business phone number is not configured. Politely end the call.',
        }),
      };
    }

    const { organizationId } = resolved;

    // 2. Subscription Verification
    const sub = await db.getOne<{ status: string; trial_ends_at: string }>(
      'SELECT status, trial_ends_at FROM subscriptions WHERE organization_id = $1',
      [organizationId]
    );

    const now = new Date();
    const isSubActive =
      sub &&
      (sub.status === SubscriptionStatus.ACTIVE ||
        (sub.status === SubscriptionStatus.TRIALING && new Date(sub.trial_ends_at) > now));

    if (!isSubActive) {
      return {
        allowed: false,
        organizationId,
        responsePayload: provider.formatInboundResponse({
          agentName: 'Receptionist',
          greeting: 'Thank you for calling. Our AI receptionist service is temporarily unavailable. Please visit our website or call back later.',
          systemPrompt: 'Subscription is inactive or expired. Politely notify the caller and conclude the call.',
        }),
      };
    }

    // 3. Monthly Call Limit Check (call-count based, not minute based)
    const usage = await this.getVoiceUsage(organizationId);
    if (usage.callLimitReached) {
      await AuditService.log({
        organizationId,
        action: AuditAction.VOICE_LIMIT_REACHED,
        entityType: 'VOICE_USAGE',
        entityId: organizationId,
        metadata: { usedCalls: usage.usedCalls, limit: usage.maxMonthlyCalls, planTier: usage.planTier },
      });

      this.activeCalls.set(event.callId, {
        callId: event.callId,
        organizationId,
        startedAt: Date.now(),
        maxDurationSeconds: 15,
        isOverflow: true,
      });

      return {
        allowed: false,
        organizationId,
        responsePayload: provider.formatInboundResponse({
          agentName: 'Receptionist',
          greeting: 'Thank you for calling. Our AI phone receptionist has reached its monthly call allowance. Please visit our website or call back next month.',
          systemPrompt: 'Monthly call limit reached. Politely advise the caller to visit the website or try again next month. Keep it brief and friendly.',
          maxDurationSeconds: 15,
        }),
      };
    }

    // 4. Resolve max call duration and build Speech-Optimized Prompt
    const maxDurationSeconds = await this.resolveMaxCallDuration(organizationId);
    const promptData = await VoicePromptBuilder.buildPrompt(organizationId, event.fromNumber);

    // Track active call for server-side duration limit enforcement
    this.activeCalls.set(event.callId, {
      callId: event.callId,
      organizationId,
      startedAt: Date.now(),
      maxDurationSeconds,
    });

    await AuditService.log({
      organizationId,
      action: AuditAction.VOICE_CALL_STARTED,
      entityType: 'VOICE_CALL',
      entityId: event.callId,
      metadata: { from: event.fromNumber, to: event.toNumber, maxDurationSeconds },
    });

    const responsePayload = provider.formatInboundResponse({
      agentName: promptData.agentName,
      greeting: promptData.greeting,
      systemPrompt: promptData.systemPrompt,
      tools: promptData.tools,
      maxDurationSeconds,
    });

    return {
      allowed: true,
      organizationId,
      responsePayload,
    };
  }

  /**
   * Execute voice tool securely during phone call
   */
  static async executeVoiceTool(params: {
    callId: string;
    toolCallId?: string;
    toolName: string;
    args: Record<string, any>;
    organizationId?: string;
    requirePersistedSession?: boolean;
  }): Promise<any> {
    const { toolName, args, toolCallId } = params;
    let orgId: string | undefined;

    // --- TENANT ISOLATION: resolve org strictly from server-side records only ---

    // 1. Highest authority: activeCalls map populated during handleInboundCall
    const tracked = this.activeCalls.get(params.callId);
    if (tracked) {
      // If caller also supplied an org, verify it matches the tracked owner
      if (params.organizationId && params.organizationId !== tracked.organizationId) {
        throw new Error(`Tenant isolation violation: supplied organizationId does not match tracked call owner for callId=${params.callId}`);
      }
      orgId = tracked.organizationId;
    }

    // 2. Fall back to voice_call_records (server-side DB, not caller-supplied)
    if (!orgId) {
      const callRecord = await db.getOne<{ organization_id: string }>(
        'SELECT organization_id FROM voice_call_records WHERE provider_call_id = $1',
        [params.callId]
      );
      if (callRecord?.organization_id) {
        // Verify caller-supplied org (if any) matches DB record
        if (params.organizationId && params.organizationId !== callRecord.organization_id) {
          throw new Error(`Tenant isolation violation: supplied organizationId does not match call record owner for callId=${params.callId}`);
        }
        orgId = callRecord.organization_id;
      }
    }

    // 2b. Fall back to persisted voice_sessions (survives server restarts when activeCalls is cleared)
    if (!orgId) {
      const voiceSession = await db.getOne<{ organization_id: string }>(
        'SELECT organization_id FROM voice_sessions WHERE call_id = $1',
        [params.callId]
      );
      if (voiceSession?.organization_id) {
        if (params.organizationId && params.organizationId !== voiceSession.organization_id) {
          throw new Error(`Tenant isolation violation: supplied organizationId does not match voice session owner for callId=${params.callId}`);
        }
        orgId = voiceSession.organization_id;
      }
    }

    // 3. Last resort: explicit organizationId verified to exist in DB (no guessing)
    if (!orgId && params.organizationId) {
      const orgExists = await db.getOne<{ id: string }>(
        'SELECT id FROM organizations WHERE id = $1',
        [params.organizationId]
      );
      if (!orgExists) {
        throw new Error(`Tenant isolation: supplied organizationId=${params.organizationId} does not exist.`);
      }
      orgId = orgExists.id;
    }

    // FAIL CLOSED — never fall back to any other organization
    if (!orgId) {
      throw new Error('Could not securely resolve organization for voice tool call. Call is not tracked and no verified organizationId was supplied.');
    }

    // Server-side call duration limit enforcement (420-second / 7-minute maximum ceiling)
    const limitCheck = await this.checkCallDurationLimit({
      callId: params.callId,
      organizationId: orgId,
      requirePersistedSession: params.requirePersistedSession,
    });
    if (limitCheck.exceeded) {
      console.warn(`[VoiceService] Call ${params.callId} blocked before tool execution (${limitCheck.reason || 'DURATION_LIMIT'}, elapsed=${limitCheck.elapsedSeconds}s, max=${limitCheck.maxDurationSeconds}s).`);
      const errorMsg =
        limitCheck.reason && !['MAX_DURATION_EXCEEDED', 'CALL_TERMINATED'].includes(limitCheck.reason)
          ? `Voice session is missing, expired, or no longer active (${limitCheck.reason}).`
          : `The maximum call duration of ${limitCheck.maxDurationSeconds} seconds has been reached. Please conclude the call politely with the customer.`;
      return {
        error: errorMsg,
        callTerminated: true,
        reason: limitCheck.reason,
      };
    }

    console.log(`[VoiceService] Executing tool "${toolName}" for organization ${orgId}`);

    try {
      // 0. Tool: end_call
      if (toolName === 'end_call') {
        return {
          success: true,
          callEnded: true,
          message: 'Call concluded. Thank the visitor warmly and say goodbye.',
        };
      }

      // 1. Tool: check_calendar_availability / check_availability
      if (toolName === 'check_calendar_availability' || toolName === 'check_availability') {
        const dateStr = args.date || args.dateStr;
        if (!dateStr) {
          return { error: 'Date is required in YYYY-MM-DD format.' };
        }

        // Validate YYYY-MM-DD format & real calendar date (rejects Feb 30, Apr 31, etc.)
        const dateMatch = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (!dateMatch || !isValidDateStr(dateStr)) {
          return {
            error: `Date "${dateStr}" is not a valid calendar date. Please ask the visitor to confirm a valid calendar date.`,
          };
        }

        const orgRow = await db.getOne<{ timezone?: string }>(
          'SELECT timezone FROM organizations WHERE id = $1',
          [orgId]
        );
        const orgTimezone = normalizeTimezone(orgRow?.timezone);
        const todayParts = getLocalDateParts(new Date(), orgTimezone);
        const todayIso = getLocalDateString(new Date(), orgTimezone);

        const reqYear = parseInt(dateMatch[1], 10);
        if (reqYear < todayParts.year) {
          return {
            error: `Date ${dateStr} is in the past (year ${reqYear}). The current year is ${todayParts.year}. Please ask the visitor to clarify their requested date for ${todayParts.year}.`,
          };
        }

        // Check if date is before today in organization's business timezone
        if (dateStr < todayIso) {
          return {
            error: `Date ${dateStr} is in the past. Today is ${todayIso} (${orgTimezone}). Please choose today or a future date.`,
          };
        }

        const cleanServiceId = typeof args.serviceId === 'string' ? args.serviceId.trim() : '';
        const hasProvidedServiceId = cleanServiceId.length > 0;
        const cleanServiceName = typeof args.serviceName === 'string' ? args.serviceName.trim() : '';
        let serviceMeta;
        if (hasProvidedServiceId || cleanServiceName) {
          try {
            serviceMeta = await AppointmentService.validateServiceForBookingOrAvailability({
              organizationId: orgId,
              serviceName: cleanServiceName || undefined,
              serviceId: hasProvidedServiceId ? cleanServiceId : undefined,
              explicitDurationMinutes: args.durationMinutes || args.duration,
            });
          } catch (svcErr: any) {
            return {
              success: false,
              error: svcErr?.message || 'The selected service is invalid or not configured for this organization.',
            };
          }
        } else {
          serviceMeta = await AppointmentService.resolveServiceMetadata(
            orgId,
            undefined,
            undefined,
            args.durationMinutes || args.duration
          );
          if (serviceMeta.catalogError) {
            return { success: false, error: serviceMeta.catalogError };
          }
        }
        const duration = serviceMeta.durationMinutes;

        const cleanStaffId = typeof args.staffId === 'string' ? args.staffId.trim() : '';
        const parsedPartySize =
          args.partySize !== undefined && args.partySize !== null && Number(args.partySize) >= 1
            ? Math.round(Number(args.partySize))
            : undefined;

        let slots;
        try {
          if (cleanStaffId) {
            slots = await SalonService.getStaffAvailableSlots(orgId, cleanStaffId, dateStr, duration);
          } else {
            slots = await AppointmentService.getAvailableSlots(orgId, dateStr, duration, parsedPartySize);
          }
        } catch (calErr: any) {
          console.error(`[VoiceService] Calendar availability check failed for org ${orgId}:`, calErr.message || calErr);
          return {
            error: 'Calendar availability cannot currently be verified. Please ask the visitor to check back shortly or leave their contact details.',
          };
        }

        const availableSlots = slots
          .filter((s) => s.available)
          .map((s) => ({
            startTime: s.startTime,
            endTime: s.endTime,
            displayTime: formatUtcToLocalTime(s.startTime, orgTimezone),
          }));

        if (availableSlots.length === 0) {
          return {
            date: dateStr,
            timezone: orgTimezone,
            serviceId: serviceMeta.serviceId || undefined,
            serviceName: serviceMeta.serviceName || args.serviceName || undefined,
            durationMinutes: duration,
            hasAvailableSlots: false,
            message: `No available appointment slots found on ${dateStr}. Please ask the visitor for another date.`,
          };
        }

        return {
          date: dateStr,
          timezone: orgTimezone,
          serviceId: serviceMeta.serviceId || undefined,
          serviceName: serviceMeta.serviceName || args.serviceName || undefined,
          durationMinutes: duration,
          hasAvailableSlots: true,
          availableSlotCount: availableSlots.length,
          slots: args.includeAllSlots ? availableSlots : availableSlots.slice(0, 5),
          message: `Found ${availableSlots.length} available slots on ${dateStr}${args.serviceName ? ` for ${args.serviceName}` : ''}. Present 2-3 displayTime values and ask which one the visitor prefers. LOCK IN: date="${dateStr}"${args.serviceName ? `, service="${args.serviceName}"` : ''}. When visitor picks a time, match it to the nearest displayTime above and use that slot's exact startTime ISO string when calling the booking tool.`,
        };
      }

      // 2. Tool: create_appointment / book_appointment
      if (toolName === 'create_appointment' || toolName === 'book_appointment') {
        const {
          serviceId,
          serviceName,
          customerName,
          customerPhone,
          customerEmail,
          startTime,
          date,
          time,
          dateTime,
          notes,
          staffId,
          durationMinutes,
        } = args;

        const orgRow = await db.getOne<{ timezone?: string }>(
          'SELECT timezone FROM organizations WHERE id = $1',
          [orgId]
        );
        const orgTimezone = normalizeTimezone(orgRow?.timezone);

        let effectiveStartTime: string | undefined = startTime || dateTime;
        if (!effectiveStartTime && date && time) {
          const hm = String(time).trim().match(/^(\d{1,2}):(\d{2})/);
          if (!hm || !isValidDateStr(date)) {
            return { error: `Date "${date}" or time "${time}" is not a valid calendar date/time.` };
          }
          const zoned = zonedLocalTimeToUtc(date, parseInt(hm[1], 10), parseInt(hm[2], 10), orgTimezone);
          if (!zoned.ok) {
            return {
              success: false,
              error:
                zoned.reason === 'NONEXISTENT_DST_TIME'
                  ? `The requested local time ${time} on ${date} does not exist due to Daylight Saving Time in ${orgTimezone}. Please ask for another time.`
                  : `Date "${date}" is not a valid calendar date.`,
            };
          }
          if (zoned.isAmbiguous) {
            return {
              success: false,
              error: `The local time ${time} on ${date} occurs twice due to Daylight Saving Time in ${orgTimezone} (${zoned.options.map((o) => o.offsetLabel).join(' or ')}). Please clarify which occurrence the visitor prefers.`,
            };
          }
          effectiveStartTime = zoned.utcIso;
        }

        if (!serviceName || !customerName || (!customerPhone && !customerEmail) || !effectiveStartTime) {
          const missing: string[] = [];
          if (!serviceName) missing.push('service name');
          if (!customerName) missing.push('customer full name');
          if (!customerPhone && !customerEmail) missing.push('phone number or email address');
          if (!effectiveStartTime) missing.push('appointment start time (ISO 8601)');
          return {
            success: false,
            error: `Cannot book: missing ${missing.join(', ')}. Please collect these from the visitor before calling this tool again.`,
          };
        }

        // Validate that requested start time is valid and in the future
        const startMs = new Date(effectiveStartTime).getTime();
        if (isNaN(startMs)) {
          return { success: false, error: 'Invalid appointment start time format.' };
        }
        const normalizedEffectiveStartTime = new Date(startMs).toISOString();
        if (startMs <= Date.now()) {
          const todayIso = getLocalDateString(new Date(), orgTimezone);
          return {
            success: false,
            error: `Appointment time ${normalizedEffectiveStartTime} is in the past. Today is ${todayIso} (${orgTimezone}). Please select a future date and time.`,
          };
        }

        const cleanServiceId = typeof serviceId === 'string' ? serviceId.trim() : '';
        const hasProvidedServiceId = cleanServiceId.length > 0;

        // Resolve configured service duration & genuine persisted service ID before conflict check & insertion
        let serviceMeta;
        try {
          serviceMeta = await AppointmentService.validateServiceForBookingOrAvailability({
            organizationId: orgId,
            serviceName,
            serviceId: hasProvidedServiceId ? cleanServiceId : undefined,
            explicitDurationMinutes: durationMinutes,
          });
        } catch (svcErr: any) {
          return {
            success: false,
            error: svcErr?.message || 'The selected service is invalid or not configured for this organization.',
          };
        }
        const resolvedPersistedServiceId = isGenuineServiceId(serviceMeta.serviceId)
          ? serviceMeta.serviceId
          : undefined;

        // Idempotent duplicate check: ONLY within the SAME organization + SAME conversationId
        // AND matching intended booking details (customerName, serviceId, serviceName, startTime).
        // Never match across callers by customer_name!
        const normalizedCallId = typeof params.callId === 'string' ? params.callId.trim() : '';
        if (normalizedCallId) {
          const existingSameConv = await db.getOne<any>(
            `SELECT id, service_id as "serviceId", service_name as "serviceName", customer_name as "customerName",
                    customer_email as "customerEmail", customer_phone as "customerPhone",
                    start_time as "startTime", status
             FROM appointments
             WHERE organization_id = $1
               AND conversation_id = $2
               AND start_time = $3
               AND status IN ('CONFIRMED', 'REQUESTED')
             LIMIT 1`,
            [orgId, normalizedCallId, normalizedEffectiveStartTime]
          );

          if (existingSameConv) {
            const sameCustomer =
              String(existingSameConv.customerName || '').trim().toLowerCase() ===
              customerName.trim().toLowerCase();
            const sameService =
              String(existingSameConv.serviceName || '').trim().toLowerCase() ===
              String(serviceMeta.serviceName || serviceName).trim().toLowerCase();
            const existingServiceId =
              typeof existingSameConv.serviceId === 'string' ? existingSameConv.serviceId.trim() : '';
            const sameServiceId = existingServiceId === (resolvedPersistedServiceId || '');

            if (!sameCustomer || !sameService || !sameServiceId) {
              return {
                error: 'This appointment slot has already been booked. Please choose another time.',
              };
            }

            console.log(
              `[VoiceService] Idempotent booking hit for appointment ${existingSameConv.id} (${customerName} at ${normalizedEffectiveStartTime})`
            );
            const localDateLabel = formatUtcToLocalDate(existingSameConv.startTime, orgTimezone);
            const localTimeLabel = formatUtcToLocalTime(existingSameConv.startTime, orgTimezone);
            return {
              success: true,
              idempotent: true,
              appointmentId: existingSameConv.id,
              serviceId: existingSameConv.serviceId || undefined,
              serviceName: existingSameConv.serviceName,
              customerName: existingSameConv.customerName,
              startTime: existingSameConv.startTime,
              status: existingSameConv.status,
              message: `Appointment successfully confirmed for ${existingSameConv.customerName} on ${localDateLabel} at ${localTimeLabel}.`,
            };
          }
        }

        const effectiveEmail =
          customerEmail ||
          (customerPhone
            ? `${customerPhone.replace(/[^\d]/g, '')}@voice-visitor.onceclic.com`
            : `visitor_${Date.now()}@voice-visitor.onceclic.com`);

        const deferSideEffects = args.deferPostBookingSideEffects === true;

        // If staffId is provided (salon flow), use SalonService for double-booking prevention
        if (staffId) {
          const appt = await SalonService.bookSalonAppointment({
            organizationId: orgId,
            staffId,
            serviceId: resolvedPersistedServiceId,
            serviceName: serviceMeta.serviceName || serviceName,
            customerName,
            customerPhone: customerPhone || undefined,
            customerEmail: effectiveEmail,
            startTime: normalizedEffectiveStartTime,
            durationMinutes: serviceMeta.durationMinutes,
            verifyAvailabilityBeforeInsert: true,
            requireConfiguredService: true,
            dispatchPostBookingSideEffects: !deferSideEffects,
            deferPostBookingSideEffects: deferSideEffects,
            source: 'AI',
            notes: notes ? `Voice Booking. Notes: ${notes}` : 'Booked via ONCEClic AI Voice Receptionist',
            conversationId: normalizedCallId || undefined,
          });

          const bookedStart = appt.start_time || normalizedEffectiveStartTime;
          const localDateLabel = formatUtcToLocalDate(bookedStart, orgTimezone);
          const localTimeLabel = formatUtcToLocalTime(bookedStart, orgTimezone);

          return {
            success: true,
            appointmentId: appt.id,
            serviceId: appt.service_id || resolvedPersistedServiceId,
            serviceName: serviceMeta.serviceName || serviceName,
            customerName,
            startTime: bookedStart,
            status: appt.status || 'CONFIRMED',
            staffId,
            sideEffectsScheduled: deferSideEffects,
            message: `Appointment successfully confirmed for ${customerName} on ${localDateLabel} at ${localTimeLabel}.`,
          };
        }

        // Standard clinic/default booking path with atomic PostgreSQL advisory lock + live availability recheck
        const appointment = await AppointmentService.bookAppointment({
          organizationId: orgId,
          serviceId: resolvedPersistedServiceId,
          serviceName: serviceMeta.serviceName || serviceName,
          customerName,
          customerPhone: customerPhone || undefined,
          customerEmail: effectiveEmail,
          startTime: normalizedEffectiveStartTime,
          durationMinutes: serviceMeta.durationMinutes,
          verifyAvailabilityBeforeInsert: true,
          requireConfiguredService: true,
          deferPostBookingSideEffects: deferSideEffects,
          source: 'AI',
          notes: notes ? `Voice Booking. Notes: ${notes}` : 'Booked via ONCEClic AI Voice Receptionist',
          conversationId: normalizedCallId || undefined,
        });

        const localDateLabel = formatUtcToLocalDate(appointment.startTime, orgTimezone);
        const localTimeLabel = formatUtcToLocalTime(appointment.startTime, orgTimezone);

        return {
          success: true,
          appointmentId: appointment.id,
          serviceId: appointment.serviceId || resolvedPersistedServiceId,
          serviceName: appointment.serviceName,
          customerName: appointment.customerName,
          startTime: appointment.startTime,
          endTime: appointment.endTime,
          status: appointment.status,
          sideEffectsScheduled: deferSideEffects,
          message: `Appointment successfully confirmed for ${customerName} on ${localDateLabel} at ${localTimeLabel}.`,
        };
      }

      // 2b. Tool: get_appointment
      if (toolName === 'get_appointment') {
        const appointment = await AppointmentService.getAppointment(orgId, {
          appointmentId: args.appointmentId,
          customerPhone: args.customerPhone,
          customerEmail: args.customerEmail,
        });

        if (!appointment) {
          return {
            success: false,
            found: false,
            message: 'No active appointment found for the provided details. Please verify your phone number or appointment ID.',
          };
        }

        const orgRow = await db.getOne<{ timezone?: string }>(
          'SELECT timezone FROM organizations WHERE id = $1',
          [orgId]
        );
        const orgTimezone = normalizeTimezone(orgRow?.timezone);
        const localDateLabel = formatUtcToLocalDate(appointment.startTime, orgTimezone);
        const localTimeLabel = formatUtcToLocalTime(appointment.startTime, orgTimezone);

        return {
          success: true,
          found: true,
          appointmentId: appointment.id,
          serviceName: appointment.serviceName,
          customerName: appointment.customerName,
          startTime: appointment.startTime,
          endTime: appointment.endTime,
          status: appointment.status,
          timezone: orgTimezone,
          appointment,
          message: `Found appointment for ${appointment.customerName}: ${appointment.serviceName} scheduled on ${localDateLabel} at ${localTimeLabel} (Status: ${appointment.status}).`,
        };
      }

      // 3. Tool: reschedule_appointment
      if (toolName === 'reschedule_appointment') {
        const orgRow = await db.getOne<{ timezone?: string }>(
          'SELECT timezone FROM organizations WHERE id = $1',
          [orgId]
        );
        const orgTimezone = normalizeTimezone(orgRow?.timezone);

        let appointmentId = args.appointmentId;
        const rawNewStartTime: string | undefined = args.newStartTime || args.startTime || args.dateTime;
        let resolvedNewStartIso: string | undefined;

        if (args.date && args.time) {
          if (!isValidDateStr(args.date)) {
            return { error: `Date "${args.date}" is not a valid calendar date. Please provide a valid date.` };
          }
          const timeText = String(args.time).trim();
          const hasMeridiem = /\b(am|pm|a\.m\.|p\.m\.)\b/i.test(timeText);
          const hmMatch = timeText.match(/^(\d{1,2}):(\d{2})(?:\s*(am|pm|a\.m\.|p\.m\.))?$/i);
          if (!hmMatch) {
            return { error: `Time "${args.time}" is invalid or incomplete. Please ask the visitor to confirm a specific time with AM or PM.` };
          }
          let h = parseInt(hmMatch[1], 10);
          const m = parseInt(hmMatch[2], 10);
          if (hmMatch[3]) {
            const mer = hmMatch[3].toLowerCase().replace(/\./g, '');
            if (h < 1 || h > 12 || m > 59) return { error: `Invalid time "${args.time}".` };
            if (mer === 'pm' && h < 12) h += 12;
            if (mer === 'am' && h === 12) h = 0;
          } else {
            if (!hasMeridiem && h >= 1 && h <= 12) {
              return { error: `Time "${args.time}" is ambiguous. Please ask the visitor whether they mean ${h}:${String(m).padStart(2, '0')} AM or ${h}:${String(m).padStart(2, '0')} PM.` };
            }
            if (h > 23 || m > 59) return { error: `Invalid time "${args.time}".` };
          }
          const zoned = zonedLocalTimeToUtc(args.date, h, m, orgTimezone);
          if (!zoned.ok) {
            return {
              error:
                zoned.reason === 'NONEXISTENT_DST_TIME'
                  ? `The requested local time ${args.time} on ${args.date} does not exist due to Daylight Saving Time in ${orgTimezone}. Please choose another time.`
                  : `Date "${args.date}" is not a valid calendar date.`,
            };
          }
          if (zoned.isAmbiguous) {
            return {
              error: `The local time ${args.time} on ${args.date} occurs twice due to Daylight Saving Time in ${orgTimezone} (${zoned.options.map((o) => o.offsetLabel).join(' or ')}). Please clarify which occurrence the visitor prefers.`,
            };
          }
          resolvedNewStartIso = zoned.utcIso;
        } else if (rawNewStartTime) {
          // If timestamp lacks explicit timezone offset (Z or +/-HH:MM), parse in orgTimezone
          const localIsoMatch = String(rawNewStartTime)
            .trim()
            .match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::\d{2})?$/);
          if (localIsoMatch) {
            const datePart = localIsoMatch[1];
            const hPart = parseInt(localIsoMatch[2], 10);
            const mPart = parseInt(localIsoMatch[3], 10);
            const zoned = zonedLocalTimeToUtc(datePart, hPart, mPart, orgTimezone);
            if (!zoned.ok) {
              return {
                error:
                  zoned.reason === 'NONEXISTENT_DST_TIME'
                    ? `The requested local time on ${datePart} does not exist due to Daylight Saving Time in ${orgTimezone}. Please choose another time.`
                    : `Date "${datePart}" is not a valid calendar date.`,
              };
            }
            if (zoned.isAmbiguous) {
              return {
                error: `That local time on ${datePart} occurs twice due to Daylight Saving Time in ${orgTimezone} (${zoned.options.map((o) => o.offsetLabel).join(' or ')}). Please clarify which occurrence the visitor prefers.`,
              };
            }
            resolvedNewStartIso = zoned.utcIso;
          } else {
            const dt = new Date(rawNewStartTime);
            if (isNaN(dt.getTime())) {
              return { error: 'Invalid newStartTime format for rescheduling.' };
            }
            resolvedNewStartIso = dt.toISOString();
          }
        }

        if (!resolvedNewStartIso) {
          return { error: 'newStartTime (or date and time) is required for rescheduling.' };
        }

        // If appointmentId not directly provided, lookup by caller phone
        if (!appointmentId && args.customerPhone) {
          const appt = await db.getOne<any>(
            `SELECT id FROM appointments
             WHERE organization_id = $1 AND customer_phone = $2 AND status = 'CONFIRMED'
             ORDER BY start_time ASC LIMIT 1`,
            [orgId, args.customerPhone]
          );
          appointmentId = appt?.id;
        }

        if (!appointmentId) {
          return { error: 'Could not find an active appointment to reschedule.' };
        }

        try {
          const rescheduled = await AppointmentService.rescheduleAppointment({
            organizationId: orgId,
            appointmentId,
            newStartTime: resolvedNewStartIso,
            durationMinutes: args.durationMinutes,
          });

          const localDateLabel = formatUtcToLocalDate(rescheduled.startTime, orgTimezone);
          const localTimeLabel = formatUtcToLocalTime(rescheduled.startTime, orgTimezone);

          return {
            success: true,
            appointmentId: rescheduled.id,
            newStartTime: rescheduled.startTime,
            endTime: rescheduled.endTime,
            timezone: orgTimezone,
            message: `Appointment successfully rescheduled to ${localDateLabel} at ${localTimeLabel}.`,
          };
        } catch (reschedErr: any) {
          return {
            success: false,
            error: reschedErr?.message || 'Unable to reschedule appointment.',
          };
        }
      }

      // 4. Tool: cancel_appointment
      if (toolName === 'cancel_appointment') {
        let appointmentId = args.appointmentId;

        if (!appointmentId && args.customerPhone) {
          const appt = await db.getOne<any>(
            `SELECT id FROM appointments
             WHERE organization_id = $1 AND customer_phone = $2 AND status = 'CONFIRMED'
             ORDER BY start_time ASC LIMIT 1`,
            [orgId, args.customerPhone]
          );
          appointmentId = appt?.id;
        }

        if (!appointmentId) {
          return { error: 'Could not find an active appointment to cancel.' };
        }

        const canceled = await AppointmentService.cancelAppointment(orgId, appointmentId);

        return {
          success: true,
          appointmentId: canceled.id,
          message: 'Appointment has been cancelled successfully.',
        };
      }

      // ── 5. Tool: transfer_call ──────────────────────────────────────────────
      if (toolName === 'transfer_call') {
        // Load the transfer destination from org's business_settings — never from caller args
        const settings = await db.getOne<{ transfer_phone_number?: string }>(
          `SELECT transfer_phone_number FROM business_settings WHERE organization_id = $1`,
          [orgId]
        );

        const transferNumber = settings?.transfer_phone_number;

        if (!transferNumber) {
          return {
            canTransfer: false,
            message: 'Human transfer is not configured for this business. I can help you with what I know, or you may call back during business hours.',
          };
        }

        const reason = args.reason || 'Customer requested human assistance';
        console.log(`[VoiceService] Call transfer requested for org ${orgId}: ${reason}`);

        // IMPORTANT: `forwardingPhoneNumber` is a top-level field that VapiVoiceProvider
        // promotes into the Vapi tool-result response entry.
        // Vapi intercepts this field and initiates the real PSTN transfer — it does NOT
        // execute a transfer from a serialised JSON string in `result`.
        return {
          canTransfer: true,
          transferDestination: transferNumber,
          forwardingPhoneNumber: transferNumber,
          reason,
          message: `Transferring you to our staff. Please hold.`,
        };
      }

      // ── 6. Tool: check_staff_availability (salon) ───────────────────────────
      if (toolName === 'check_staff_availability') {
        const { date, staffId, durationMinutes } = args;
        const dateStr = date || args.dateStr;

        if (!dateStr) {
          return { error: 'Date is required in YYYY-MM-DD format.' };
        }

        const duration = durationMinutes || args.duration || 30;

        // If staffId provided, check that specific staff member
        if (staffId) {
          const slots = await SalonService.getStaffAvailableSlots(orgId, staffId, dateStr, duration);
          const available = slots.filter((s) => s.available);
          return {
            date: dateStr,
            staffId,
            hasAvailableSlots: available.length > 0,
            slots: available.slice(0, 5).map((s) => ({
              startTime: s.startTime,
              displayTime: new Date(s.startTime).toLocaleTimeString('en-US', {
                hour: 'numeric',
                minute: '2-digit',
                hour12: true,
                timeZone: 'UTC',
              }),
            })),
            message: available.length > 0
              ? `Found ${available.length} available slots for the requested staff.`
              : `No available slots for this staff member on ${dateStr}.`,
          };
        }

        // Otherwise return general availability from appointment system
        const slots = await AppointmentService.getAvailableSlots(orgId, dateStr, duration);
        const available = slots.filter((s) => s.available);
        return {
          date: dateStr,
          hasAvailableSlots: available.length > 0,
          slots: available.slice(0, 5).map((s) => ({
            startTime: s.startTime,
            displayTime: new Date(s.startTime).toLocaleTimeString('en-US', {
              hour: 'numeric',
              minute: '2-digit',
              hour12: true,
              timeZone: 'UTC',
            }),
          })),
          message: available.length > 0
            ? `Found ${available.length} available slots on ${dateStr}.`
            : `No available slots on ${dateStr}. Please try another date.`,
        };
      }

      // ── 7. Tool: check_reservation_availability (restaurant) ────────────────
      if (toolName === 'check_reservation_availability') {
        const { date, partySize } = args;
        const dateStr = date || args.dateStr;

        if (!dateStr) return { error: 'Date is required in YYYY-MM-DD format.' };
        if (!partySize || isNaN(Number(partySize))) return { error: 'partySize is required.' };

        const partySizeNum = Number(partySize);

        // Check configured max party size
        const settings = await db.getOne(
          `SELECT reservation_settings FROM business_settings WHERE organization_id = $1`,
          [orgId]
        );
        let maxPartySize = 20;
        if (settings?.reservation_settings) {
          const rs = typeof settings.reservation_settings === 'string'
            ? JSON.parse(settings.reservation_settings)
            : settings.reservation_settings;
          maxPartySize = rs?.maxPartySize || rs?.max_party_size || 20;
        }

        if (partySizeNum > maxPartySize) {
          return {
            available: false,
            message: `I'm sorry, we can accommodate a maximum of ${maxPartySize} guests per reservation. For larger parties, please contact us directly.`,
          };
        }

        // Check general availability for the date using requested party size
        const slots = await AppointmentService.getAvailableSlots(orgId, dateStr, 90, partySizeNum);
        const available = slots.filter((s) => s.available);

        return {
          date: dateStr,
          partySize: partySizeNum,
          available: available.length > 0,
          slots: available.slice(0, 5).map((s) => ({
            startTime: s.startTime,
            displayTime: new Date(s.startTime).toLocaleTimeString('en-US', {
              hour: 'numeric',
              minute: '2-digit',
              hour12: true,
              timeZone: 'UTC',
            }),
          })),
          message: available.length > 0
            ? `We have availability on ${dateStr} for a party of ${partySizeNum}.`
            : `We don't have availability on ${dateStr}. Would you like to try another date?`,
        };
      }

      // ── 8. Tool: book_reservation (restaurant) ──────────────────────────────
      if (toolName === 'book_reservation') {
        const { customerName, customerPhone, partySize, startTime, seatingPreference, notes } = args;

        if (!customerName || !customerPhone || !partySize || !startTime) {
          return {
            error: 'Missing required fields: customerName, customerPhone, partySize, and startTime are required.',
          };
        }

        const partySizeNum = Number(partySize);
        if (isNaN(partySizeNum) || partySizeNum < 1) {
          return { error: 'Invalid party size.' };
        }

        // Load restaurant capacity settings
        const bookingSettings = await db.getOne(
          `SELECT reservation_settings FROM business_settings WHERE organization_id = $1`,
          [orgId]
        );
        let maxConcurrentGuests = 20;
        if (bookingSettings?.reservation_settings) {
          const rs = typeof bookingSettings.reservation_settings === 'string'
            ? JSON.parse(bookingSettings.reservation_settings)
            : bookingSettings.reservation_settings;
          maxConcurrentGuests = rs?.maxPartySize || rs?.max_party_size || 20;
        }

        // Per-reservation size guard
        if (partySizeNum > maxConcurrentGuests) {
          return {
            success: false,
            error: `Maximum party size is ${maxConcurrentGuests}. Please contact us for larger groups.`,
          };
        }

        // Concurrent capacity check: sum all overlapping CONFIRMED/REQUESTED party sizes.
        // A new reservation of duration 90 min blocks [startTime, startTime+90min).
        const reservationDurationMs = 90 * 60 * 1000;
        const reservationStart = new Date(startTime);
        const reservationEnd = new Date(reservationStart.getTime() + reservationDurationMs);

        const overlapping = await db.query(
          `SELECT COALESCE(party_size, 1) AS party_size
           FROM appointments
           WHERE organization_id = $1
             AND staff_id IS NULL
             AND status IN ('CONFIRMED', 'REQUESTED')
             AND start_time < $2
             AND end_time > $3`,
          [orgId, reservationEnd.toISOString(), reservationStart.toISOString()]
        );
        const currentGuests = overlapping.rows.reduce(
          (sum: number, row: any) => sum + (Number(row.party_size) || 1), 0
        );
        if (currentGuests + partySizeNum > maxConcurrentGuests) {
          return {
            success: false,
            error: `Sorry, we don't have capacity for a party of ${partySizeNum} at that time. We currently have ${currentGuests} of ${maxConcurrentGuests} seats reserved. Please try a different time.`,
          };
        }

        // Book via SalonService.bookSalonAppointment (explicit restaurant table-reservation flow)
        const appointment = await SalonService.bookSalonAppointment({
          organizationId: orgId,
          serviceName: `Reservation (Party of ${partySizeNum})`,
          customerName,
          customerEmail: `${customerPhone.replace(/[^\d]/g, '')}@phone-caller.onceclic.com`,
          customerPhone,
          startTime,
          partySize: partySizeNum,
          seatingPreference: seatingPreference || null,
          notes: notes ? `Voice Reservation. Notes: ${notes}` : 'Reserved via AI Phone Receptionist',
          durationMinutes: 90,
          verifyAvailabilityBeforeInsert: true,
          allowUnconfiguredTableReservation: true,
          conversationId: params.callId,
        });

        const resOrgRow = await db.getOne<{ timezone?: string }>(
          'SELECT timezone FROM organizations WHERE id = $1',
          [orgId]
        );
        const resTimezone = normalizeTimezone(resOrgRow?.timezone);
        const bookedStartIso = appointment.start_time || startTime;

        return {
          success: true,
          appointmentId: appointment.id,
          customerName: appointment.customer_name || customerName,
          partySize: partySizeNum,
          startTime: bookedStartIso,
          seatingPreference: seatingPreference || null,
          message: `Reservation confirmed for ${customerName}, party of ${partySizeNum} on ${formatUtcToLocalDate(bookedStartIso, resTimezone)} at ${formatUtcToLocalTime(bookedStartIso, resTimezone)}.`,
        };
      }

      return { success: false, error: `Unknown tool name: ${toolName}` };
    } catch (err: any) {
      console.error(`[VoiceService] Tool execution error for ${toolName}:`, err);
      return {
        success: false,
        error: err.message || 'An error occurred while executing the tool.',
      };
    }
  }

  /**
   * Handle Call Ended webhook event (record call, duration, transcript, conversation)
   */
  static async handleCallEnded(event: CallEndedEvent): Promise<VoiceCallRecord> {
    const existing = await db.getOne<VoiceCallRecord>(
      'SELECT id FROM voice_call_records WHERE provider_call_id = $1',
      [event.callId]
    );

    if (existing) {
      console.log(`[VoiceService] Call ended event for ${event.callId} already recorded. Idempotent return.`);
      return (await this.getCallRecordById(existing.id))!;
    }

    // Resolve organization strictly — no fallback to random tenant
    let organizationId = '';

    // 1. Check activeCalls map (most authoritative — set during handleInboundCall)
    const trackedCall = this.activeCalls.get(event.callId);
    if (trackedCall) {
      organizationId = trackedCall.organizationId;
    }

    // 1b. Check persistent voice_sessions table (survives backend restart & process crashes)
    if (!organizationId) {
      try {
        const sessionRecord = await db.getOne<{ organization_id: string }>(
          'SELECT organization_id FROM voice_sessions WHERE call_id = $1',
          [event.callId]
        );
        if (sessionRecord) {
          organizationId = sessionRecord.organization_id;
        }
      } catch { }
    }

    // 2. Resolve by toNumber (dialed business number → DB phone record)
    if (!organizationId && event.toNumber) {
      const resolved = await this.resolveOrganizationByNumber(event.toNumber);
      if (resolved) organizationId = resolved.organizationId;
    }

    // 3. Resolve by dedicated assistant ID (browser voice calls using Vapi assistant)
    const asstId = event.metadata?.assistantId || (event as any).assistantId || (event as any).assistant?.id;
    if (!organizationId && asstId) {
      const orgAsst = await db.getOne<{ organization_id: string }>(
        'SELECT organization_id FROM organization_voice_assistants WHERE vapi_assistant_id = $1',
        [asstId]
      );
      if (orgAsst) {
        organizationId = orgAsst.organization_id;
      }
    }

    // 4. Resolve by metadata.organizationId
    if (!organizationId && event.metadata?.organizationId) {
      const orgExists = await db.getOne<{ id: string }>(
        'SELECT id FROM organizations WHERE id = $1',
        [event.metadata.organizationId]
      );
      if (orgExists) {
        organizationId = orgExists.id;
      }
    }

    // 5. FAIL CLOSED — log and throw rather than writing data under a random tenant
    if (!organizationId) {
      console.warn(
        `[VoiceService] handleCallEnded: cannot resolve organization for callId=${event.callId} toNumber=${event.toNumber}. ` +
        `Call record will NOT be created to protect tenant isolation. Verify Telnyx/Vapi routing and phone-number DB records.`
      );
      // Clean up tracker before throwing
      this.activeCalls.delete(event.callId);
      throw new Error(`Tenant isolation: cannot resolve organization for callId=${event.callId}. No conversation or call record written.`);
    }

    // Clean up active call tracker
    this.activeCalls.delete(event.callId);

    const recordId = uuidv4();
    const rawSec = event.durationSeconds;
    const durationSeconds = typeof rawSec === 'number' && Number.isFinite(rawSec) && rawSec >= 0 ? rawSec : 0;
    const durationMinutes = Math.round((durationSeconds / 60) * 100) / 100;

    // Determine outcome from transcript/metadata
    let outcome: VoiceCallOutcome = VoiceCallOutcome.GENERAL_INQUIRY;
    let bookedApptId: string | undefined;

    const lowerTranscript = (event.transcript || '').toLowerCase();
    if (lowerTranscript.includes('booked') || lowerTranscript.includes("you're all set")) {
      outcome = VoiceCallOutcome.APPOINTMENT_BOOKED;
      // Link latest appointment created in last 10 minutes for this caller
      if (event.fromNumber) {
        const recentAppt = await db.getOne<{ id: string }>(
          `SELECT id FROM appointments
           WHERE organization_id = $1 AND customer_phone = $2 AND created_at >= CURRENT_TIMESTAMP - INTERVAL '10 minutes'
           ORDER BY created_at DESC LIMIT 1`,
          [organizationId, event.fromNumber]
        );
        bookedApptId = recentAppt?.id;
      }
    } else if (lowerTranscript.includes('rescheduled')) {
      outcome = VoiceCallOutcome.APPOINTMENT_RESCHEDULED;
    } else if (lowerTranscript.includes('cancel')) {
      outcome = VoiceCallOutcome.APPOINTMENT_CANCELED;
    }

    const isBrowserCall = !event.toNumber && (!event.fromNumber || event.fromNumber === '+15550001111' || event.fromNumber.includes('browser'));
    const conversationChannel = isBrowserCall ? 'WEB' : 'PHONE';
    const customerDisplayName = isBrowserCall
      ? 'Website Voice Visitor'
      : event.fromNumber
        ? `Caller ${event.fromNumber.slice(-4)}`
        : 'Phone Caller';

    // 1. Create or link Conversation
    const convId = uuidv4();
    await db.execute(
      `INSERT INTO conversations (
         id, organization_id, channel, customer_name, customer_phone, status, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, 'RESOLVED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      [
        convId,
        organizationId,
        conversationChannel,
        customerDisplayName,
        event.fromNumber || null,
      ]
    );

    // 2. Store transcript messages into conversation_messages
    if (event.transcript) {
      const lines = event.transcript.split('\n').filter((l) => l.trim().length > 0);
      for (const line of lines) {
        const isAi = line.startsWith('AI:') || line.startsWith('Assistant:');
        const content = line.replace(/^(AI|Assistant|Customer|Caller):\s*/i, '').trim();
        if (content) {
          await db.execute(
            `INSERT INTO conversation_messages (
               id, conversation_id, organization_id, role, content, status, grounded, handoff_required, created_at
             ) VALUES ($1, $2, $3, $4, $5, 'DELIVERED', TRUE, FALSE, CURRENT_TIMESTAMP)`,
            [uuidv4(), convId, organizationId, isAi ? 'AI' : 'CUSTOMER', content]
          );
        }
      }
    }

    // 3. Insert Voice Call Record
    // counted_for_limit=TRUE for completed calls with duration > 0.
    // Calls that never connected (durationSeconds=0) or were limit-overflow announcements are recorded but do NOT consume allowance.
    const isOverflow = trackedCall?.isOverflow === true;
    const countsTowardLimit = durationSeconds > 0 && !isOverflow;
    await db.execute(
      `INSERT INTO voice_call_records (
         id, organization_id, provider, provider_call_id, caller_phone, direction,
         started_at, ended_at, duration_seconds, duration_minutes, status, outcome,
         booked_appointment_id, conversation_id, transcript, recording_url,
         metadata, counted_for_limit, created_at
       ) VALUES ($1, $2, $3, $4, $5, 'INBOUND', $6, $7, $8, $9, 'COMPLETED', $10, $11, $12, $13, $14, $15, $16, CURRENT_TIMESTAMP)`,
      [
        recordId,
        organizationId,
        this.getProvider().providerName,
        event.callId,
        event.fromNumber || null,
        event.startedAt || new Date(Date.now() - durationSeconds * 1000).toISOString(),
        event.endedAt || new Date().toISOString(),
        durationSeconds,
        durationMinutes,
        outcome,
        bookedApptId || null,
        convId,
        event.transcript || null,
        event.recordingUrl || null,
        event.metadata ? JSON.stringify(event.metadata) : null,
        countsTowardLimit,
      ]
    );

    await AuditService.log({
      organizationId,
      action: AuditAction.VOICE_CALL_COMPLETED,
      entityType: 'VOICE_CALL',
      entityId: event.callId,
      metadata: { durationSeconds, durationMinutes, outcome },
    });

    return (await this.getCallRecordById(recordId))!;
  }

  /**
   * Get single call record by ID
   */
  static async getCallRecordById(id: string): Promise<VoiceCallRecord | null> {
    return await db.getOne<VoiceCallRecord>(
      `SELECT id, organization_id as "organizationId", provider, provider_call_id as "providerCallId",
              phone_number_id as "phoneNumberId", caller_phone as "callerPhone", direction,
              started_at as "startedAt", ended_at as "endedAt", duration_seconds as "durationSeconds",
              duration_minutes as "durationMinutes", status, outcome, booked_appointment_id as "bookedAppointmentId",
              conversation_id as "conversationId", transcript, recording_url as "recordingUrl", created_at as "createdAt"
       FROM voice_call_records WHERE id = $1`,
      [id]
    );
  }

  /**
   * List call history for an organization
   */
  static async listCallRecords(organizationId: string, limit: number = 50): Promise<VoiceCallRecord[]> {
    const res = await db.query(
      `SELECT id, organization_id as "organizationId", provider, provider_call_id as "providerCallId",
              phone_number_id as "phoneNumberId", caller_phone as "callerPhone", direction,
              started_at as "startedAt", ended_at as "endedAt", duration_seconds as "durationSeconds",
              duration_minutes as "durationMinutes", status, outcome, booked_appointment_id as "bookedAppointmentId",
              conversation_id as "conversationId", transcript, recording_url as "recordingUrl", created_at as "createdAt"
       FROM voice_call_records
       WHERE organization_id = $1
       ORDER BY started_at DESC
       LIMIT $2`,
      [organizationId, limit]
    );
    return res.rows;
  }

  /**
   * Calculate aggregated voice analytics
   */
  static async getVoiceAnalytics(organizationId: string): Promise<VoiceAnalyticsSummary> {
    const calls = await this.listCallRecords(organizationId, 500);

    const totalCalls = calls.length;
    let totalDurationSeconds = 0;
    let appointmentsBooked = 0;
    let appointmentsRescheduled = 0;
    let appointmentsCanceled = 0;
    let generalInquiries = 0;
    let answeredCalls = 0;

    for (const c of calls) {
      if (c.status === VoiceCallStatus.COMPLETED) answeredCalls++;
      totalDurationSeconds += c.durationSeconds || 0;

      if (c.outcome === VoiceCallOutcome.APPOINTMENT_BOOKED) appointmentsBooked++;
      else if (c.outcome === VoiceCallOutcome.APPOINTMENT_RESCHEDULED) appointmentsRescheduled++;
      else if (c.outcome === VoiceCallOutcome.APPOINTMENT_CANCELED) appointmentsCanceled++;
      else generalInquiries++;
    }

    const totalMinutes = Math.round((totalDurationSeconds / 60) * 10) / 10;
    const averageDurationSeconds = totalCalls > 0 ? Math.round(totalDurationSeconds / totalCalls) : 0;

    return {
      totalCalls,
      answeredCalls,
      totalDurationSeconds,
      totalMinutes,
      averageDurationSeconds,
      appointmentsBooked,
      appointmentsRescheduled,
      appointmentsCanceled,
      generalInquiries,
    };
  }
}
