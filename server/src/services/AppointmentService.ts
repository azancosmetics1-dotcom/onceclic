import { db } from '../db';
import {
  Appointment,
  AppointmentSource,
  AppointmentStatus,
  AvailableSlot,
  AuditAction,
  AvailabilityRule,
  CalendarBlock,
  CalendarBlockType,
  DayBusinessHours,
  PreCallIntakeInput,
  ValidatedPreCallIntake,
  normalizePreferredTimeInput,
  validateAndNormalizeCustomerName,
  validateAndNormalizeEmailAddress,
  validateAndNormalizePhoneNumber,
  isValidIntakeCalendarDateStr,
} from '@onceclic/shared';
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
  isActive?: boolean;
  serviceIdMismatch?: boolean;
  syntheticServiceId?: boolean;
  ambiguousServiceMatch?: boolean;
  catalogError?: string;
}

export function isGenuineServiceId(id: unknown): id is string {
  if (typeof id !== 'string') return false;
  const trimmed = id.trim();
  if (!trimmed) return false;
  if (/^cfg_/i.test(trimmed)) return false;
  return true;
}

export class AppointmentService {
  /**
   * Return active, bookable services configured for this organization (merged from business_settings.services
   * and salon_services, excluding deactivated entries). Only services with genuine IDs are selectable.
   */
  static async listTenantActiveServices(organizationId: string): Promise<Array<{
    id: string;
    name: string;
    durationMinutes: number;
    price: number;
    description?: string;
    isActive: boolean;
    pricingType?: string;
    depositAmount?: number;
  }>> {
    const settings = await db.getOne<{ services: any }>(
      'SELECT services FROM business_settings WHERE organization_id = $1',
      [organizationId]
    );

    let settingsServices: any[] = [];
    if (settings?.services) {
      try {
        const parsed = typeof settings.services === 'string' ? JSON.parse(settings.services) : settings.services;
        if (Array.isArray(parsed)) {
          settingsServices = parsed;
        }
      } catch {
        settingsServices = [];
      }
    }

    let salonRows: Array<{
      id: string;
      name: string;
      description?: string;
      price?: any;
      duration_minutes?: number;
      is_active?: boolean;
    }> = [];
    try {
      const res = await db.query<any>(
        'SELECT id, name, description, price, duration_minutes, is_active FROM salon_services WHERE organization_id = $1 ORDER BY created_at ASC',
        [organizationId]
      );
      salonRows = res.rows || [];
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (!(err?.code === '42P01' || /relation\s+.*salon_services.*\s+does not exist|no such table/i.test(msg))) {
        throw err;
      }
    }

    const inactiveSalonIds = new Set<string>();
    const activeSalonByName = new Map<string, any[]>();
    for (const sr of salonRows) {
      const id = typeof sr.id === 'string' ? sr.id.trim() : '';
      const name = String(sr.name || '').trim();
      if (sr.is_active === false) {
        if (id) inactiveSalonIds.add(id);
        continue;
      }
      if (!name || !isGenuineServiceId(id)) continue;
      const key = name.toLowerCase();
      const arr = activeSalonByName.get(key) || [];
      arr.push(sr);
      activeSalonByName.set(key, arr);
    }

    const result: Array<{
      id: string;
      name: string;
      durationMinutes: number;
      price: number;
      description?: string;
      isActive: boolean;
      pricingType?: string;
      depositAmount?: number;
    }> = [];
    const seenIds = new Set<string>();
    const seenNames = new Set<string>();

    for (const srv of settingsServices) {
      if (!srv || srv.isActive === false) continue;
      const name = String(srv.name || srv.title || '').trim();
      if (!name) continue;
      const rawId = typeof srv.id === 'string' ? srv.id.trim() : '';
      if (rawId && inactiveSalonIds.has(rawId)) continue;

      let resolvedId = isGenuineServiceId(rawId) ? rawId : '';
      let matchedSalon: any = null;
      if (!resolvedId) {
        const matches = activeSalonByName.get(name.toLowerCase()) || [];
        if (matches.length === 1) {
          matchedSalon = matches[0];
          resolvedId = String(matchedSalon.id).trim();
        }
      }

      if (!resolvedId || !isGenuineServiceId(resolvedId) || seenIds.has(resolvedId)) continue;
      seenIds.add(resolvedId);
      seenNames.add(name.toLowerCase());

      const durRaw = Number(srv.durationMinutes ?? matchedSalon?.duration_minutes);
      const priceRaw = srv.price !== undefined && srv.price !== null && srv.price !== ''
        ? Number(srv.price)
        : matchedSalon?.price !== undefined && matchedSalon?.price !== null
        ? Number(matchedSalon.price)
        : 0;

      result.push({
        id: resolvedId,
        name,
        durationMinutes: Number.isFinite(durRaw) && durRaw > 0 ? Math.round(durRaw) : 30,
        price: Number.isFinite(priceRaw) && priceRaw >= 0 ? priceRaw : 0,
        description: srv.description || matchedSalon?.description || undefined,
        isActive: true,
        pricingType: srv.pricingType,
        depositAmount: srv.depositAmount !== undefined ? Number(srv.depositAmount) : undefined,
      });
    }

    for (const sr of salonRows) {
      if (sr.is_active === false) continue;
      const id = typeof sr.id === 'string' ? sr.id.trim() : '';
      const name = String(sr.name || '').trim();
      if (!name || !isGenuineServiceId(id) || seenIds.has(id) || seenNames.has(name.toLowerCase())) continue;
      seenIds.add(id);
      seenNames.add(name.toLowerCase());
      const dur = Number(sr.duration_minutes);
      const priceNum = Number(sr.price);
      result.push({
        id,
        name,
        durationMinutes: Number.isFinite(dur) && dur > 0 ? Math.round(dur) : 30,
        price: Number.isFinite(priceNum) && priceNum >= 0 ? priceNum : 0,
        description: sr.description || undefined,
        isActive: true,
      });
    }

    return result;
  }

  /**
   * Authoritatively validate and normalize pre-call customer intake against tenant database records.
   * Rejects missing/invalid contact info, missing consent, or missing/inactive/foreign service IDs.
   */
  static async validatePreCallIntake(
    organizationId: string,
    rawInput: Partial<PreCallIntakeInput> | null | undefined
  ): Promise<
    | { ok: true; intake: ValidatedPreCallIntake; organizationTimezone: string }
    | { ok: false; error: string; fieldErrors: Record<string, string> }
  > {
    const fieldErrors: Record<string, string> = {};
    if (!rawInput || typeof rawInput !== 'object') {
      return {
        ok: false,
        error: 'Customer intake form details are required before starting a voice session.',
        fieldErrors: { form: 'Customer intake details are required.' },
      };
    }

    const nameRes = validateAndNormalizeCustomerName(rawInput.customerName);
    if (!nameRes.valid || !nameRes.value) {
      fieldErrors.customerName = nameRes.error || 'Valid full name is required.';
    }

    const phoneRes = validateAndNormalizePhoneNumber(rawInput.customerPhone);
    if (!phoneRes.valid) {
      fieldErrors.customerPhone = phoneRes.error || 'Please provide a valid phone number.';
    }

    const emailRes = validateAndNormalizeEmailAddress(rawInput.customerEmail);
    if (!emailRes.valid) {
      fieldErrors.customerEmail = emailRes.error || 'Please provide a valid email address.';
    }

    if (phoneRes.valid && emailRes.valid && !phoneRes.value && !emailRes.value) {
      fieldErrors.contact = 'Please provide at least a valid phone number or email address.';
    }

    if (rawInput.consentAccepted !== true) {
      fieldErrors.consentAccepted =
        'Affirmative consent is required before sharing your details or starting the voice session.';
    }

    const org = await db.getOne<{ timezone?: string }>(
      'SELECT timezone FROM organizations WHERE id = $1',
      [organizationId]
    );
    const organizationTimezone = normalizeTimezone(org?.timezone);
    const todayIso = getLocalDateString(new Date(), organizationTimezone);

    const rawPreferredDate = typeof rawInput.preferredDate === 'string' ? rawInput.preferredDate.trim() : '';
    let preferredDate: string | undefined;
    if (rawPreferredDate) {
      if (!isValidIntakeCalendarDateStr(rawPreferredDate) || !isValidDateStr(rawPreferredDate)) {
        fieldErrors.preferredDate = 'Preferred date must be a valid calendar date (YYYY-MM-DD).';
      } else if (rawPreferredDate < todayIso) {
        fieldErrors.preferredDate = `Preferred date ${rawPreferredDate} cannot be in the past (${todayIso} in ${organizationTimezone}).`;
      } else {
        preferredDate = rawPreferredDate;
      }
    }

    const timeRes = normalizePreferredTimeInput(rawInput.preferredTime);
    if (!timeRes.valid) {
      fieldErrors.preferredTime = timeRes.error || 'Invalid preferred appointment time.';
    }

    // Strict mandatory tenant-scoped service validation (never trusts client price/duration)
    const rawServiceId = typeof rawInput.serviceId === 'string' ? rawInput.serviceId.trim() : '';
    const rawServiceName = typeof rawInput.serviceName === 'string' ? rawInput.serviceName.trim() : undefined;
    let validatedServiceMeta: ResolvedServiceMetadata | null = null;

    if (!rawServiceId || !isGenuineServiceId(rawServiceId)) {
      fieldErrors.serviceId = 'Please select a valid active service for this business.';
    } else {
      try {
        validatedServiceMeta = await this.validateServiceForBookingOrAvailability({
          organizationId,
          serviceId: rawServiceId,
          serviceName: rawServiceName,
        });
        if (!validatedServiceMeta.matchedConfigured || !validatedServiceMeta.serviceId) {
          fieldErrors.serviceId = 'The selected service is inactive or does not belong to this business.';
        }
      } catch (svcErr: any) {
        fieldErrors.serviceId =
          svcErr?.message || 'The selected service is invalid, inactive, or does not belong to this business.';
      }
    }

    if (Object.keys(fieldErrors).length > 0 || !validatedServiceMeta?.serviceId) {
      const firstError = Object.values(fieldErrors)[0] || 'Invalid intake form submission.';
      return { ok: false, error: firstError, fieldErrors };
    }

    return {
      ok: true,
      organizationTimezone,
      intake: {
        customerName: nameRes.value!,
        customerPhone: phoneRes.value,
        customerEmail: emailRes.value,
        serviceId: validatedServiceMeta.serviceId,
        serviceName: validatedServiceMeta.serviceName || rawServiceName || 'Service',
        servicePrice: validatedServiceMeta.price,
        durationMinutes: validatedServiceMeta.durationMinutes,
        preferredDate,
        preferredTimeHhmm: timeRes.value?.hhmm,
        preferredTimeDisplay: timeRes.value?.displayTime,
        consentAccepted: true,
        consentAcceptedAt: new Date().toISOString(),
      },
    };
  }

  /**
   * Resolve configured service metadata (duration, price, deposit) from `business_settings`
   * and `salon_services`. Strictly scoped to `organizationId` and active services.
   * When an explicit `serviceId` is supplied, validates that the ID belongs to an active
   * service in `organizationId`, is not synthetic (`cfg_*`), and matches any supplied `serviceName`.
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
    const cleanExplicitServiceId = typeof serviceId === 'string' ? serviceId.trim() : '';
    const hasExplicitServiceId = cleanExplicitServiceId.length > 0;
    let resolvedId: string | undefined;
    let resolvedName = serviceName;
    let matchedConfigured = false;
    let hasConfiguredServices = false;
    let serviceIdMismatch = false;
    let syntheticServiceId = false;
    let ambiguousServiceMatch = false;
    let isActive: boolean | undefined;

    const normalizedTarget = (serviceName || '').trim().toLowerCase();

    let activeSettingsServices: any[] = [];
    if (settings?.services) {
      let rawList: any;
      if (typeof settings.services === 'string') {
        try {
          rawList = JSON.parse(settings.services);
        } catch {
          return {
            serviceId: undefined,
            serviceName: undefined,
            durationMinutes: durationMinutes ?? 30,
            price,
            depositAmount,
            matchedConfigured: false,
            hasConfiguredServices: true,
            isActive: false,
            serviceIdMismatch: false,
            syntheticServiceId: false,
            ambiguousServiceMatch: false,
            catalogError: 'Service catalog configuration is invalid.',
          };
        }
      } else {
        rawList = settings.services;
      }
      activeSettingsServices = Array.isArray(rawList)
        ? rawList.filter((s: any) => s && s.isActive !== false)
        : [];
      if (activeSettingsServices.length > 0) {
        hasConfiguredServices = true;
      }
    }

    let activeSalonRows: Array<{
      id: string;
      name: string;
      duration_minutes: number;
      price: any;
      is_active: boolean;
    }> = [];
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
      activeSalonRows = salonRes.rows || [];
      if (activeSalonRows.length > 0) {
        hasConfiguredServices = true;
      }
    } catch (err: any) {
      const msg = String(err?.message || '');
      const isMissingTable =
        err?.code === '42P01' || /relation\s+.*salon_services.*\s+does not exist|no such table/i.test(msg);
      if (!isMissingTable) {
        throw err;
      }
    }

    if (hasExplicitServiceId && !isGenuineServiceId(cleanExplicitServiceId)) {
      syntheticServiceId = true;
      serviceIdMismatch = true;
      return {
        serviceId: undefined,
        serviceName: undefined,
        durationMinutes: durationMinutes ?? 30,
        price,
        depositAmount,
        matchedConfigured: false,
        hasConfiguredServices,
        isActive: false,
        serviceIdMismatch: true,
        syntheticServiceId: true,
        ambiguousServiceMatch: false,
      };
    }

    if (hasExplicitServiceId) {
      // Strict ID lookup: must belong to an active service of THIS organization and match serviceName if given
      const matchedSettings = activeSettingsServices.filter(
        (s: any) => isGenuineServiceId(s?.id) && String(s.id).trim() === cleanExplicitServiceId
      );
      const matchedSalons = activeSalonRows.filter(
        (sr) => isGenuineServiceId(sr.id) && String(sr.id).trim() === cleanExplicitServiceId
      );

      if (matchedSettings.length > 1 || matchedSalons.length > 1) {
        ambiguousServiceMatch = true;
      } else if (matchedSettings.length === 1) {
        const matchedSetting = matchedSettings[0];
        const candName = String(matchedSetting.name || matchedSetting.title || '').trim();
        if (normalizedTarget && candName.toLowerCase() !== normalizedTarget) {
          serviceIdMismatch = true;
        } else {
          matchedConfigured = true;
          isActive = true;
          resolvedId = String(matchedSetting.id).trim();
          resolvedName = candName || resolvedName;
          if (matchedSetting.price !== undefined && matchedSetting.price !== null) {
            price = Number(matchedSetting.price);
          }
          if (
            durationMinutes === undefined &&
            typeof matchedSetting.durationMinutes === 'number' &&
            Number.isFinite(matchedSetting.durationMinutes) &&
            matchedSetting.durationMinutes > 0
          ) {
            durationMinutes = Math.round(matchedSetting.durationMinutes);
          }
          if (matchedSetting.depositAmount !== undefined && matchedSetting.depositAmount !== null) {
            depositAmount = Number(matchedSetting.depositAmount);
          }
        }
      } else if (matchedSalons.length === 1) {
        const matchedSalon = matchedSalons[0];
        const candName = String(matchedSalon.name || '').trim();
        if (normalizedTarget && candName.toLowerCase() !== normalizedTarget) {
          serviceIdMismatch = true;
        } else {
          matchedConfigured = true;
          isActive = true;
          resolvedId = String(matchedSalon.id).trim();
          resolvedName = candName || resolvedName;
          if (matchedSalon.price !== undefined && matchedSalon.price !== null) {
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
      } else {
        serviceIdMismatch = true;
      }
    } else if (normalizedTarget) {
      // Name-based lookup when no explicit serviceId was provided: reject ambiguous duplicates and ambiguous substrings
      const exactSettingsMatches = activeSettingsServices.filter(
        (s: any) => String(s.name || s.title || '').trim().toLowerCase() === normalizedTarget
      );
      const exactSalonMatches = activeSalonRows.filter(
        (s) => String(s.name || '').trim().toLowerCase() === normalizedTarget
      );

      let matchedSetting: any;
      let matchedSalon:
        | { id: string; name: string; duration_minutes: number; price: any; is_active: boolean }
        | undefined;

      if (exactSettingsMatches.length > 1 || exactSalonMatches.length > 1) {
        ambiguousServiceMatch = true;
      } else if (exactSettingsMatches.length === 1) {
        matchedSetting = exactSettingsMatches[0];
      } else if (exactSalonMatches.length === 1) {
        matchedSalon = exactSalonMatches[0];
      } else {
        // Substring fallback only when exact matching found nothing and total matching service identity is unambiguous
        const subSettingsMatches = activeSettingsServices.filter((s: any) => {
          const cand = String(s.name || s.title || '').trim().toLowerCase();
          return cand && (cand.includes(normalizedTarget) || normalizedTarget.includes(cand));
        });
        const subSalonMatches = activeSalonRows.filter((s) => {
          const cand = String(s.name || '').trim().toLowerCase();
          return cand && (cand.includes(normalizedTarget) || normalizedTarget.includes(cand));
        });

        const distinctNormalizedNames = new Set<string>([
          ...subSettingsMatches.map((s: any) => String(s.name || s.title || '').trim().toLowerCase()),
          ...subSalonMatches.map((s) => String(s.name || '').trim().toLowerCase()),
        ]);

        if (
          distinctNormalizedNames.size > 1 ||
          subSettingsMatches.length > 1 ||
          subSalonMatches.length > 1
        ) {
          ambiguousServiceMatch = true;
        } else if (subSettingsMatches.length === 1) {
          matchedSetting = subSettingsMatches[0];
        } else if (subSalonMatches.length === 1) {
          matchedSalon = subSalonMatches[0];
        }
      }

      if (!ambiguousServiceMatch && matchedSetting) {
        const candName = String(matchedSetting.name || matchedSetting.title || '').trim();
        let catalogAmbiguous = false;
        let candidateId: string | undefined;
        let catalogPrice: number | undefined;
        let catalogDuration: number | undefined;

        if (isGenuineServiceId(matchedSetting.id)) {
          candidateId = String(matchedSetting.id).trim();
          if (candName) {
            const conflictingCatalogRows = activeSalonRows.filter(
              (sr) =>
                isGenuineServiceId(sr.id) &&
                String(sr.name || '').trim().toLowerCase() === candName.toLowerCase() &&
                sr.id.trim() !== candidateId
            );
            if (conflictingCatalogRows.length > 0) {
              catalogAmbiguous = true;
            }
          }
        } else if (candName) {
          // Try unambiguous organization-scoped match in salon_services when settings.services item has no ID
          const exactCatalogMatches = activeSalonRows.filter(
            (sr) =>
              isGenuineServiceId(sr.id) &&
              String(sr.name || '').trim().toLowerCase() === candName.toLowerCase()
          );
          if (exactCatalogMatches.length > 1) {
            catalogAmbiguous = true;
          } else if (exactCatalogMatches.length === 1) {
            candidateId = String(exactCatalogMatches[0].id).trim();
            if (exactCatalogMatches[0].price !== undefined && exactCatalogMatches[0].price !== null) {
              catalogPrice = Number(exactCatalogMatches[0].price);
            }
            if (
              typeof exactCatalogMatches[0].duration_minutes === 'number' &&
              Number.isFinite(exactCatalogMatches[0].duration_minutes) &&
              exactCatalogMatches[0].duration_minutes > 0
            ) {
              catalogDuration = Math.round(exactCatalogMatches[0].duration_minutes);
            }
          }
        }

        if (catalogAmbiguous) {
          ambiguousServiceMatch = true;
        } else {
          matchedConfigured = true;
          isActive = true;
          resolvedId = candidateId;
          resolvedName = candName || resolvedName;
          if (matchedSetting.price !== undefined && matchedSetting.price !== null) {
            price = Number(matchedSetting.price);
          } else if (catalogPrice !== undefined) {
            price = catalogPrice;
          }
          if (
            durationMinutes === undefined &&
            typeof matchedSetting.durationMinutes === 'number' &&
            Number.isFinite(matchedSetting.durationMinutes) &&
            matchedSetting.durationMinutes > 0
          ) {
            durationMinutes = Math.round(matchedSetting.durationMinutes);
          } else if (durationMinutes === undefined && catalogDuration !== undefined) {
            durationMinutes = catalogDuration;
          }
          if (matchedSetting.depositAmount !== undefined && matchedSetting.depositAmount !== null) {
            depositAmount = Number(matchedSetting.depositAmount);
          }
        }
      } else if (!ambiguousServiceMatch && matchedSalon) {
        matchedConfigured = true;
        isActive = true;
        resolvedId = isGenuineServiceId(matchedSalon.id) ? String(matchedSalon.id).trim() : undefined;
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
      isActive,
      serviceIdMismatch,
      syntheticServiceId,
      ambiguousServiceMatch,
    };
  }

  /**
   * Authoritative fail-closed service validator shared across booking and availability entry points.
   */
  static async validateServiceForBookingOrAvailability(params: {
    organizationId: string;
    serviceName?: string;
    serviceId?: string;
    explicitDurationMinutes?: number;
    allowUnconfiguredTableReservation?: boolean;
    partySize?: number;
  }): Promise<ResolvedServiceMetadata> {
    const cleanExplicitServiceId = typeof params.serviceId === 'string' ? params.serviceId.trim() : '';
    const hasExplicitServiceId = cleanExplicitServiceId.length > 0;
    const cleanServiceName = typeof params.serviceName === 'string' ? params.serviceName.trim() : '';

    const meta = await this.resolveServiceMetadata(
      params.organizationId,
      cleanServiceName || undefined,
      hasExplicitServiceId ? cleanExplicitServiceId : undefined,
      params.explicitDurationMinutes
    );

    if (meta.catalogError) {
      throw new Error(meta.catalogError);
    }

    if (meta.ambiguousServiceMatch) {
      throw new Error(
        `Service selection is invalid: multiple configured services match "${cleanServiceName || cleanExplicitServiceId}". Please select a specific service.`
      );
    }

    if (
      hasExplicitServiceId &&
      (!meta.matchedConfigured ||
        meta.syntheticServiceId ||
        meta.serviceIdMismatch ||
        !isGenuineServiceId(meta.serviceId) ||
        meta.serviceId !== cleanExplicitServiceId)
    ) {
      throw new Error('The selected service ID is invalid, inactive, or does not belong to this organization.');
    }

    const isTrustedTableReservation = Boolean(
      params.allowUnconfiguredTableReservation &&
        !hasExplicitServiceId &&
        typeof params.partySize === 'number' &&
        params.partySize >= 1
    );

    if (meta.hasConfiguredServices) {
      if (!meta.matchedConfigured) {
        if (!isTrustedTableReservation) {
          throw new Error(
            `Requested service "${cleanServiceName || cleanExplicitServiceId}" is not configured for this organization.`
          );
        }
      } else if (!isGenuineServiceId(meta.serviceId)) {
        throw new Error(
          `Requested service "${cleanServiceName || cleanExplicitServiceId}" is not configured with a valid persisted service ID.`
        );
      }
    }

    return meta;
  }

  private static formatCalendarBlock(row: any): CalendarBlock {
    return {
      id: row.id,
      organizationId: row.organizationId ?? row.organization_id,
      staffId: row.staffId ?? row.staff_id ?? null,
      blockType: (row.blockType ?? row.block_type ?? 'BUSINESS_BLOCK') as CalendarBlockType,
      title: row.title,
      notes: row.notes ?? undefined,
      startTime: row.startTime instanceof Date ? row.startTime.toISOString() : String(row.startTime ?? row.start_time),
      endTime: row.endTime instanceof Date ? row.endTime.toISOString() : String(row.endTime ?? row.end_time),
      isAllDay: Boolean(row.isAllDay ?? row.is_all_day),
      createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt ?? row.created_at),
      updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : String(row.updatedAt ?? row.updated_at),
    };
  }

  static async listCalendarBlocks(params: {
    organizationId: string;
    startDate?: string;
    endDate?: string;
    staffId?: string;
  }): Promise<CalendarBlock[]> {
    const org = await db.getOne<{ timezone?: string }>('SELECT timezone FROM organizations WHERE id = $1', [
      params.organizationId,
    ]);
    const tz = normalizeTimezone(org?.timezone);

    let sql = `
      SELECT id, organization_id as "organizationId", staff_id as "staffId", block_type as "blockType",
             title, notes, start_time as "startTime", end_time as "endTime",
             is_all_day as "isAllDay", created_at as "createdAt", updated_at as "updatedAt"
      FROM calendar_blocks
      WHERE organization_id = $1
    `;
    const queryParams: any[] = [params.organizationId];

    if (params.staffId) {
      queryParams.push(params.staffId);
      sql += ` AND staff_id = $${queryParams.length}`;
    }

    if (params.startDate) {
      let startIso: string | undefined;
      if (isValidDateStr(params.startDate)) {
        startIso = getLocalDayUtcBounds(params.startDate, tz)?.dayStartISO;
      } else {
        const ms = new Date(params.startDate).getTime();
        if (!isNaN(ms)) startIso = new Date(ms).toISOString();
      }
      if (startIso) {
        queryParams.push(startIso);
        sql += ` AND end_time > $${queryParams.length}`;
      }
    }

    if (params.endDate) {
      let endIso: string | undefined;
      if (isValidDateStr(params.endDate)) {
        endIso = getLocalDayUtcBounds(params.endDate, tz)?.dayEndISO;
      } else {
        const ms = new Date(params.endDate).getTime();
        if (!isNaN(ms)) endIso = new Date(ms).toISOString();
      }
      if (endIso) {
        queryParams.push(endIso);
        sql += ` AND start_time <= $${queryParams.length}`;
      }
    }

    sql += ' ORDER BY start_time ASC';
    const res = await db.query(sql, queryParams);
    return (res.rows || []).map((r) => this.formatCalendarBlock(r));
  }

  static async createCalendarBlock(params: {
    organizationId: string;
    staffId?: string | null;
    blockType?: CalendarBlockType;
    title: string;
    notes?: string;
    startTime: string;
    endTime: string;
    isAllDay?: boolean;
  }): Promise<CalendarBlock> {
    const title = typeof params.title === 'string' ? params.title.trim() : '';
    if (!title) {
      throw new Error('Calendar block title is required.');
    }

    const startMs = new Date(params.startTime).getTime();
    const endMs = new Date(params.endTime).getTime();
    if (isNaN(startMs) || isNaN(endMs)) {
      throw new Error('Valid startTime and endTime are required.');
    }
    if (endMs <= startMs) {
      throw new Error('Calendar block endTime must be after startTime.');
    }

    const cleanStaffId = typeof params.staffId === 'string' && params.staffId.trim() ? params.staffId.trim() : null;
    if (cleanStaffId) {
      const staff = await db.getOne<{ id: string }>(
        'SELECT id FROM salon_staff WHERE organization_id = $1 AND id = $2',
        [params.organizationId, cleanStaffId]
      );
      if (!staff) {
        throw new Error('Selected staff member was not found for this organization.');
      }
    }

    const allowedTypes: CalendarBlockType[] = ['BUSINESS_BLOCK', 'HOLIDAY', 'STAFF_TIME_OFF'];
    const blockType: CalendarBlockType =
      params.blockType && allowedTypes.includes(params.blockType)
        ? params.blockType
        : cleanStaffId
        ? 'STAFF_TIME_OFF'
        : 'BUSINESS_BLOCK';

    const id = uuidv4();
    const startIso = new Date(startMs).toISOString();
    const endIso = new Date(endMs).toISOString();
    const isAllDay = Boolean(params.isAllDay);

    // Serialize block creation with active booking locks in canonical sorted key order
    // (single-lock booking transactions + canonically ordered multi-lock org block creation prevents deadlocks).
    const lockKeys: string[] = [];
    if (cleanStaffId) {
      lockKeys.push(`appt_staff:${params.organizationId}:${cleanStaffId}`);
    } else {
      lockKeys.push(`appt_org:${params.organizationId}`);
      lockKeys.push(`appt_rest:${params.organizationId}`);
      try {
        const staffRows = await db.query<{ id: string }>(
          'SELECT id FROM salon_staff WHERE organization_id = $1',
          [params.organizationId]
        );
        for (const row of staffRows.rows || []) {
          if (row?.id) lockKeys.push(`appt_staff:${params.organizationId}:${row.id}`);
        }
      } catch (err: any) {
        const msg = String(err?.message || '');
        if (!(err?.code === '42P01' || /relation\s+.*salon_staff.*\s+does not exist|no such table/i.test(msg))) {
          throw err;
        }
      }
      lockKeys.sort();
    }

    await db.withTransaction(async (tx) => {
      for (const key of lockKeys) {
        await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [key]);
      }

      await tx.execute(
        `INSERT INTO calendar_blocks (
           id, organization_id, staff_id, block_type, title, notes,
           start_time, end_time, is_all_day, created_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
        [
          id,
          params.organizationId,
          cleanStaffId,
          blockType,
          title,
          params.notes?.trim() || null,
          startIso,
          endIso,
          isAllDay,
        ]
      );
    });

    const created = await db.getOne(
      `SELECT id, organization_id as "organizationId", staff_id as "staffId", block_type as "blockType",
              title, notes, start_time as "startTime", end_time as "endTime",
              is_all_day as "isAllDay", created_at as "createdAt", updated_at as "updatedAt"
       FROM calendar_blocks WHERE organization_id = $1 AND id = $2`,
      [params.organizationId, id]
    );
    return this.formatCalendarBlock(created!);
  }

  static async deleteCalendarBlock(organizationId: string, blockId: string): Promise<void> {
    const existing = await db.getOne<{ id: string }>(
      'SELECT id FROM calendar_blocks WHERE organization_id = $1 AND id = $2',
      [organizationId, blockId]
    );
    if (!existing) {
      throw new Error('Calendar block not found.');
    }
    await db.execute('DELETE FROM calendar_blocks WHERE organization_id = $1 AND id = $2', [
      organizationId,
      blockId,
    ]);
  }

  static async getBlockingCalendarIntervals(
    organizationId: string,
    windowStartIso: string,
    windowEndIso: string,
    staffId?: string | null,
    executor: { query: typeof db.query } = db
  ): Promise<Array<{ start: number; end: number; title: string; blockType: string; staffId?: string | null }>> {
    const res = await executor.query<{
      id: string;
      staff_id?: string | null;
      block_type: string;
      title: string;
      start_time: any;
      end_time: any;
    }>(
      `SELECT id, staff_id, block_type, title, start_time, end_time
       FROM calendar_blocks
       WHERE organization_id = $1
         AND start_time < $2
         AND end_time > $3`,
      [organizationId, windowEndIso, windowStartIso]
    );

    const blocks = res.rows || [];
    return blocks
      .filter((b) => {
        if (!b.staff_id) return true; // org-wide block / holiday applies to all bookings
        return Boolean(staffId && b.staff_id === staffId);
      })
      .map((b) => ({
        start: new Date(b.start_time).getTime(),
        end: new Date(b.end_time).getTime(),
        title: b.title || 'Blocked',
        blockType: b.block_type || 'BUSINESS_BLOCK',
        staffId: b.staff_id ?? null,
      }));
  }

  static async assertNoCalendarBlockConflict(
    organizationId: string,
    startIso: string,
    endIso: string,
    staffId?: string | null,
    executor: { query: typeof db.query } = db
  ): Promise<void> {
    const blocking = await this.getBlockingCalendarIntervals(
      organizationId,
      startIso,
      endIso,
      staffId,
      executor
    );
    if (blocking.length > 0) {
      throw new Error(
        `This appointment time conflicts with a calendar block (${blocking[0].title}) and is not available.`
      );
    }
  }

  static async getRuleBufferMinutes(
    organizationId: string,
    startMs: number,
    timezone: string,
    executor: { getOne: typeof db.getOne } = db
  ): Promise<number> {
    const localDateStr = getLocalDateString(new Date(startMs), timezone);
    const localDayOfWeek = getDateStrWeekday(localDateStr);
    const rule = await executor.getOne<{ buffer_minutes?: number }>(
      'SELECT buffer_minutes FROM availability_rules WHERE organization_id = $1 AND day_of_week = $2',
      [organizationId, localDayOfWeek]
    );
    const buf = Number(rule?.buffer_minutes);
    return Number.isFinite(buf) && buf > 0 ? Math.round(buf) : 0;
  }

  static getDefaultBusinessHours(): DayBusinessHours[] {
    return [
      { dayOfWeek: 0, openTime: '09:00', closeTime: '17:00', isClosed: true },
      { dayOfWeek: 1, openTime: '09:00', closeTime: '17:00', isClosed: false },
      { dayOfWeek: 2, openTime: '09:00', closeTime: '17:00', isClosed: false },
      { dayOfWeek: 3, openTime: '09:00', closeTime: '17:00', isClosed: false },
      { dayOfWeek: 4, openTime: '09:00', closeTime: '17:00', isClosed: false },
      { dayOfWeek: 5, openTime: '09:00', closeTime: '17:00', isClosed: false },
      { dayOfWeek: 6, openTime: '09:00', closeTime: '17:00', isClosed: true },
    ];
  }

  static normalizeDayBusinessHours(
    input: Array<Partial<DayBusinessHours> & { isOpen?: boolean }> | undefined | null,
    fallback: DayBusinessHours[] = this.getDefaultBusinessHours()
  ): DayBusinessHours[] {
    const byDay = new Map<number, DayBusinessHours>();
    for (const def of fallback) {
      byDay.set(def.dayOfWeek, { ...def });
    }
    if (Array.isArray(input)) {
      for (const item of input) {
        const d = Number(item?.dayOfWeek);
        if (!Number.isInteger(d) || d < 0 || d > 6) continue;
        const base = byDay.get(d) || { dayOfWeek: d, openTime: '09:00', closeTime: '17:00', isClosed: d === 0 || d === 6 };
        const openTime =
          typeof item.openTime === 'string' && /^\d{2}:\d{2}$/.test(item.openTime.trim())
            ? item.openTime.trim()
            : base.openTime;
        const closeTime =
          typeof item.closeTime === 'string' && /^\d{2}:\d{2}$/.test(item.closeTime.trim())
            ? item.closeTime.trim()
            : base.closeTime;
        const isClosed =
          item.isClosed !== undefined
            ? Boolean(item.isClosed)
            : item.isOpen !== undefined
            ? !Boolean(item.isOpen)
            : base.isClosed;
        byDay.set(d, { dayOfWeek: d, openTime, closeTime, isClosed });
      }
    }
    return [0, 1, 2, 3, 4, 5, 6].map((d) => byDay.get(d)!);
  }

  static parseOpeningHoursToBusinessHours(
    openingHoursStr?: string,
    defaultHours: DayBusinessHours[] = this.getDefaultBusinessHours()
  ): DayBusinessHours[] {
    if (!openingHoursStr || typeof openingHoursStr !== 'string' || !openingHoursStr.trim()) {
      return this.normalizeDayBusinessHours(defaultHours);
    }
    const text = openingHoursStr.trim();
    const dayLookup: Array<[RegExp, number]> = [
      [/\bsun(?:day)?s?\b/i, 0],
      [/\bmon(?:day)?s?\b/i, 1],
      [/\btue(?:sday)?s?\b/i, 2],
      [/\bwed(?:nesday)?s?\b/i, 3],
      [/\bthu(?:rsday)?s?\b/i, 4],
      [/\bfri(?:day)?s?\b/i, 5],
      [/\bsat(?:urday)?s?\b/i, 6],
    ];

    const resolveDayIdx = (token: string): number | null => {
      for (const [re, idx] of dayLookup) {
        if (re.test(token)) return idx;
      }
      return null;
    };

    const parseTime24 = (raw: string): string | null => {
      const m = raw.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
      if (!m) return null;
      let h = parseInt(m[1], 10);
      const min = m[2] ? parseInt(m[2], 10) : 0;
      const meridiem = m[3]?.toLowerCase();
      if (min < 0 || min > 59) return null;
      if (meridiem) {
        if (h < 1 || h > 12) return null;
        if (meridiem === 'pm' && h !== 12) h += 12;
        if (meridiem === 'am' && h === 12) h = 0;
      } else if (h < 0 || h > 23) {
        return null;
      }
      return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
    };

    // Determine open days
    let openDays: Set<number> | null = null;
    const rangeMatch = text.match(
      /\b(mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\s*(?:to|through|thru|-|–)\s*(mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\b/i
    );
    if (rangeMatch) {
      const startDay = resolveDayIdx(rangeMatch[1]);
      const endDay = resolveDayIdx(rangeMatch[2]);
      if (startDay !== null && endDay !== null) {
        openDays = new Set<number>();
        let d = startDay;
        for (let i = 0; i < 7; i++) {
          openDays.add(d);
          if (d === endDay) break;
          d = (d + 1) % 7;
        }
      }
    } else if (/\b(?:daily|every\s*day|7\s*days)\b/i.test(text)) {
      openDays = new Set<number>([0, 1, 2, 3, 4, 5, 6]);
    } else {
      const mentioned = new Set<number>();
      for (const [re, idx] of dayLookup) {
        if (re.test(text)) mentioned.add(idx);
      }
      if (mentioned.size > 0) openDays = mentioned;
    }

    // Determine open/close hours
    let openTime = '09:00';
    let closeTime = '17:00';
    const timeRangeMatch = text.match(
      /(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s*(?:-|–|to|until)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/i
    );
    if (timeRangeMatch) {
      const t1 = parseTime24(timeRangeMatch[1]);
      const t2 = parseTime24(timeRangeMatch[2]);
      if (t1 && t2 && t1 < t2) {
        openTime = t1;
        closeTime = t2;
      }
    }

    if (!openDays) {
      openDays = new Set<number>([1, 2, 3, 4, 5]);
    }

    return [0, 1, 2, 3, 4, 5, 6].map((d) => ({
      dayOfWeek: d,
      openTime,
      closeTime,
      isClosed: !openDays!.has(d),
    }));
  }

  static async syncAvailabilityAndBusinessHours(
    organizationId: string,
    params: {
      rules?: Array<Partial<AvailabilityRule>>;
      businessHours?: Array<Partial<DayBusinessHours> & { isOpen?: boolean }>;
      slotDurationMinutes?: number;
      bufferMinutes?: number;
      seedMissingDays?: boolean;
    },
    executor: { query: typeof db.query; getOne: typeof db.getOne; execute: typeof db.execute } = db
  ): Promise<void> {
    const existingRulesRes = await executor.query<any>(
      'SELECT id, day_of_week, start_time, end_time, slot_duration_minutes, buffer_minutes, is_available FROM availability_rules WHERE organization_id = $1',
      [organizationId]
    );
    const existingByDay = new Map<number, any>();
    for (const row of existingRulesRes.rows || []) {
      existingByDay.set(Number(row.day_of_week), row);
    }

    if (Array.isArray(params.rules) && params.rules.length > 0) {
      for (const r of params.rules) {
        const d = Number(r.dayOfWeek);
        if (!Number.isInteger(d) || d < 0 || d > 6) continue;
        const existing = existingByDay.get(d);
        const startTime =
          typeof r.startTime === 'string' && /^\d{2}:\d{2}$/.test(r.startTime.trim())
            ? r.startTime.trim()
            : existing?.start_time || '09:00';
        const endTime =
          typeof r.endTime === 'string' && /^\d{2}:\d{2}$/.test(r.endTime.trim())
            ? r.endTime.trim()
            : existing?.end_time || '17:00';
        const slotDur =
          typeof r.slotDurationMinutes === 'number' && Number.isFinite(r.slotDurationMinutes) && r.slotDurationMinutes > 0
            ? Math.round(r.slotDurationMinutes)
            : existing?.slot_duration_minutes || params.slotDurationMinutes || 30;
        const bufMin =
          typeof r.bufferMinutes === 'number' && Number.isFinite(r.bufferMinutes) && r.bufferMinutes >= 0
            ? Math.round(r.bufferMinutes)
            : existing?.buffer_minutes ?? params.bufferMinutes ?? 10;
        const isAvailable = r.isAvailable !== undefined ? Boolean(r.isAvailable) : Boolean(existing?.is_available ?? true);

        if (existing) {
          await executor.execute(
            `UPDATE availability_rules
             SET start_time = $1, end_time = $2, slot_duration_minutes = $3,
                 buffer_minutes = $4, is_available = $5, updated_at = CURRENT_TIMESTAMP
             WHERE id = $6`,
            [startTime, endTime, slotDur, bufMin, isAvailable, existing.id]
          );
        } else {
          await executor.execute(
            `INSERT INTO availability_rules (
               id, organization_id, day_of_week, start_time, end_time,
               slot_duration_minutes, buffer_minutes, is_available, created_at, updated_at
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
            [uuidv4(), organizationId, d, startTime, endTime, slotDur, bufMin, isAvailable]
          );
        }
        existingByDay.set(d, {
          day_of_week: d,
          start_time: startTime,
          end_time: endTime,
          slot_duration_minutes: slotDur,
          buffer_minutes: bufMin,
          is_available: isAvailable,
        });
      }
    } else if (Array.isArray(params.businessHours) && params.businessHours.length > 0) {
      const normalized = this.normalizeDayBusinessHours(
        params.businessHours,
        [0, 1, 2, 3, 4, 5, 6].map((d) => {
          const ex = existingByDay.get(d);
          return {
            dayOfWeek: d,
            openTime: ex?.start_time || '09:00',
            closeTime: ex?.end_time || '17:00',
            isClosed: ex ? !ex.is_available : d === 0 || d === 6,
          };
        })
      );

      for (const dayEntry of normalized) {
        const d = dayEntry.dayOfWeek;
        const existing = existingByDay.get(d);
        const isAvailable = !dayEntry.isClosed;
        const slotDur = existing?.slot_duration_minutes || params.slotDurationMinutes || 30;
        const bufMin = existing?.buffer_minutes ?? params.bufferMinutes ?? 10;

        if (existing) {
          await executor.execute(
            `UPDATE availability_rules
             SET start_time = $1, end_time = $2, is_available = $3, updated_at = CURRENT_TIMESTAMP
             WHERE id = $4`,
            [dayEntry.openTime, dayEntry.closeTime, isAvailable, existing.id]
          );
        } else {
          await executor.execute(
            `INSERT INTO availability_rules (
               id, organization_id, day_of_week, start_time, end_time,
               slot_duration_minutes, buffer_minutes, is_available, created_at, updated_at
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
            [uuidv4(), organizationId, d, dayEntry.openTime, dayEntry.closeTime, slotDur, bufMin, isAvailable]
          );
        }
        existingByDay.set(d, {
          day_of_week: d,
          start_time: dayEntry.openTime,
          end_time: dayEntry.closeTime,
          slot_duration_minutes: slotDur,
          buffer_minutes: bufMin,
          is_available: isAvailable,
        });
      }
    }

    if (params.seedMissingDays) {
      for (const def of this.getDefaultBusinessHours()) {
        if (!existingByDay.has(def.dayOfWeek)) {
          await executor.execute(
            `INSERT INTO availability_rules (
               id, organization_id, day_of_week, start_time, end_time,
               slot_duration_minutes, buffer_minutes, is_available, created_at, updated_at
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
            [
              uuidv4(),
              organizationId,
              def.dayOfWeek,
              def.openTime,
              def.closeTime,
              params.slotDurationMinutes || 30,
              params.bufferMinutes ?? 10,
              !def.isClosed,
            ]
          );
          existingByDay.set(def.dayOfWeek, {
            day_of_week: def.dayOfWeek,
            start_time: def.openTime,
            end_time: def.closeTime,
            is_available: !def.isClosed,
          });
        }
      }
    }

    const synchronizedHours: DayBusinessHours[] = [0, 1, 2, 3, 4, 5, 6].map((d) => {
      const rule = existingByDay.get(d);
      if (rule) {
        return {
          dayOfWeek: d,
          openTime: rule.start_time || '09:00',
          closeTime: rule.end_time || '17:00',
          isClosed: !rule.is_available,
        };
      }
      return { dayOfWeek: d, openTime: '09:00', closeTime: '17:00', isClosed: d === 0 || d === 6 };
    });

    await executor.execute(
      `UPDATE business_settings
       SET business_hours = $1, updated_at = CURRENT_TIMESTAMP
       WHERE organization_id = $2`,
      [JSON.stringify(synchronizedHours), organizationId]
    );
  }

  /**
   * Verify requested UTC window [startMs, endMs) is in the future, within organization
   * operating hours (in `timezone`), free of native calendar blocks, and checked against optional Google Calendar sync.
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
      if (!staff) {
        throw new Error('The requested staff member was not found.');
      }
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

      // Fail closed when no rule exists for the weekday or day is marked closed
      if (!rule || !rule.is_available) {
        throw new Error('The requested date is outside business operating hours.');
      }
      bufferMinutes = rule.buffer_minutes || 0;
      const [openH, openM] = rule.start_time.split(':').map(Number);
      const [closeH, closeM] = rule.end_time.split(':').map(Number);
      if (startMinLocal < openH * 60 + openM || endMinLocal > closeH * 60 + closeM) {
        throw new Error('The requested appointment time is outside business operating hours.');
      }
    }

    // Native calendar blocks & holidays check (org-wide + staff-specific if staffId provided)
    await this.assertNoCalendarBlockConflict(
      params.organizationId,
      new Date(params.startMs).toISOString(),
      new Date(params.endMs).toISOString(),
      params.staffId
    );

    // Optional external Google Calendar check (best-effort; never blocks native booking on outage/expired token)
    const bufferMs = bufferMinutes * 60000;
    const busyCheckStart = new Date(params.startMs - bufferMs).toISOString();
    const busyCheckEnd = new Date(params.endMs + bufferMs).toISOString();
    let gcalBusy: Array<{ start: number; end: number }> = [];
    try {
      gcalBusy = await IntegrationService.getGoogleCalendarBusyPeriods(
        params.organizationId,
        busyCheckStart,
        busyCheckEnd
      );
    } catch (err) {
      console.warn('[AppointmentService] Non-blocking external calendar check failed:', err);
      gcalBusy = [];
    }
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

    // 3. Fetch native org-wide calendar blocks / holidays
    const nativeBlockIntervals = await this.getBlockingCalendarIntervals(
      organizationId,
      dayStartISO,
      dayEndISO,
      null
    );

    // 4. Fetch optional Google Calendar busy periods (non-blocking best-effort)
    const externalBusyIntervals: Array<{ start: number; end: number }> = [];
    try {
      const gcalBusy = await IntegrationService.getGoogleCalendarBusyPeriods(
        organizationId,
        dayStartISO,
        dayEndISO
      );
      if (gcalBusy && gcalBusy.length > 0) {
        externalBusyIntervals.push(...gcalBusy);
      }
    } catch (err) {
      console.warn('[AppointmentService] Non-blocking external calendar check failed during slot listing:', err);
    }

    // 5. Generate candidate slots in org's timezone -> UTC instants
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

          const hasNativeBlockConflict = nativeBlockIntervals.some(
            (block) => slotStartMs < block.end && slotEndMs > block.start
          );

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

          let hasConflict = hasNativeBlockConflict || hasExternalConflict;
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
   * Check whether a specific customer-requested start time is genuinely open
   * against operating hours, native blocks, external busy intervals, buffer rules,
   * and existing active appointments (not limited to discrete interval grid steps).
   */
  static async isExactSlotAvailable(params: {
    organizationId: string;
    startTimeIso: string;
    durationMinutes: number;
  }): Promise<boolean> {
    const startMs = new Date(params.startTimeIso).getTime();
    if (isNaN(startMs) || startMs <= Date.now()) {
      return false;
    }
    const dur = Math.max(5, Math.round(params.durationMinutes || 30));
    const endMs = startMs + dur * 60000;
    const org = await db.getOne<{ timezone?: string }>(
      'SELECT timezone FROM organizations WHERE id = $1',
      [params.organizationId]
    );
    const timezone = normalizeTimezone(org?.timezone);

    try {
      await this.verifySlotWithinHoursAndExternalCalendar({
        organizationId: params.organizationId,
        startMs,
        endMs,
        timezone,
      });
      const bufferMinutes = await this.getRuleBufferMinutes(params.organizationId, startMs, timezone);
      const bufferedStart = new Date(startMs - bufferMinutes * 60000).toISOString();
      const bufferedEnd = new Date(endMs + bufferMinutes * 60000).toISOString();
      const conflicts = await db.query(
        `SELECT id FROM appointments
         WHERE organization_id = $1
           AND status IN ('CONFIRMED', 'REQUESTED')
           AND start_time < $2 AND end_time > $3`,
        [params.organizationId, bufferedEnd, bufferedStart]
      );
      return conflicts.rows.length === 0;
    } catch {
      return false;
    }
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
    deferPostBookingSideEffects?: boolean;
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

    const serviceMeta = await this.validateServiceForBookingOrAvailability({
      organizationId: params.organizationId,
      serviceName: params.serviceName,
      serviceId: params.serviceId,
      explicitDurationMinutes: params.requireConfiguredService ? undefined : params.durationMinutes,
    });

    const effectiveServiceName = serviceMeta.matchedConfigured && serviceMeta.serviceName
      ? serviceMeta.serviceName
      : params.serviceName;

    const calculatedEndTime =
      params.endTime && !(serviceMeta.hasConfiguredServices && serviceMeta.matchedConfigured)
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

        // Atomic native calendar block check
        await this.assertNoCalendarBlockConflict(
          params.organizationId,
          normalizedStartTime,
          calculatedEndTime,
          null,
          tx
        );

        const bufferMinutes = await this.getRuleBufferMinutes(params.organizationId, startMs, timezone, tx);
        const bufferedStart = new Date(startMs - bufferMinutes * 60000).toISOString();
        const bufferedEnd = new Date(endMs + bufferMinutes * 60000).toISOString();

        const conflicts = await tx.query(
          `SELECT id, customer_name, start_time, end_time FROM appointments
           WHERE organization_id = $1
             AND status IN ('CONFIRMED', 'REQUESTED')
             AND start_time < $2 AND end_time > $3
           FOR UPDATE`,
          [params.organizationId, bufferedEnd, bufferedStart]
        );

        if (conflicts.rowCount > 0) {
          throw new Error('This appointment slot has already been booked. Please choose another time.');
        }

        const apptId = uuidv4();
        const persistedServiceId = isGenuineServiceId(serviceMeta.serviceId)
          ? serviceMeta.serviceId
          : isGenuineServiceId(params.serviceId)
            ? params.serviceId.trim()
            : null;
        await tx.execute(
          `INSERT INTO appointments (
             id, organization_id, service_id, service_name, customer_name,
             customer_email, customer_phone, start_time, end_time, status,
             notes, conversation_id, source, calendar_sync_status, created_at, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'CONFIRMED', $10, $11, $12, 'NOT_SYNCED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
          [
            apptId,
            params.organizationId,
            persistedServiceId,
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
          `SELECT id, organization_id as "organizationId", staff_id as "staffId", service_id as "serviceId", service_name as "serviceName",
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

    if (params.deferPostBookingSideEffects) {
      this.enqueuePostBookingSideEffects({
        appointment: booked,
        organizationId: params.organizationId,
        businessName,
        businessType,
        timezone,
        price: serviceMeta.price,
        durationMinutes: serviceMeta.durationMinutes,
        depositAmount: serviceMeta.depositAmount,
      });
    } else {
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
    }

    return booked;
  }

  private static pendingPostBookingDispatches = new Set<Promise<void>>();

  /**
   * Wait for any background post-booking email/calendar dispatches (useful in tests and shutdown).
   */
  static async flushPostBookingDispatches(): Promise<void> {
    while (this.pendingPostBookingDispatches.size > 0) {
      await Promise.allSettled([...this.pendingPostBookingDispatches]);
    }
  }

  /**
   * Schedule post-commit email and optional Google Calendar side effects cleanly after DB commit
   * so real-time voice confirmations are never delayed by external HTTP latency.
   * Tracks active dispatches and performs bounded retries with explicit error logging.
   */
  static enqueuePostBookingSideEffects(params: {
    appointment: Appointment;
    organizationId: string;
    businessName: string;
    businessType: string;
    timezone: string;
    price?: number;
    durationMinutes?: number;
    depositAmount?: number;
    partySize?: number;
  }): void {
    const task = new Promise<void>((resolve) => {
      const runner = () => {
        this.dispatchPostBookingSideEffects(params)
          .catch((err: any) => {
            console.error(
              `[AppointmentService] Deferred post-booking side effects failed for appointment ${params.appointment.id}:`,
              err?.message || err
            );
          })
          .finally(() => {
            resolve();
          });
      };
      if (typeof setImmediate === 'function') {
        setImmediate(runner);
      } else {
        setTimeout(runner, 0);
      }
    });

    this.pendingPostBookingDispatches.add(task);
    task.finally(() => {
      this.pendingPostBookingDispatches.delete(task);
    });
  }

  private static async runSideEffectWithRetry(
    label: string,
    appointmentId: string,
    fn: () => Promise<{ ok: boolean; permanent?: boolean; error?: string }>
  ): Promise<{ ok: boolean; error?: string }> {
    const maxAttempts = 2;
    const retryDelayMs = process.env.NODE_ENV === 'test' ? 10 : 250;
    let lastError = 'Unknown error';

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const res = await fn();
        if (res.ok) {
          return { ok: true };
        }
        lastError = res.error || `${label} returned unsuccessful status`;
        if (res.permanent || attempt === maxAttempts) {
          break;
        }
      } catch (err: any) {
        lastError = err?.message || String(err);
        if (attempt === maxAttempts) {
          break;
        }
      }
      await new Promise((r) => setTimeout(r, retryDelayMs));
    }

    console.error(`[AppointmentService] ${label} failed for appointment ${appointmentId}: ${lastError}`);
    return { ok: false, error: lastError };
  }

  /**
   * Dispatch post-commit Resend notifications and Google Calendar event creation in parallel with retry.
   * Failures are logged/recorded without invalidating the committed appointment.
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

    const tasks: Array<Promise<any>> = [];

    // 1. Customer confirmation email (skip synthetic phone-only placeholders)
    if (!isSyntheticEmail) {
      tasks.push(
        this.runSideEffectWithRetry('Resend booking confirmation', booked.id, async () => {
          const emailRes = await ResendEmailService.sendBookingConfirmation({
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
          if (emailRes && (emailRes as any).success === false) {
            return { ok: false, error: (emailRes as any).error || 'Customer email delivery failed' };
          }
          return { ok: true };
        })
      );
    }

    // 2. Business owner booking alert email
    tasks.push(
      this.runSideEffectWithRetry('Resend owner booking alert', booked.id, async () => {
        return await this.sendOwnerBookingAlert({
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
      })
    );

    // 3. Optional Google Calendar event synchronization
    tasks.push(
      this.runSideEffectWithRetry('Google Calendar creation', booked.id, async () => {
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
          return { ok: true };
        }
        if (gcalResult.error === 'Google Calendar is not connected.') {
          return { ok: true, permanent: true };
        }
        await db.execute(
          `UPDATE appointments
           SET calendar_sync_status = 'FAILED', calendar_sync_error = $1, updated_at = CURRENT_TIMESTAMP
           WHERE id = $2 AND organization_id = $3`,
          [gcalResult.error || 'Google Calendar sync failed', booked.id, organizationId]
        ).catch(() => { });
        booked.calendarSyncStatus = 'FAILED';
        return { ok: false, error: gcalResult.error || 'Google Calendar sync failed' };
      })
    );

    await Promise.allSettled(tasks);
  }

  /**
   * Resolve the primary owner recipient email for an organization safely:
   * 1. Check explicitly configured business_settings.notification_email (preferred business notification address).
   * 2. Query organization_memberships joined with users where role = 'OWNER' for this organizationId.
   * 3. Fall back to organization's contact email (organizations.email).
   * 4. Return null if no valid email is configured.
   */
  static async getOwnerRecipient(
    organizationId: string
  ): Promise<{ email: string; name?: string } | null> {
    const org = await db.getOne<{ email: string; name: string }>(
      'SELECT email, name FROM organizations WHERE id = $1',
      [organizationId]
    );

    // 1. Primary: Dedicated business owner notification email setting (does not assume login email)
    try {
      const settings = await db.getOne<{ notification_email?: string | null }>(
        'SELECT notification_email FROM business_settings WHERE organization_id = $1',
        [organizationId]
      );
      const rawNotif = typeof settings?.notification_email === 'string' ? settings.notification_email.trim() : '';
      if (rawNotif && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(rawNotif)) {
        return {
          email: rawNotif.toLowerCase(),
          name: org?.name || undefined,
        };
      }
    } catch {
      // Column may not exist prior to migration 037 in external fixtures
    }

    // 2. Secondary: Organization's configured business contact email
    if (org?.email && org.email.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(org.email.trim())) {
      return {
        email: org.email.trim().toLowerCase(),
        name: org.name || undefined,
      };
    }

    // 3. Fallback: Look up OWNER member in organization_memberships
    const ownerMember = await db.getOne<{ email: string; full_name: string }>(
      `SELECT u.email, u.full_name
       FROM organization_memberships om
       JOIN users u ON om.user_id = u.id
       WHERE om.organization_id = $1 AND om.role = 'OWNER'
       ORDER BY om.created_at ASC
       LIMIT 1`,
      [organizationId]
    );

    if (ownerMember?.email && ownerMember.email.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(ownerMember.email.trim())) {
      return {
        email: ownerMember.email.trim().toLowerCase(),
        name: ownerMember.full_name || undefined,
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
  }): Promise<{ ok: boolean; permanent?: boolean; error?: string }> {
    const { appointment, organizationId, businessName, businessType, timezone, price, durationMinutes, depositAmount, partySize } = params;

    // Idempotency: Verify that an owner notification has not already been sent for this appointment
    const existingLog = await db.getOne(
      'SELECT id FROM audit_logs WHERE organization_id = $1 AND entity_id = $2 AND action = $3',
      [organizationId, appointment.id, AuditAction.OWNER_NEW_BOOKING_EMAIL_SENT]
    );

    if (existingLog) {
      console.log(`[AppointmentService] Owner booking notification already dispatched for appointment ${appointment.id}. Skipping.`);
      return { ok: true, permanent: true };
    }

    const ownerRecipient = await this.getOwnerRecipient(organizationId);
    if (!ownerRecipient || !ownerRecipient.email) {
      console.warn(`[AppointmentService] No valid owner email found for organization ${organizationId}. Skipping owner notification.`);
      return { ok: true, permanent: true };
    }

    const emailRes = await ResendEmailService.sendOwnerNewBookingAlert({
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

    if (emailRes && emailRes.success === false) {
      return {
        ok: false,
        error: emailRes.error || 'Owner booking email delivery failed',
      };
    }

    return { ok: true };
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

    // Atomic transactional lock + native calendar block + conflict check + update
    try {
      await db.withTransaction(async (tx) => {
        await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [lockScopeKey]);

        await this.assertNoCalendarBlockConflict(
          params.organizationId,
          normalizedNewStartTime,
          calculatedEndTime,
          existing.staffId,
          tx
        );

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
          const bufferMinutes = await this.getRuleBufferMinutes(params.organizationId, startMs, timezone, tx);
          const bufferedStart = new Date(startMs - bufferMinutes * 60000).toISOString();
          const bufferedEnd = new Date(endMs + bufferMinutes * 60000).toISOString();
          const conflicts = await tx.query(
            `SELECT id FROM appointments
             WHERE organization_id = $1
               AND id != $2
               AND status IN ('CONFIRMED', 'REQUESTED')
               AND start_time < $3 AND end_time > $4
             FOR UPDATE`,
            [params.organizationId, params.appointmentId, bufferedEnd, bufferedStart]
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

    // Best-effort optional Google Calendar event update — never rolls back native reschedule on failure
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
        console.warn(`[AppointmentService] Non-blocking Google Calendar sync failed on reschedule ${params.appointmentId}: ${syncErrMsg}`);
        await db.execute(
          `UPDATE appointments
           SET calendar_sync_status = 'FAILED',
               calendar_sync_error = $1,
               updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $2 AND id = $3`,
          [syncErrMsg, params.organizationId, params.appointmentId]
        );
      } else {
        await db.execute(
          `UPDATE appointments
           SET calendar_sync_status = 'SYNCED', calendar_sync_error = NULL, updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $1 AND id = $2`,
          [params.organizationId, params.appointmentId]
        );
      }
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
    let tz = 'UTC';
    if (params.startDate || params.endDate) {
      const org = await db.getOne<{ timezone?: string }>('SELECT timezone FROM organizations WHERE id = $1', [
        params.organizationId,
      ]);
      tz = normalizeTimezone(org?.timezone);
    }

    let sql = `
      SELECT id, organization_id as "organizationId", staff_id as "staffId", service_id as "serviceId", service_name as "serviceName",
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

    if (params.startDate) {
      let startIso: string | undefined;
      if (isValidDateStr(params.startDate)) {
        startIso = getLocalDayUtcBounds(params.startDate, tz)?.dayStartISO;
      } else {
        const ms = new Date(params.startDate).getTime();
        if (!isNaN(ms)) startIso = new Date(ms).toISOString();
      }
      if (startIso) {
        queryParams.push(startIso);
        sql += ` AND end_time > $${queryParams.length}`;
      }
    }

    if (params.endDate) {
      let endIso: string | undefined;
      if (isValidDateStr(params.endDate)) {
        endIso = getLocalDayUtcBounds(params.endDate, tz)?.dayEndISO;
      } else {
        const ms = new Date(params.endDate).getTime();
        if (!isNaN(ms)) endIso = new Date(ms).toISOString();
      }
      if (endIso) {
        queryParams.push(endIso);
        sql += ` AND start_time <= $${queryParams.length}`;
      }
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
      `SELECT id, organization_id as "organizationId", staff_id as "staffId", service_id as "serviceId", service_name as "serviceName",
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
            appointmentId,
            existing.googleCalendarEventId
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
