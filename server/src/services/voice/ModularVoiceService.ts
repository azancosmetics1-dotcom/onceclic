import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import { config } from '../../config';
import { db } from '../../db';
import { KnowledgeService } from '../KnowledgeService';
import { AppointmentService, isGenuineServiceId } from '../AppointmentService';
import { VoiceService } from './VoiceService';
import { DeepgramSessionTicketPayload } from './DeepgramVoiceAgentService';
import { LeadRecoveryService } from './LeadRecoveryService';
import { aiProvider, ChatMessageParam } from '../AIProvider';
import {
  ValidatedPreCallIntake,
  validateAndNormalizeCustomerName,
  validateAndNormalizeEmailAddress,
  validateAndNormalizePhoneNumber,
} from '@onceclic/shared';
import {
  addDaysToDateStr,
  getDateStrWeekday,
  getLocalDateParts,
  getLocalDateString,
  getLocalWeekday,
  isValidCalendarDate,
  isValidDateStr,
  normalizeTimezone,
  zonedLocalTimeToUtc,
} from '../../utils/timezone';

export interface VoiceTurnRequest {
  sessionTicket: string;
  userTranscript: string;
  clientTurnId?: string;
  conversationId?: string;
  orgSlug?: string;
  expectedOrganizationId?: string;
  recoverOnly?: boolean;
}

export interface ConfirmedBookingSummary {
  appointmentId: string;
  serviceName: string;
  serviceId?: string;
  displayDate?: string;
  timeStr?: string;
  customerName?: string;
  status: string;
}

export interface VoiceTurnResponse {
  success: boolean;
  responseId?: string;
  assistantText?: string;
  audioBase64?: string;
  sampleRate?: number;
  callEnded?: boolean;
  toolExecuted?: string;
  toolResult?: any;
  confirmedBooking?: ConfirmedBookingSummary;
  timings?: {
    contextAndKbMs: number;
    llmMs: number;
    ttsMs: number;
    totalBackendMs: number;
  };
  error?: string;
}

export interface CallBookingState {
  serviceId?: string;
  serviceName?: string;
  servicePrice?: number;
  servicePriceVerified?: boolean;
  mentionedPrice?: number;
  durationMinutes?: number;
  organizationTimezone?: string;
  dateStr?: string; // YYYY-MM-DD in business timezone
  displayDate?: string; // e.g. "Thursday, December 10th"
  requestedTimeHhmm?: string; // e.g. "14:00"
  requestedTimeDisplay?: string; // e.g. "2:00 PM"
  pendingTimeRange?: {
    kind: 'AFTER' | 'ON_OR_AFTER' | 'BETWEEN';
    startMinutes: number;
    endMinutes?: number;
    startDisplay: string;
    endDisplay?: string;
    preferEarliest: boolean;
    rangeDescription: string;
  };
  timeStr?: string; // e.g. "2:00 PM"
  startTimeIso?: string; // ISO 8601 UTC string
  staffId?: string;
  staffName?: string;
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
  bookingStatus?: 'COLLECTING' | 'CHECKING_AVAILABILITY' | 'AWAITING_SLOT' | 'AWAITING_DETAILS' | 'CONFIRMED';
  missingField?: 'SERVICE' | 'DATE' | 'TIME' | 'CUSTOMER_NAME' | 'CUSTOMER_CONTACT' | null;
  pendingIntent?: 'BOOKING' | 'AVAILABILITY' | null;
  lastPromptKey?: string;
  clarificationCount?: number;
  awaitingDate?: boolean;
  awaitingDateClarification?: boolean;
  pendingDateClarificationTarget?: string;
  pendingDateClarificationDisplay?: string;
  awaitingTimeClarification?: boolean;
  pendingAmbiguousHour?: number; // 1..12
  pendingAmbiguousMinute?: number; // 0..59
  awaitingDstClarification?: boolean;
  pendingDstOptions?: Array<{ utcIso: string; offsetLabel: string }>;
  availableSlots?: Array<{ startTime: string; endTime?: string; displayTime: string }>;
  presentedSlots?: Array<{ startTime: string; endTime?: string; displayTime: string }>;
  awaitingSlotSelection?: boolean;
  awaitingServiceSelection?: boolean;
  awaitingCustomerName?: boolean;
  awaitingCustomerContact?: boolean;
  presentedServiceOrder?: string[];
  serviceCatalogOfferedInClarification?: boolean;
  intakeSubmitted?: boolean;
  bookingAttempted?: boolean;
  awaitingBookingConfirmation?: boolean;
  lastFailureReason?: string;
  bookingConfirmed?: boolean;
  appointmentId?: string;
}

interface CachedTurn {
  organizationId: string;
  transcript: string;
  clientTurnId?: string;
  response: VoiceTurnResponse;
  timestamp: number;
}

export class ModularVoiceService {
  // Latest-turn deduplication cache per tenant session (${organizationId}:${callId} -> CachedTurn)
  private static recentTurnsCache = new Map<string, CachedTurn>();
  // Bounded completed clientTurnId cache per tenant session (${organizationId}:${callId} -> Map<clientTurnId, CachedTurn>)
  private static completedTurnIdsCache = new Map<string, Map<string, CachedTurn>>();
  // In-flight turns map to prevent concurrent race conditions on duplicate requests
  private static inFlightTurns = new Map<string, Promise<VoiceTurnResponse>>();
  // Conversational history per tenant session (${organizationId}:${callId} -> Array<{ role, content }>)
  private static callHistory = new Map<string, Array<{ role: 'user' | 'assistant'; content: string }>>();
  // Booking state machine per tenant session (${organizationId}:${callId} -> CallBookingState)
  private static callBookingState = new Map<string, CallBookingState>();
  // Confirmed booking summary per tenant session (retained until clearSession)
  private static confirmedSessions = new Map<
    string,
    ConfirmedBookingSummary
  >();
  // Per-session execution tail so overlapping/barge-in turns never race on callBookingState or callHistory
  private static sessionTurnQueues = new Map<string, Promise<void>>();

  /**
   * Safe structured diagnostics logger
   */
  static logDiagnostic(event: string, meta: Record<string, any> = {}): void {
    const sanitized: Record<string, any> = {};
    for (const [key, value] of Object.entries(meta)) {
      if (/key|secret|token|password|auth/i.test(key)) {
        sanitized[key] = '[REDACTED]';
      } else {
        sanitized[key] = value;
      }
    }
    console.log(`[ModularVoice] ${JSON.stringify({ event, ...sanitized, timestamp: new Date().toISOString() })}`);
  }

  private static deleteByCallScope<T>(map: Map<string, T>, callId: string): void {
    for (const key of map.keys()) {
      if (key === callId || key.endsWith(`:${callId}`) || key.includes(`:${callId}:`)) {
        map.delete(key);
      }
    }
  }

  static getCallBookingState(organizationId: string, callId: string): CallBookingState | undefined {
    if (!organizationId || !callId) return undefined;
    const state = this.callBookingState.get(`${organizationId}:${callId}`);
    return state ? { ...state } : undefined;
  }

  static getConfirmedBooking(
    organizationId: string,
    callId: string
  ): ConfirmedBookingSummary | undefined {
    if (!organizationId || !callId) return undefined;
    return this.confirmedSessions.get(`${organizationId}:${callId}`);
  }

  private static async resolveSessionConfirmedBooking(
    organizationId: string,
    callId: string,
    orgTimezone: string,
    sessionMetadata?: Record<string, any> | null
  ): Promise<ConfirmedBookingSummary | undefined> {
    const sessionScopeKey = `${organizationId}:${callId}`;
    const cached = this.confirmedSessions.get(sessionScopeKey);
    if (cached?.appointmentId) {
      return cached;
    }

    const state = this.callBookingState.get(sessionScopeKey);
    if (state?.bookingConfirmed && state?.appointmentId && state?.serviceName) {
      const fromState: ConfirmedBookingSummary = {
        appointmentId: state.appointmentId,
        serviceName: state.serviceName,
        serviceId: state.serviceId,
        displayDate: state.displayDate || (state.dateStr ? this.formatDisplayDate(state.dateStr) : undefined),
        timeStr: state.timeStr,
        customerName: state.customerName,
        status: 'CONFIRMED',
      };
      this.confirmedSessions.set(sessionScopeKey, fromState);
      return fromState;
    }

    let apptRow: {
      id: string;
      service_id?: string;
      service_name: string;
      customer_name?: string;
      start_time: string;
      status: string;
    } | null = null;

    if (sessionMetadata?.bookedAppointmentId) {
      apptRow = await db.getOne<{
        id: string;
        service_id?: string;
        service_name: string;
        customer_name?: string;
        start_time: string;
        status: string;
      }>(
        `SELECT id, service_id, service_name, customer_name, start_time, status
         FROM appointments
         WHERE id = $1 AND organization_id = $2 AND status IN ('CONFIRMED', 'REQUESTED')
         LIMIT 1`,
        [String(sessionMetadata.bookedAppointmentId), organizationId]
      ).catch(() => null);
    }

    if (!apptRow) {
      const byConv = await LeadRecoveryService.findBookedAppointmentForSession(organizationId, callId).catch(() => null);
      if (byConv) {
        apptRow = {
          id: byConv.id,
          service_id: undefined,
          service_name: byConv.serviceName,
          customer_name: state?.customerName || sessionMetadata?.intake?.customerName,
          start_time: byConv.startTime,
          status: byConv.status,
        };
      }
    }

    if (!apptRow?.id) {
      return undefined;
    }

    const dt = new Date(apptRow.start_time);
    let displayDate: string | undefined = sessionMetadata?.bookedDisplayDate;
    let timeStr: string | undefined = sessionMetadata?.bookedTimeStr;
    if (!isNaN(dt.getTime())) {
      const tz = normalizeTimezone(orgTimezone);
      const localDate = getLocalDateString(dt, tz);
      const localParts = getLocalDateParts(dt, tz);
      displayDate = this.formatDisplayDate(localDate);
      timeStr = this.formatHourMinute12(localParts.hour, localParts.minute).displayTime;
    }

    const hydrated: ConfirmedBookingSummary = {
      appointmentId: apptRow.id,
      serviceName: apptRow.service_name,
      serviceId: apptRow.service_id,
      displayDate,
      timeStr,
      customerName: apptRow.customer_name,
      status: apptRow.status || 'CONFIRMED',
    };
    this.confirmedSessions.set(sessionScopeKey, hydrated);
    return hydrated;
  }

  /**
   * Seed validated pre-call customer intake & optional initial availability results
   * into the tenant + session scoped booking context so Luna never re-asks validated fields.
   */
  static seedSessionIntake(
    organizationId: string,
    callId: string,
    intake: ValidatedPreCallIntake,
    options?: {
      organizationTimezone?: string;
      availableSlots?: Array<{ startTime: string; endTime?: string; displayTime: string }>;
      matchedSlot?: { startTime: string; endTime?: string; displayTime: string } | null;
      noSlotsOnPreferredDate?: boolean;
      availabilityError?: string;
    }
  ): CallBookingState {
    const sessionScopeKey = `${organizationId}:${callId}`;
    const displayDate = intake.preferredDate ? this.formatDisplayDate(intake.preferredDate) : undefined;
    const matchedSlot = options?.matchedSlot || null;
    const availableSlots = options?.availableSlots;

    const state: CallBookingState = {
      intakeSubmitted: true,
      customerName: intake.customerName,
      customerPhone: intake.customerPhone,
      customerEmail: intake.customerEmail,
      serviceId: intake.serviceId,
      serviceName: intake.serviceName,
      servicePrice: intake.servicePrice,
      durationMinutes: intake.durationMinutes,
      organizationTimezone: options?.organizationTimezone || 'UTC',
      pendingIntent: 'BOOKING',
      bookingAttempted: Boolean(intake.preferredDate || intake.preferredTimeHhmm),
    };

    if (intake.preferredDate && !options?.noSlotsOnPreferredDate) {
      state.dateStr = intake.preferredDate;
      state.displayDate = displayDate;
    }

    if (matchedSlot) {
      state.availableSlots = availableSlots;
      state.presentedSlots = availableSlots?.slice(0, 3);
      state.requestedTimeHhmm = intake.preferredTimeHhmm;
      state.requestedTimeDisplay = matchedSlot.displayTime || intake.preferredTimeDisplay;
      state.startTimeIso = matchedSlot.startTime;
      state.timeStr = matchedSlot.displayTime || intake.preferredTimeDisplay;
      // Preferred time in popup NEVER auto-books: require explicit confirmation in voice session
      state.awaitingBookingConfirmation = true;
      state.bookingStatus = 'AWAITING_DETAILS';
      state.missingField = null;
    } else if (intake.preferredDate && availableSlots && availableSlots.length > 0) {
      state.availableSlots = availableSlots;
      state.presentedSlots = availableSlots.slice(0, 3);
      state.awaitingSlotSelection = true;
      state.bookingStatus = 'AWAITING_SLOT';
      state.missingField = 'TIME';
    } else {
      if (intake.preferredTimeHhmm && !intake.preferredDate) {
        state.requestedTimeHhmm = intake.preferredTimeHhmm;
        state.requestedTimeDisplay = intake.preferredTimeDisplay;
      }
      state.awaitingDate = true;
      state.bookingStatus = 'COLLECTING';
      state.missingField = 'DATE';
      if (options?.noSlotsOnPreferredDate) {
        state.lastFailureReason = `No available slots on preferred date (${intake.preferredDate}).`;
      } else if (options?.availabilityError) {
        state.lastFailureReason = options.availabilityError;
      }
    }

    this.callBookingState.set(sessionScopeKey, state);
    return { ...state };
  }

  /**
   * Seed the initial spoken greeting into conversation history once so Turn 1 LLM responses
   * maintain continuity and never repeat the opening welcome greeting.
   */
  static seedSessionGreeting(organizationId: string, callId: string, greetingText?: string): void {
    if (!organizationId || !callId || !greetingText?.trim()) return;
    const sessionScopeKey = `${organizationId}:${callId}`;
    const existing = this.callHistory.get(sessionScopeKey);
    if (!existing || existing.length === 0) {
      this.callHistory.set(sessionScopeKey, [{ role: 'assistant', content: greetingText.trim() }]);
    }
  }

  /**
   * Reset session state in-memory (useful on test setup or call completion)
   */
  static clearSession(callId: string): void {
    if (!callId) return;
    this.deleteByCallScope(this.recentTurnsCache, callId);
    this.deleteByCallScope(this.completedTurnIdsCache, callId);
    this.deleteByCallScope(this.callHistory, callId);
    this.deleteByCallScope(this.callBookingState, callId);
    this.deleteByCallScope(this.confirmedSessions, callId);
    this.deleteByCallScope(this.inFlightTurns, callId);
    this.deleteByCallScope(this.sessionTurnQueues, callId);
  }

  private static formatDisplayDate(dateStr: string): string {
    if (!isValidDateStr(dateStr)) return dateStr;
    // Use midday UTC so Gregorian date/weekday extraction matches YYYY-MM-DD identically
    const targetDate = new Date(`${dateStr}T12:00:00Z`);
    const dayOfMonth = targetDate.getUTCDate();
    const s = ['th', 'st', 'nd', 'rd'];
    const v = dayOfMonth % 100;
    const ord = dayOfMonth + (s[(v - 20) % 10] || s[v] || s[0]);
    const monthName = targetDate.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
    const dayOfWeekName = targetDate.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
    return `${dayOfWeekName}, ${monthName} ${ord}`;
  }

  /**
   * Convert spoken STT date words (ordinals/cardinals next to months and spoken years like
   * "December fifth, twenty twenty-six") into numeric date tokens for strict validation.
   */
  private static normalizeSpokenDateText(utterance: string): string {
    if (!utterance) return '';
    let text = utterance;

    // 1. Normalize spoken years: "twenty twenty-six", "twenty twenty six", "two thousand (and) twenty-six"
    const yearSuffixUnits: Record<string, number> = {
      four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
    };
    const yearSuffixPattern = Object.keys(yearSuffixUnits).join('|');
    text = text.replace(
      new RegExp(`\\btwenty[\\s-]+twenty[\\s-]+(${yearSuffixPattern})\\b`, 'gi'),
      (_m, u) => `202${yearSuffixUnits[u.toLowerCase()]}`
    );
    text = text.replace(
      new RegExp(`\\btwo\\s+thousand(?:\\s+and)?\\s+twenty[\\s-]+(${yearSuffixPattern})\\b`, 'gi'),
      (_m, u) => `202${yearSuffixUnits[u.toLowerCase()]}`
    );
    text = text.replace(/\btwenty[\s-]+thirty\b/gi, '2030');
    text = text.replace(/\btwo\s+thousand(?:\s+and)?\s+thirty\b/gi, '2030');

    // 2. Spoken day words (1..31, ordinals & cardinals) only when adjacent to a month name
    const dayWords: Record<string, number> = {
      first: 1, one: 1,
      second: 2, two: 2,
      third: 3, three: 3,
      fourth: 4, four: 4,
      fifth: 5, five: 5,
      sixth: 6, six: 6,
      seventh: 7, seven: 7,
      eighth: 8, eight: 8,
      ninth: 9, nine: 9,
      tenth: 10, ten: 10,
      eleventh: 11, eleven: 11,
      twelfth: 12, twelve: 12,
      thirteenth: 13, thirteen: 13,
      fourteenth: 14, fourteen: 14,
      fifteenth: 15, fifteen: 15,
      sixteenth: 16, sixteen: 16,
      seventeenth: 17, seventeen: 17,
      eighteenth: 18, eighteen: 18,
      nineteenth: 19, nineteen: 19,
      twentieth: 20, twenty: 20,
      'twenty-first': 21, 'twenty first': 21, 'twenty-one': 21, 'twenty one': 21,
      'twenty-second': 22, 'twenty second': 22, 'twenty-two': 22, 'twenty two': 22,
      'twenty-third': 23, 'twenty third': 23, 'twenty-three': 23, 'twenty three': 23,
      'twenty-fourth': 24, 'twenty fourth': 24, 'twenty-four': 24, 'twenty four': 24,
      'twenty-fifth': 25, 'twenty fifth': 25, 'twenty-five': 25, 'twenty five': 25,
      'twenty-sixth': 26, 'twenty sixth': 26, 'twenty-six': 26, 'twenty six': 26,
      'twenty-seventh': 27, 'twenty seventh': 27, 'twenty-seven': 27, 'twenty seven': 27,
      'twenty-eighth': 28, 'twenty eighth': 28, 'twenty-eight': 28, 'twenty eight': 28,
      'twenty-ninth': 29, 'twenty ninth': 29, 'twenty-nine': 29, 'twenty nine': 29,
      thirtieth: 30, thirty: 30,
      'thirty-first': 31, 'thirty first': 31, 'thirty-one': 31, 'thirty one': 31,
    };

    const monthPattern =
      'january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec';
    const dayWordPattern = Object.keys(dayWords)
      .sort((a, b) => b.length - a.length)
      .map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('|');

    // "December fifth" / "December twenty-fifth" -> "December 5" / "December 25"
    text = text.replace(
      new RegExp(`\\b(${monthPattern})\\s+(?:the\\s+)?(${dayWordPattern})\\b`, 'gi'),
      (_m, month, dWord) => {
        const key = dWord.toLowerCase().replace(/\s+/g, ' ');
        const num = dayWords[key] ?? dayWords[key.replace(/\s+/g, '-')];
        return num ? `${month} ${num}` : _m;
      }
    );

    // "fifth of December" / "the fifth of December" -> "5 of December"
    text = text.replace(
      new RegExp(`\\b(${dayWordPattern})\\s+(?:of\\s+)?(${monthPattern})\\b`, 'gi'),
      (_m, dWord, month) => {
        const key = dWord.toLowerCase().replace(/\s+/g, ' ');
        const num = dayWords[key] ?? dayWords[key.replace(/\s+/g, '-')];
        return num ? `${num} of ${month}` : _m;
      }
    );

    return text;
  }

  /**
   * Extract a numeric price explicitly mentioned by the caller (e.g. "$99", "ninety-nine dollars").
   */
  private static extractMentionedPrice(utterance: string): number | undefined {
    const clean = utterance || '';
    const numericMatch =
      clean.match(/\$\s*(\d+(?:\.\d{1,2})?)/) ||
      clean.match(/\b(\d+(?:\.\d{1,2})?)\s*(?:dollars?|bucks?|usd)\b/i);
    if (numericMatch) {
      const val = Number(numericMatch[1]);
      return Number.isFinite(val) && val > 0 ? val : undefined;
    }

    const phraseMatch = clean.match(
      /\b((?:one|two|three|four|five|six|seven|eight|nine)\s+hundred(?:\s+(?:and\s+)?[a-z-]+){0,2}|[a-z-]+(?:\s+[a-z-]+)?)\s+(?:dollars?|bucks?)\b/i
    );
    if (!phraseMatch) return undefined;

    const ones: Record<string, number> = {
      zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
      ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
      sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
    };
    const tens: Record<string, number> = {
      twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
    };
    const tokens = phraseMatch[1].toLowerCase().split(/[\s-]+/).filter((t) => t && t !== 'and');
    let total = 0;
    let matchedAny = false;
    for (const tok of tokens) {
      if (tok === 'hundred') {
        total = total > 0 ? total * 100 : 100;
        matchedAny = true;
      } else if (ones[tok] !== undefined) {
        total += ones[tok];
        matchedAny = true;
      } else if (tens[tok] !== undefined) {
        total += tens[tok];
        matchedAny = true;
      } else {
        return undefined;
      }
    }
    return matchedAny && total > 0 ? total : undefined;
  }

  /**
   * Resolve day-of-week references in the organization's timezone and detect ambiguity
   * for bare weekdays like "Thursday".
   */
  private static resolveDayOfWeek(
    utterance: string,
    timeZone: string,
    refDate: Date = new Date()
  ): {
    isMentioned: boolean;
    dayName?: string;
    targetDateStr?: string;
    displayDate?: string;
    isAmbiguous?: boolean;
    clarificationQuestion?: string;
  } {
    const normalized = this.normalizeSpokenDateText(utterance);
    const lower = normalized.toLowerCase();
    const dayMatch = lower.match(/\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/);
    if (!dayMatch) {
      return { isMentioned: false };
    }

    const dayName = dayMatch[1];
    const days: Record<string, number> = {
      sunday: 0,
      monday: 1,
      tuesday: 2,
      wednesday: 3,
      thursday: 4,
      friday: 5,
      saturday: 6,
    };
    const targetDayNum = days[dayName];
    const currentDayNum = getLocalWeekday(refDate, timeZone);
    const todayLocalStr = getLocalDateString(refDate, timeZone);
    let diff = targetDayNum - currentDayNum;
    if (diff <= 0) {
      diff += 7;
    }
    const targetDateStr = addDaysToDateStr(todayLocalStr, diff);
    const fullDisplayDate = this.formatDisplayDate(targetDateStr);

    const hasSpecificDateNumber = /\b\d{1,2}(st|nd|rd|th)?\b/.test(lower.replace(dayName, ''));
    const hasMonthName = /\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)\b/.test(lower);
    const isExplicit = hasSpecificDateNumber && hasMonthName;

    return {
      isMentioned: true,
      dayName,
      targetDateStr,
      displayDate: fullDisplayDate,
      isAmbiguous: !isExplicit,
      clarificationQuestion: `Would that be this coming ${fullDisplayDate}?`,
    };
  }

  /**
   * Resolve and strictly validate an explicit or relative date in the organization's timezone.
   * Rejects invalid calendar days (e.g. February 30) and past dates.
   */
  private static resolveRequestedDate(
    utterance: string,
    timeZone: string = 'UTC',
    refDate: Date = new Date()
  ): {
    isMentioned: boolean;
    targetDateStr?: string;
    displayDate?: string;
    isAmbiguous?: boolean;
    isInvalid?: boolean;
    errorMessage?: string;
    clarificationQuestion?: string;
  } {
    const tz = normalizeTimezone(timeZone);
    const normalizedUtterance = this.normalizeSpokenDateText(utterance);
    const lower = normalizedUtterance.toLowerCase();
    const todayStr = getLocalDateString(refDate, tz);
    const todayParts = getLocalDateParts(refDate, tz);

    // 1. Explicit ISO YYYY-MM-DD
    const isoMatch = normalizedUtterance.match(/\b(\d{4}-\d{2}-\d{2})\b/);
    if (isoMatch) {
      const candidate = isoMatch[1];
      if (!isValidDateStr(candidate)) {
        return {
          isMentioned: true,
          isInvalid: true,
          errorMessage: `${candidate} is not a valid calendar date. Please provide a valid date.`,
        };
      }
      if (candidate < todayStr) {
        return {
          isMentioned: true,
          isInvalid: true,
          errorMessage: `${this.formatDisplayDate(candidate)} (${candidate}) is in the past. Today is ${this.formatDisplayDate(todayStr)}. Please choose today or a future date.`,
        };
      }
      return {
        isMentioned: true,
        targetDateStr: candidate,
        displayDate: this.formatDisplayDate(candidate),
        isAmbiguous: false,
      };
    }

    // 2. Explicit Month + Day (or Day + Month)
    const months: Record<string, number> = {
      january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4,
      may: 5, june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8,
      september: 9, sep: 9, sept: 9, october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12,
    };
    const monthNamesPattern = Object.keys(months).join('|');
    const monthDayRe = new RegExp(`\\b(${monthNamesPattern})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s*(\\d{4}))?\\b`, 'i');
    const dayMonthRe = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${monthNamesPattern})(?:,?\\s*(\\d{4}))?\\b`, 'i');

    const mdMatch = normalizedUtterance.match(monthDayRe);
    const dmMatch = mdMatch ? null : normalizedUtterance.match(dayMonthRe);
    if (mdMatch || dmMatch) {
      const rawToken = mdMatch ? `${mdMatch[1]} ${mdMatch[2]}` : `${dmMatch![1]} ${dmMatch![2]}`;
      const mToken = (mdMatch ? mdMatch[1] : dmMatch![2]).toLowerCase();
      const dayNum = parseInt(mdMatch ? mdMatch[2] : dmMatch![1], 10);
      const explicitYear = (mdMatch ? mdMatch[3] : dmMatch![3])
        ? parseInt((mdMatch ? mdMatch[3] : dmMatch![3])!, 10)
        : todayParts.year;
      const month1to12 = months[mToken];

      if (month1to12 !== undefined) {
        if (!isValidCalendarDate(explicitYear, month1to12, dayNum)) {
          return {
            isMentioned: true,
            isInvalid: true,
            errorMessage: `${rawToken} is not a valid calendar date. Please provide a valid date.`,
          };
        }
        const pad2 = (n: number) => String(n).padStart(2, '0');
        const targetDateStr = `${explicitYear}-${pad2(month1to12)}-${pad2(dayNum)}`;
        if (targetDateStr < todayStr) {
          return {
            isMentioned: true,
            isInvalid: true,
            errorMessage: `${this.formatDisplayDate(targetDateStr)} is in the past. Today is ${this.formatDisplayDate(todayStr)}. Please choose today or a future date.`,
          };
        }
        return {
          isMentioned: true,
          targetDateStr,
          displayDate: this.formatDisplayDate(targetDateStr),
          isAmbiguous: false,
        };
      }
    }

    // 3. Relative today / tomorrow in business timezone
    if (/\btoday\b/.test(lower)) {
      return {
        isMentioned: true,
        targetDateStr: todayStr,
        displayDate: this.formatDisplayDate(todayStr),
        isAmbiguous: false,
      };
    }
    if (/\btomorrow\b/.test(lower)) {
      const targetDateStr = addDaysToDateStr(todayStr, 1);
      return {
        isMentioned: true,
        targetDateStr,
        displayDate: this.formatDisplayDate(targetDateStr),
        isAmbiguous: false,
      };
    }

    // 4. Bare weekday (e.g. "Thursday")
    return this.resolveDayOfWeek(normalizedUtterance, tz, refDate);
  }

  /**
   * Parse clock time from customer speech (digits, space-separated STT digits, and spoken English words).
   * Rejects ambiguous bare hour/"o'clock" values instead of silently guessing AM vs PM when slots are unknown.
   */
  private static sanitizeUtteranceForTimeParsing(utterance: string): string {
    const dateNormalized = this.normalizeSpokenDateText(utterance);
    const monthNamesPattern =
      'january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec';
    return dateNormalized
      .replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ')
      .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, ' ')
      .replace(/(?:phone|number|cell|mobile|tel|call\s+me\s+at|reach\s+me\s+at)\s*(?:is|to|at|:)?\s*\+?\d[\d\s\-().]*\d/gi, ' ')
      .replace(/(?:\+?\d[\d\s\-().]{6,}\d)/g, ' ')
      .replace(/\$\s*\d+(?:\.\d{1,2})?/g, ' ')
      .replace(/\b(?:[a-z-]+\s+){0,2}(?:dollars?|bucks?|usd)\b/gi, ' ')
      .replace(
        new RegExp(`\\b(?:${monthNamesPattern})\\s+(?:the\\s+)?\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s*\\d{4})?\\b`, 'gi'),
        ' '
      )
      .replace(
        new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:${monthNamesPattern})(?:,?\\s*\\d{4})?\\b`, 'gi'),
        ' '
      )
      .replace(/\b\d+\s*(?:minutes?|mins?|hours?|hrs?|seconds?|secs?|days?|weeks?|months?)\b/gi, ' ')
      .replace(
        /\b(?:zero|oh|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fourty|fifty|sixty)(?:[-\s]+(?:one|two|three|four|five|six|seven|eight|nine))?\s*(?:minutes?|mins?|hours?|hrs?|seconds?|secs?|days?|weeks?|months?)\b/gi,
        ' '
      );
  }

  private static formatHourMinute12(hour24: number, minute: number): {
    hour24: number;
    minute: number;
    hhmm: string;
    displayTime: string;
    minutesFromMidnight: number;
  } {
    const pad = (n: number) => n.toString().padStart(2, '0');
    const hhmm = `${pad(hour24)}:${pad(minute)}`;
    const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
    const period = hour24 >= 12 ? 'PM' : 'AM';
    return {
      hour24,
      minute,
      hhmm,
      displayTime: `${hour12}:${pad(minute)} ${period}`,
      minutesFromMidnight: hour24 * 60 + minute,
    };
  }

  private static parseTimeEndpointToken(fragment: string):
    | {
      kind: 'RESOLVED';
      hour24: number;
      minute: number;
      hhmm: string;
      displayTime: string;
      minutesFromMidnight: number;
      explicitPeriod: 'am' | 'pm' | '24h';
    }
    | {
      kind: 'AMBIGUOUS';
      hour12: number;
      minute: number;
    }
    | { kind: 'NONE' } {
    const text = (fragment || '').trim();
    if (!text) return { kind: 'NONE' };

    const resolvePeriod = (h12: number, m: number, rawCue?: string) => {
      if (!rawCue) return null;
      const normCue = rawCue.toLowerCase().replace(/\./g, '').trim();
      if (normCue === 'am' || normCue.includes('morning')) {
        const h24 = h12 === 12 ? 0 : h12;
        return { kind: 'RESOLVED' as const, ...this.formatHourMinute12(h24, m), explicitPeriod: 'am' as const };
      }
      if (normCue === 'pm' || normCue.includes('afternoon') || normCue.includes('evening') || normCue.includes('night')) {
        const h24 = h12 < 12 ? h12 + 12 : 12;
        return { kind: 'RESOLVED' as const, ...this.formatHourMinute12(h24, m), explicitPeriod: 'pm' as const };
      }
      return null;
    };

    const exact = this.parseRequestedTimeFromSanitized(text);
    if (exact.status === 'RESOLVED') {
      return {
        kind: 'RESOLVED',
        hour24: exact.hour24,
        minute: exact.minute,
        hhmm: exact.hhmm,
        displayTime: exact.displayTime,
        minutesFromMidnight: exact.hour24 * 60 + exact.minute,
        explicitPeriod: exact.hour24 >= 12 ? 'pm' : 'am',
      };
    }
    if (exact.status === 'AMBIGUOUS') {
      return { kind: 'AMBIGUOUS', hour12: exact.hour12, minute: exact.minute };
    }

    const spokenHours: Record<string, number> = {
      one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
      seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
    };
    const bareNumeric = text.match(/^(\d{1,2})(?::([0-5]\d))?(?:\s*(in\s+the\s+(?:morning|afternoon|evening)|at\s+night))?$/i);
    if (bareNumeric) {
      const h = parseInt(bareNumeric[1], 10);
      const m = bareNumeric[2] ? parseInt(bareNumeric[2], 10) : 0;
      if (h >= 13 && h <= 23 && m >= 0 && m <= 59) {
        return { kind: 'RESOLVED', ...this.formatHourMinute12(h, m), explicitPeriod: '24h' };
      }
      if (h === 0 && m >= 0 && m <= 59) {
        return { kind: 'RESOLVED', ...this.formatHourMinute12(0, m), explicitPeriod: '24h' };
      }
      if (h >= 1 && h <= 12 && m >= 0 && m <= 59) {
        const res = resolvePeriod(h, m, bareNumeric[3]);
        if (res) return res;
        return { kind: 'AMBIGUOUS', hour12: h, minute: m };
      }
    }

    const bareWord = text.match(/^(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)$/i);
    if (bareWord) {
      const h = spokenHours[bareWord[1].toLowerCase()];
      if (h) return { kind: 'AMBIGUOUS', hour12: h, minute: 0 };
    }

    return { kind: 'NONE' };
  }

  private static parseAvailabilityTimeRequest(utterance: string):
    | { kind: 'NONE' }
    | {
      kind: 'AMBIGUOUS';
      hour12: number;
      minute: number;
      mode: 'EXACT' | 'AFTER' | 'ON_OR_AFTER' | 'BETWEEN';
      clarificationQuestion: string;
    }
    | {
      kind: 'EXACT';
      hour24: number;
      minute: number;
      hhmm: string;
      displayTime: string;
      minutesFromMidnight: number;
    }
    | {
      kind: 'AFTER';
      startMinutes: number;
      startDisplay: string;
      preferEarliest: boolean;
      rangeDescription: string;
    }
    | {
      kind: 'ON_OR_AFTER';
      startMinutes: number;
      startDisplay: string;
      preferEarliest: boolean;
      rangeDescription: string;
    }
    | {
      kind: 'BETWEEN';
      startMinutes: number;
      endMinutes: number;
      startDisplay: string;
      endDisplay: string;
      preferEarliest: boolean;
      rangeDescription: string;
    }
    | {
      kind: 'INVALID_RANGE';
      errorMessage: string;
    } {
    const sanitized = this.sanitizeUtteranceForTimeParsing(utterance);
    const preferEarliest = /\b(?:earliest|soonest|first\s+available|next\s+available)\b/i.test(sanitized);

    const resolvePeriodFromSibling = (
      hour12: number,
      minute: number,
      siblingPeriod: 'am' | 'pm' | '24h',
      siblingHour24: number,
      isStartEndpoint: boolean
    ) => {
      const makeResolved = (h24: number, m: number) => ({
        kind: 'RESOLVED' as const,
        ...this.formatHourMinute12(h24, m),
        explicitPeriod: (h24 >= 12 ? 'pm' : 'am') as 'am' | 'pm',
      });
      if (siblingPeriod === 'pm' || (siblingPeriod === '24h' && siblingHour24 >= 12)) {
        const siblingH12 = siblingHour24 % 12 === 0 ? 12 : siblingHour24 % 12;
        if (isStartEndpoint) {
          // "between 11 and 2 PM" -> 11 AM to 2 PM; "between 2 and 5 PM" -> 2 PM to 5 PM; "between 12 and 3 PM" -> 12 PM to 3 PM
          const h24 =
            hour12 === 12
              ? 12
              : siblingH12 !== 12 && hour12 <= siblingH12
                ? hour12 + 12
                : hour12;
          return makeResolved(h24, minute);
        }
        const h24 = hour12 < 12 ? hour12 + 12 : 12;
        return makeResolved(h24, minute);
      }
      // sibling is AM
      if (!isStartEndpoint && hour12 < (siblingHour24 === 0 ? 12 : siblingHour24)) {
        // "11 AM to 2" -> 11 AM to 2 PM
        const h24 = hour12 < 12 ? hour12 + 12 : 12;
        return makeResolved(h24, minute);
      }
      const h24 = hour12 === 12 ? 0 : hour12;
      return makeResolved(h24, minute);
    };

    const trailingStopPattern =
      '(?=$|[.,?!;]|\\b(?:on|for|next|tomorrow|today|this|please|works?|would|could|with|available|open|free|slots?)\\b)';

    // 1. Bounded range: "between X and Y", "from X to Y", "X to Y", "X - Y"
    const boundedPatterns: RegExp[] = [
      new RegExp(`\\bbetween\\s+(.+?)\\s+(?:and|to|through|-|–)\\s+(.+?)${trailingStopPattern}`, 'i'),
      new RegExp(`\\bfrom\\s+(.+?)\\s+(?:to|through|until|till|-|–)\\s+(.+?)${trailingStopPattern}`, 'i'),
      /\b(\d{1,2}(?::[0-5]\d)?\s*(?:am|pm|a\.m\.|p\.m\.)?)\s*(?:to|through|-|–)\s*(\d{1,2}(?::[0-5]\d)?\s*(?:am|pm|a\.m\.|p\.m\.))\b/i,
    ];

    for (const pat of boundedPatterns) {
      const m = sanitized.match(pat);
      if (!m) continue;
      const left = this.parseTimeEndpointToken(m[1]);
      const right = this.parseTimeEndpointToken(m[2]);
      if (left.kind === 'NONE' || right.kind === 'NONE') continue;

      let startFmt = left.kind === 'RESOLVED' ? left : null;
      let endFmt = right.kind === 'RESOLVED' ? right : null;

      if (!startFmt && left.kind === 'AMBIGUOUS' && right.kind === 'RESOLVED') {
        startFmt = resolvePeriodFromSibling(left.hour12, left.minute, right.explicitPeriod, right.hour24, true);
      }
      if (!endFmt && right.kind === 'AMBIGUOUS' && startFmt && left.kind === 'RESOLVED') {
        endFmt = resolvePeriodFromSibling(right.hour12, right.minute, left.explicitPeriod, left.hour24, false);
      }

      if (!startFmt && !endFmt) {
        return {
          kind: 'AMBIGUOUS',
          hour12: left.kind === 'AMBIGUOUS' ? left.hour12 : 12,
          minute: left.kind === 'AMBIGUOUS' ? left.minute : 0,
          mode: 'BETWEEN',
          clarificationQuestion: 'Could you clarify AM or PM for that time range?',
        };
      }
      if (startFmt && endFmt) {
        if (startFmt.minutesFromMidnight > endFmt.minutesFromMidnight) {
          return {
            kind: 'INVALID_RANGE',
            errorMessage: `The requested range (${startFmt.displayTime} to ${endFmt.displayTime}) has a start time later than its end time. Please specify a valid start and end time.`,
          };
        }
        return {
          kind: 'BETWEEN',
          startMinutes: startFmt.minutesFromMidnight,
          endMinutes: endFmt.minutesFromMidnight,
          startDisplay: startFmt.displayTime,
          endDisplay: endFmt.displayTime,
          preferEarliest,
          rangeDescription: `between ${startFmt.displayTime} and ${endFmt.displayTime}`,
        };
      }
    }

    // Helper for single-boundary range phrases ("at or after X", "from X onwards", "after X")
    const parseBoundary = (
      regex: RegExp,
      mode: 'ON_OR_AFTER' | 'AFTER'
    ): ReturnType<typeof ModularVoiceService.parseAvailabilityTimeRequest> | null => {
      const match = sanitized.match(regex);
      if (!match) return null;
      const endpoint = this.parseTimeEndpointToken(match[1]);
      if (endpoint.kind === 'NONE') return null;
      if (endpoint.kind === 'AMBIGUOUS') {
        const pad = (n: number) => n.toString().padStart(2, '0');
        const prefix = mode === 'AFTER' ? 'after' : 'from';
        const suffix = mode === 'ON_OR_AFTER' ? ' onwards' : '';
        return {
          kind: 'AMBIGUOUS',
          hour12: endpoint.hour12,
          minute: endpoint.minute,
          mode,
          clarificationQuestion: `Did you mean ${prefix} ${endpoint.hour12}:${pad(endpoint.minute)} AM${suffix} or ${endpoint.hour12}:${pad(endpoint.minute)} PM${suffix}?`,
        };
      }
      return {
        kind: mode,
        startMinutes: endpoint.minutesFromMidnight,
        startDisplay: endpoint.displayTime,
        preferEarliest,
        rangeDescription:
          mode === 'AFTER'
            ? `after ${endpoint.displayTime}`
            : `from ${endpoint.displayTime} onwards`,
      };
    };

    const endpointCore =
      '(?:noon|midday|midnight|(?:half|a\\s+quarter|quarter)\\s+(?:past|to|til|till|of|before)\\s+(?:1[0-2]|0?[1-9]|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?:\\s*(?:am|pm|a\\.m\\.|p\\.m\\.|in\\s+the\\s+(?:morning|afternoon|evening)|at\\s+night))?|\\d{1,2}(?::[0-5]\\d)?(?:\\s*(?:am|pm|a\\.m\\.|p\\.m\\.|o\'?clock|in\\s+the\\s+(?:morning|afternoon|evening)|at\\s+night))?|(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?:[-\\s]+(?:oh|o|zero|twenty|thirty|forty|fourty|fifty|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|one|two|three|four|five|six|seven|eight|nine){1,2}|\\s*o\'?clock)?(?:\\s*(?:am|pm|a\\.m\\.|p\\.m\\.|in\\s+the\\s+(?:morning|afternoon|evening)|at\\s+night))?)';

    // 2. Inclusive "from X onwards", "at or after X", "X onwards", "X or later", "starting at/from X", "from X"
    const inclusivePatterns: RegExp[] = [
      new RegExp(`\\b(?:at\\s+or\\s+after|starting\\s+(?:at|from)|from)\\s+(${endpointCore})(?:\\s+onwards?)?\\b`, 'i'),
      new RegExp(`\\b(${endpointCore})\\s+(?:onwards|or\\s+later|and\\s+later|and\\s+onwards)\\b`, 'i'),
    ];
    for (const pat of inclusivePatterns) {
      const parsed = parseBoundary(pat, 'ON_OR_AFTER');
      if (parsed) return parsed;
    }

    // 3. Strict "after X" / "later than X"
    const strictAfterPatterns: RegExp[] = [
      new RegExp(`\\b(?:after|later\\s+than)\\s+(${endpointCore})\\b`, 'i'),
    ];
    for (const pat of strictAfterPatterns) {
      const parsed = parseBoundary(pat, 'AFTER');
      if (parsed) return parsed;
    }

    // 4. Exact single-time request fallback
    const exact = this.parseRequestedTimeFromSanitized(sanitized);
    if (exact.status === 'RESOLVED') {
      return {
        kind: 'EXACT',
        hour24: exact.hour24,
        minute: exact.minute,
        hhmm: exact.hhmm,
        displayTime: exact.displayTime,
        minutesFromMidnight: exact.hour24 * 60 + exact.minute,
      };
    }
    if (exact.status === 'AMBIGUOUS') {
      return {
        kind: 'AMBIGUOUS',
        hour12: exact.hour12,
        minute: exact.minute,
        mode: 'EXACT',
        clarificationQuestion: exact.clarificationQuestion,
      };
    }

    return { kind: 'NONE' };
  }

  private static filterSlotsByTimeRequest(
    slots: Array<{ startTime: string; endTime?: string; displayTime: string }>,
    range: {
      kind: 'AFTER' | 'ON_OR_AFTER' | 'BETWEEN';
      startMinutes: number;
      endMinutes?: number;
    },
    timeZone: string
  ): Array<{ startTime: string; endTime?: string; displayTime: string }> {
    const tz = normalizeTimezone(timeZone);
    const withMinutes = slots
      .map((slot) => {
        const dt = new Date(slot.startTime);
        if (isNaN(dt.getTime())) return null;
        const lp = getLocalDateParts(dt, tz);
        const mins = lp.hour * 60 + lp.minute;
        return { slot, ms: dt.getTime(), mins };
      })
      .filter((x): x is { slot: { startTime: string; endTime?: string; displayTime: string }; ms: number; mins: number } => x !== null)
      .sort((a, b) => a.ms - b.ms);

    return withMinutes
      .filter(({ mins }) => {
        if (range.kind === 'AFTER') {
          return mins > range.startMinutes;
        }
        if (range.kind === 'ON_OR_AFTER') {
          return mins >= range.startMinutes;
        }
        const endMin = range.endMinutes ?? range.startMinutes;
        return mins >= range.startMinutes && mins <= endMin;
      })
      .map(({ slot }) => slot);
  }

  private static applyTimeRangeResolution(params: {
    slots: Array<{ startTime: string; endTime?: string; displayTime: string }>;
    range: NonNullable<CallBookingState['pendingTimeRange']>;
    bookingState: CallBookingState;
    displayDate: string;
    serviceName?: string;
    timeZone: string;
  }): {
    assistantText: string;
    earliestMatched: boolean;
    preferEarliest: boolean;
  } {
    const { slots, range, bookingState, displayDate, serviceName, timeZone } = params;
    const serviceLabel = serviceName ? ` for ${serviceName}` : '';
    const matching = this.filterSlotsByTimeRequest(slots, range, timeZone);

    bookingState.availableSlots = slots;

    if (matching.length === 0) {
      const outsideAlternatives = slots.slice(0, 3);
      bookingState.presentedSlots = outsideAlternatives;
      bookingState.startTimeIso = undefined;
      bookingState.timeStr = undefined;
      bookingState.requestedTimeHhmm = undefined;
      bookingState.requestedTimeDisplay = undefined;
      bookingState.awaitingSlotSelection = true;
      bookingState.bookingStatus = 'AWAITING_SLOT';
      bookingState.missingField = 'TIME';
      bookingState.awaitingBookingConfirmation = false;
      const offeredText = outsideAlternatives.map((s) => s.displayTime).join(', ');
      return {
        assistantText: `There are no available appointment slots ${range.rangeDescription} on ${displayDate}${serviceLabel}. The only available openings that day fall outside your requested range, at ${offeredText}. Would any of those times work, or would you like to check another date?`,
        earliestMatched: false,
        preferEarliest: range.preferEarliest,
      };
    }

    bookingState.presentedSlots = matching.slice(0, 3);

    if (range.preferEarliest) {
      const earliest = matching[0];
      const pad2 = (n: number) => n.toString().padStart(2, '0');
      const dt = new Date(earliest.startTime);
      if (!isNaN(dt.getTime())) {
        const lp = getLocalDateParts(dt, timeZone);
        bookingState.requestedTimeHhmm = `${pad2(lp.hour)}:${pad2(lp.minute)}`;
      }
      bookingState.requestedTimeDisplay = earliest.displayTime;
      bookingState.startTimeIso = earliest.startTime;
      bookingState.timeStr = earliest.displayTime;
      bookingState.awaitingSlotSelection = false;
      bookingState.bookingStatus = 'AWAITING_DETAILS';
      bookingState.bookingAttempted = true;
      bookingState.awaitingBookingConfirmation = Boolean(
        bookingState.customerName && (bookingState.customerPhone || bookingState.customerEmail)
      );
      const otherMatching = matching.slice(1, 3).map((s) => s.displayTime).join(', ');
      return {
        assistantText: `The earliest available time ${range.rangeDescription} on ${displayDate}${serviceLabel} is ${earliest.displayTime}${otherMatching ? ` (with additional matching openings at ${otherMatching})` : ''}. Would you like me to book ${earliest.displayTime}?`,
        earliestMatched: true,
        preferEarliest: true,
      };
    }

    bookingState.startTimeIso = undefined;
    bookingState.timeStr = undefined;
    bookingState.requestedTimeHhmm = undefined;
    bookingState.requestedTimeDisplay = undefined;
    bookingState.awaitingSlotSelection = true;
    bookingState.bookingStatus = 'AWAITING_SLOT';
    bookingState.missingField = 'TIME';
    bookingState.awaitingBookingConfirmation = false;
    const matchingDisplay = bookingState.presentedSlots.map((s) => s.displayTime).join(', ');
    return {
      assistantText: `Yes, we have openings ${range.rangeDescription} on ${displayDate}${serviceLabel} at ${matchingDisplay}. Which time works best for you?`,
      earliestMatched: false,
      preferEarliest: false,
    };
  }

  private static parseRequestedTime(utterance: string):
    | {
      status: 'RESOLVED';
      hour24: number;
      minute: number;
      hhmm: string;
      displayTime: string;
    }
    | {
      status: 'AMBIGUOUS';
      hour12: number;
      minute: number;
      clarificationQuestion: string;
    }
    | { status: 'NONE' } {
    return this.parseRequestedTimeFromSanitized(this.sanitizeUtteranceForTimeParsing(utterance));
  }

  private static parseRequestedTimeFromSanitized(sanitized: string):
    | {
      status: 'RESOLVED';
      hour24: number;
      minute: number;
      hhmm: string;
      displayTime: string;
    }
    | {
      status: 'AMBIGUOUS';
      hour12: number;
      minute: number;
      clarificationQuestion: string;
    }
    | { status: 'NONE' } {

    const pad = (n: number) => n.toString().padStart(2, '0');
    const buildResolved = (hour24: number, minute: number) => {
      const hhmm = `${pad(hour24)}:${pad(minute)}`;
      const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
      const period = hour24 >= 12 ? 'PM' : 'AM';
      return {
        status: 'RESOLVED' as const,
        hour24,
        minute,
        hhmm,
        displayTime: `${hour12}:${pad(minute)} ${period}`,
      };
    };
    const buildAmbiguous = (hour12: number, minute: number) => ({
      status: 'AMBIGUOUS' as const,
      hour12,
      minute,
      clarificationQuestion: `Did you mean ${hour12}:${pad(minute)} AM or ${hour12}:${pad(minute)} PM?`,
    });
    const resolveWithPeriodCue = (h12: number, m: number, rawCue?: string) => {
      if (!rawCue) return null;
      const normCue = rawCue.toLowerCase().replace(/\./g, '').trim();
      if (normCue === 'am' || normCue.includes('morning')) {
        return buildResolved(h12 === 12 ? 0 : h12, m);
      }
      if (normCue === 'pm' || normCue.includes('afternoon') || normCue.includes('evening') || normCue.includes('night')) {
        return buildResolved(h12 < 12 ? h12 + 12 : 12, m);
      }
      return null;
    };

    const ampmMatch = sanitized.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)\b/i);
    if (ampmMatch) {
      let h = parseInt(ampmMatch[1], 10);
      const m = ampmMatch[2] ? parseInt(ampmMatch[2], 10) : 0;
      const meridiem = ampmMatch[3].toLowerCase().replace(/\./g, '');
      if (h >= 1 && h <= 12 && m >= 0 && m <= 59) {
        if (meridiem === 'pm' && h < 12) h += 12;
        if (meridiem === 'am' && h === 12) h = 0;
        return buildResolved(h, m);
      }
    }

    const spacedDigitsWithPeriod = sanitized.match(
      /\b(1[0-2]|0?[1-9])\s+([0-5]\d)\s*(am|pm|a\.m\.|p\.m\.|in\s+the\s+(?:morning|afternoon|evening)|at\s+night)\b/i
    );
    if (spacedDigitsWithPeriod) {
      const h = parseInt(spacedDigitsWithPeriod[1], 10);
      const m = parseInt(spacedDigitsWithPeriod[2], 10);
      const resolved = resolveWithPeriodCue(h, m, spacedDigitsWithPeriod[3]);
      if (resolved) return resolved;
    }

    const hhmmMatch = sanitized.match(
      /\b([01]?\d|2[0-3]):([0-5]\d)(?:\s+(in\s+the\s+(?:morning|afternoon|evening)|at\s+night))?\b/i
    );
    if (hhmmMatch) {
      const h = parseInt(hhmmMatch[1], 10);
      const m = parseInt(hhmmMatch[2], 10);
      const periodCue = hhmmMatch[3]?.toLowerCase();
      // 00:xx and 13:xx..23:xx are strictly 24-hour unambiguous times
      if (h === 0 || h >= 13) {
        return buildResolved(h, m);
      }
      const resolved = resolveWithPeriodCue(h, m, periodCue);
      if (resolved) return resolved;
      // 1..12 without AM/PM (e.g. "2:30", "02:30") is ambiguous: ask AM/PM clarification
      return buildAmbiguous(h, m);
    }

    const spacedAtDigits = sanitized.match(/\b(?:at|for|around|about)\s+(1[0-2]|0?[1-9])\s+([0-5]\d)\b/i);
    if (spacedAtDigits) {
      const h = parseInt(spacedAtDigits[1], 10);
      const m = parseInt(spacedAtDigits[2], 10);
      return buildAmbiguous(h, m);
    }

    const oclockMatch = sanitized.match(
      /\b(\d{1,2})\s*o'?clock(?:\s+(in\s+the\s+(?:morning|afternoon|evening)|at\s+night))?\b/i
    );
    if (oclockMatch) {
      const h = parseInt(oclockMatch[1], 10);
      const periodCue = oclockMatch[2]?.toLowerCase();
      if (h >= 1 && h <= 12) {
        const resolved = resolveWithPeriodCue(h, 0, periodCue);
        if (resolved) return resolved;
        return buildAmbiguous(h, 0);
      }
    }

    const bareAtHourMatch = sanitized.match(
      /\bat\s+(\d{1,2})(?:\s+(in\s+the\s+(?:morning|afternoon|evening)|at\s+night))?\b(?!\s*:)/i
    );
    if (bareAtHourMatch) {
      const h = parseInt(bareAtHourMatch[1], 10);
      const periodCue = bareAtHourMatch[2]?.toLowerCase();
      if (h >= 1 && h <= 12) {
        const resolved = resolveWithPeriodCue(h, 0, periodCue);
        if (resolved) return resolved;
        return buildAmbiguous(h, 0);
      }
    }

    if (/\b(?:noon|midday)\b/i.test(sanitized)) {
      return buildResolved(12, 0);
    }
    if (/\bmidnight\b/i.test(sanitized)) {
      return buildResolved(0, 0);
    }

    const spokenHours: Record<string, number> = {
      one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
      seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
    };
    const spokenUnits: Record<string, number> = {
      one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
    };
    const spokenTeens: Record<string, number> = {
      ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
      sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
    };
    const spokenTens: Record<string, number> = {
      twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50,
    };
    const parseSpokenHour = (raw: string): number | null => {
      const clean = raw.trim().toLowerCase();
      if (/^\d{1,2}$/.test(clean)) {
        const n = parseInt(clean, 10);
        return n >= 1 && n <= 12 ? n : null;
      }
      return spokenHours[clean] ?? null;
    };
    const parseSpokenMinute = (raw: string): number | null => {
      const tokens = raw.toLowerCase().trim().split(/[\s-]+/).filter(Boolean);
      if (tokens.length === 0) return null;
      if (tokens.length === 2 && (tokens[0] === 'oh' || tokens[0] === 'o' || tokens[0] === 'zero')) {
        return spokenUnits[tokens[1]] ?? null;
      }
      if (tokens.length === 1 && spokenTeens[tokens[0]] !== undefined) {
        return spokenTeens[tokens[0]];
      }
      if (spokenTens[tokens[0]] !== undefined) {
        const base = spokenTens[tokens[0]];
        if (tokens.length === 1) return base;
        if (tokens.length === 2 && spokenUnits[tokens[1]] !== undefined) {
          return base + spokenUnits[tokens[1]];
        }
      }
      return null;
    };

    const hourWordPattern = Object.keys(spokenHours).join('|');
    const hourAnyPattern = `(?:1[0-2]|0?[1-9]|${hourWordPattern})`;
    const unitWordPattern = Object.keys(spokenUnits).join('|');
    const teenWordPattern = Object.keys(spokenTeens).join('|');
    const tenWordPattern = Object.keys(spokenTens).join('|');
    const minuteWordPattern = `(?:(?:oh|o|zero)[-\\s]+(?:${unitWordPattern})|(?:${tenWordPattern})(?:[-\\s]+(?:${unitWordPattern}))?|(?:${teenWordPattern}))`;
    const periodCuePattern = '(?:am|pm|a\\.m\\.|p\\.m\\.|in\\s+the\\s+(?:morning|afternoon|evening)|at\\s+night)';

    const halfPastMatch = sanitized.match(
      new RegExp(`\\bhalf\\s+past\\s+(${hourAnyPattern})(?:\\s*(${periodCuePattern}))?\\b`, 'i')
    );
    if (halfPastMatch) {
      const h = parseSpokenHour(halfPastMatch[1]);
      if (h !== null) {
        const resolved = resolveWithPeriodCue(h, 30, halfPastMatch[2]);
        if (resolved) return resolved;
        return buildAmbiguous(h, 30);
      }
    }

    const quarterPastMatch = sanitized.match(
      new RegExp(`\\b(?:a\\s+)?quarter\\s+past\\s+(${hourAnyPattern})(?:\\s*(${periodCuePattern}))?\\b`, 'i')
    );
    if (quarterPastMatch) {
      const h = parseSpokenHour(quarterPastMatch[1]);
      if (h !== null) {
        const resolved = resolveWithPeriodCue(h, 15, quarterPastMatch[2]);
        if (resolved) return resolved;
        return buildAmbiguous(h, 15);
      }
    }

    const quarterToMatch = sanitized.match(
      new RegExp(`\\b(?:a\\s+)?quarter\\s+(?:to|til|till|of|before)\\s+(${hourAnyPattern})(?:\\s*(${periodCuePattern}))?\\b`, 'i')
    );
    if (quarterToMatch) {
      const targetH = parseSpokenHour(quarterToMatch[1]);
      if (targetH !== null) {
        const prevH = targetH === 1 ? 12 : targetH - 1;
        if (quarterToMatch[2]) {
          const normCue = quarterToMatch[2].toLowerCase().replace(/\./g, '').trim();
          let targetH24 = targetH;
          if (normCue === 'pm' || normCue.includes('afternoon') || normCue.includes('evening') || normCue.includes('night')) {
            targetH24 = targetH < 12 ? targetH + 12 : 12;
          } else {
            targetH24 = targetH === 12 ? 0 : targetH;
          }
          const finalH24 = (targetH24 + 23) % 24;
          return buildResolved(finalH24, 45);
        }
        return buildAmbiguous(prevH, 45);
      }
    }

    // Spoken hour + optional spoken minute with explicit AM/PM or morning/afternoon/evening cue
    const spokenWithPeriod = sanitized.match(
      new RegExp(
        `\\b(${hourWordPattern})(?:[-\\s]+(${minuteWordPattern})|\\s*o'?clock)?\\s*(${periodCuePattern})\\b`,
        'i'
      )
    );
    if (spokenWithPeriod) {
      const h = parseSpokenHour(spokenWithPeriod[1]);
      const m = spokenWithPeriod[2] ? parseSpokenMinute(spokenWithPeriod[2]) : 0;
      if (h !== null && m !== null) {
        const resolved = resolveWithPeriodCue(h, m, spokenWithPeriod[3]);
        if (resolved) return resolved;
      }
    }

    // Spoken "ten o'clock" without AM/PM
    const spokenOclock = sanitized.match(new RegExp(`\\b(${hourWordPattern})\\s*o'?clock\\b`, 'i'));
    if (spokenOclock) {
      const h = parseSpokenHour(spokenOclock[1]);
      if (h !== null) {
        return buildAmbiguous(h, 0);
      }
    }

    // Spoken hour + minute without AM/PM (e.g. "Book me at ten forty", "Ten forty", "Eleven twenty")
    const spokenHourMinute = sanitized.match(
      new RegExp(
        `\\b(${hourWordPattern})[-\\s]+(${minuteWordPattern})\\b(?!\\s*(?:street|st\\.?|avenue|ave\\.?|road|rd\\.?|blvd|boulevard|drive|dr\\.?|lane|ln\\.?|way|suite|ste|dollars?|bucks?|usd|minutes?|mins?|hours?|hrs?|percent))`,
        'i'
      )
    );
    if (spokenHourMinute) {
      const h = parseSpokenHour(spokenHourMinute[1]);
      const m = parseSpokenMinute(spokenHourMinute[2]);
      if (h !== null && m !== null) {
        return buildAmbiguous(h, m);
      }
    }

    // Spoken bare "at ten" / "at two" without minutes or AM/PM
    const spokenAtHour = sanitized.match(
      new RegExp(
        `\\bat\\s+(${hourWordPattern})\\b(?!\\s*(?:${unitWordPattern}|dollars?|bucks?|minutes?|mins?|hours?|percent))`,
        'i'
      )
    );
    if (spokenAtHour) {
      const h = parseSpokenHour(spokenAtHour[1]);
      if (h !== null) {
        return buildAmbiguous(h, 0);
      }
    }

    return { status: 'NONE' };
  }

  private static resolveParsedTimeAgainstSlots(
    parsed: ReturnType<typeof ModularVoiceService.parseRequestedTime>,
    availableSlots: Array<{ startTime: string; endTime?: string; displayTime: string }> | undefined,
    timeZone: string
  ):
    | { status: 'RESOLVED'; hhmm: string; displayTime: string }
    | { status: 'AMBIGUOUS'; hour12: number; minute: number; clarificationQuestion: string }
    | { status: 'UNAVAILABLE_BOTH'; displayLabel: string }
    | { status: 'NONE' } {
    if (parsed.status === 'NONE') return { status: 'NONE' };
    if (parsed.status === 'RESOLVED') {
      return { status: 'RESOLVED', hhmm: parsed.hhmm, displayTime: parsed.displayTime };
    }
    if (!availableSlots || availableSlots.length === 0) {
      return parsed;
    }

    const pad = (n: number) => n.toString().padStart(2, '0');
    const amH = parsed.hour12 === 12 ? 0 : parsed.hour12;
    const pmH = parsed.hour12 < 12 ? parsed.hour12 + 12 : 12;
    const amHhmm = `${pad(amH)}:${pad(parsed.minute)}`;
    const pmHhmm = `${pad(pmH)}:${pad(parsed.minute)}`;
    const amDisplay = `${parsed.hour12}:${pad(parsed.minute)} AM`;
    const pmDisplay = `${parsed.hour12}:${pad(parsed.minute)} PM`;

    const amMatch = this.matchAvailableSlot(availableSlots, { hhmm: amHhmm, displayTime: amDisplay }, timeZone);
    const pmMatch = this.matchAvailableSlot(availableSlots, { hhmm: pmHhmm, displayTime: pmDisplay }, timeZone);

    if (amMatch && !pmMatch) {
      return { status: 'RESOLVED', hhmm: amHhmm, displayTime: amMatch.displayTime || amDisplay };
    }
    if (pmMatch && !amMatch) {
      return { status: 'RESOLVED', hhmm: pmHhmm, displayTime: pmMatch.displayTime || pmDisplay };
    }
    if (amMatch && pmMatch) {
      return parsed;
    }
    return { status: 'UNAVAILABLE_BOTH', displayLabel: `${parsed.hour12}:${pad(parsed.minute)}` };
  }

  private static extractSlotOrdinalIndex(
    utterance: string,
    bookingState: CallBookingState,
    dateMentioned: boolean
  ): number | null {
    if (
      bookingState.awaitingServiceSelection ||
      bookingState.awaitingDate ||
      bookingState.awaitingDateClarification ||
      bookingState.awaitingDstClarification ||
      !bookingState.serviceId
    ) {
      return null;
    }
    const hasOfferedSlots = Boolean(
      bookingState.awaitingSlotSelection || (bookingState.availableSlots && bookingState.availableSlots.length > 0)
    );
    if (!hasOfferedSlots) {
      return null;
    }

    const lower = utterance.toLowerCase().trim();
    if (/\b(service|services|treatment|treatments|offering|offerings)\b/.test(lower)) {
      return null;
    }

    const wordToIndex: Record<string, number> = {
      first: 0, '1st': 0, one: 0, '1': 0, earliest: 0,
      second: 1, '2nd': 1, two: 1, '2': 1,
      third: 2, '3rd': 2, three: 2, '3': 2,
      fourth: 3, '4th': 3, four: 3, '4': 3,
      fifth: 4, '5th': 4, five: 4, '5': 4,
      sixth: 5, '6th': 5, six: 5, '6': 5,
      last: -1, final: -1,
    };

    const explicitSlotOrd = lower.match(
      /\b(?:the\s+|that\s+)?(first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|sixth|6th|last|final|earliest)\s+(?:available\s+)?(?:one|slot|time|opening|option|choice)\b/
    );
    if (explicitSlotOrd) {
      return wordToIndex[explicitSlotOrd[1]] ?? null;
    }

    const explicitSlotNum = lower.match(
      /\b(?:slot|option|choice|time)\s*(?:#|number|no\.?)?\s*(1|2|3|4|5|6|one|two|three|four|five|six)\b/
    );
    if (explicitSlotNum) {
      return wordToIndex[explicitSlotNum[1]] ?? null;
    }

    if (bookingState.awaitingSlotSelection && !dateMentioned) {
      const bareOrd = lower.match(
        /^(?:that\s+|the\s+)?(first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|sixth|6th|last|final)(?:\s+please)?[.!?]*$/
      );
      if (bareOrd) {
        return wordToIndex[bareOrd[1]] ?? null;
      }
      const bareNum = lower.match(
        /^(?:number|no\.?|#)\s*(1|2|3|4|5|6|one|two|three|four|five|six)(?:\s+please)?[.!?]*$/
      );
      if (bareNum) {
        return wordToIndex[bareNum[1]] ?? null;
      }
    }

    return null;
  }

  private static isFlexibleAnySlotRequest(utterance: string): boolean {
    const lower = (utterance || '').toLowerCase().trim();
    if (!lower || /\b(service|services|treatment|treatments|offering|offerings)\b/.test(lower)) {
      return false;
    }
    return /\b(?:(?:book|take|pick|choose|give\s+me)\s+(?:any|either)(?:\s+one)?(?:\s+of\s+(?:them|those|these))?|any(?:\s+one)?\s+of\s+(?:them|those|these)|any\s+(?:available\s+)?(?:slot|time|opening|appointment)|any\s+one\b|whichever(?:\s+(?:one|slot|time|is\s+available|works))?|either(?:\s+one|\s+of\s+(?:them|those|these))?|you\s+(?:can\s+)?(?:pick|choose)|(?:pick|choose)\s+(?:any|one)(?:\s+for\s+me)?|doesn'?t\s+matter|whatever\s+(?:is\s+(?:available|open|free)|works)|first\s+available|next\s+available|earliest\s+(?:slot|time|one|available))\b/i.test(
      lower
    );
  }

  private static matchAvailableSlot(
    slots: Array<{ startTime: string; endTime?: string; displayTime: string }>,
    requestedTime: { hhmm: string; displayTime: string; targetUtcIso?: string },
    timeZone: string
  ): { startTime: string; endTime?: string; displayTime: string } | null {
    if (requestedTime.targetUtcIso) {
      const exactUtc = slots.find((s) => s.startTime === requestedTime.targetUtcIso);
      if (exactUtc) return exactUtc;
    }
    const tz = normalizeTimezone(timeZone);
    const reqNorm = requestedTime.displayTime.toLowerCase().replace(/\s+/g, '');
    const pad = (n: number) => n.toString().padStart(2, '0');

    for (const slot of slots) {
      const slotDisplayNorm = (slot.displayTime || '').toLowerCase().replace(/\s+/g, '');
      const dt = new Date(slot.startTime);
      let slotHhmm = '';
      if (!isNaN(dt.getTime())) {
        const localParts = getLocalDateParts(dt, tz);
        slotHhmm = `${pad(localParts.hour)}:${pad(localParts.minute)}`;
      }
      if (slotHhmm === requestedTime.hhmm || slotDisplayNorm === reqNorm) {
        return slot;
      }
    }
    return null;
  }

  /**
   * Extract customer name strictly without swallowing conversational phrases or service names.
   */
  private static extractCustomerName(
    utterance: string,
    expectingName: boolean,
    availableServiceNames: string[] = []
  ): string | null {
    const cleanedSource = utterance
      .replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ')
      .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, ' ')
      .replace(/(?:\+?\d[\d\s\-\(\)]{6,}\d)/g, ' ');

    const isInvalidNameCandidate = (raw: string): boolean => {
      const norm = raw.toLowerCase().trim();
      if (!norm || norm.length < 2 || !/[a-z]{2,}/i.test(norm)) return true;
      if (norm.split(/\s+/).length > 4) return true;
      if (/\d/.test(norm)) return true;
      if (utterance.includes('?')) return true;
      if (
        /^(yes|yeah|yep|no|nope|ok|okay|sure|cancel|bye|goodbye|hello|hi|hey|thanks|thank you|sorry)$/i.test(
          norm
        )
      ) {
        return true;
      }
      if (
        /\b(urgent|emergency|looking|need|want|help|haircut|hairstyles?|styles?|massage|facial|grooming|consultation|checkup|cleaning|appointment|booking|book|schedule|available|availability|tomorrow|today|monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|may|june|july|august|september|october|november|december|o'clock|morning|afternoon|evening|price|cost|hours|where|what|when|why|who|how|which|can|could|would|should|will|are|is|do|does|did|tell|about|you|your|located|location|address|services?|policy|policies|refund|check|that|there|here|offer|sorry|oh|pardon|excuse|slot|slots|load|loads|free|spot|spots|opening|openings|time|times|date|dates|ok|okay|any|for|me|first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|sixth|6th|last|final|option|choice|number|providing|provide|like|switch|switched|switching|change|changed|changing|instead|swap|other|another|different|treatment|offering|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fourty|fifty|noon|midday|midnight|half|quarter|past|am|pm|them|those|these|either|whichever|earliest|pick|choose)\b/i.test(
          norm
        )
      ) {
        return true;
      }
      const normCompact = this.normalizeServiceTokens(norm).filter((t) => t !== 'and').join('');
      if (
        availableServiceNames.some((s) => {
          const sl = s.trim().toLowerCase();
          const sCompact = this.normalizeServiceTokens(sl).filter((t) => t !== 'and').join('');
          return (
            (sl && (norm === sl || norm.includes(sl) || sl.includes(norm))) ||
            (sCompact && normCompact && (normCompact === sCompact || normCompact.includes(sCompact) || sCompact.includes(normCompact)))
          );
        })
      ) {
        return true;
      }
      return false;
    };

    // Only strict self-identification patterns outside expectingName prompt
    const explicitMatch = cleanedSource.match(
      /(?:my\s+full\s+name\s+is|my\s+name\s+is|name\s+is|under\s+the\s+name)\s+([A-Za-z][A-Za-z'\-]*(?:\s+[A-Za-z][A-Za-z'\-]*){0,2})/i
    );
    if (explicitMatch) {
      const trimmed = explicitMatch[1]
        .replace(/\b(and|my|with|phone|email|number|contact|at|on|for|tomorrow|today|please)\b.*$/i, '')
        .replace(/[,!.]+$/g, '')
        .trim();
      if (!isInvalidNameCandidate(trimmed)) {
        return trimmed;
      }
    }

    if (expectingName) {
      const direct = cleanedSource
        .replace(/^(my name is|my full name is|it's|this is|i'm|name is|i am)\s+/i, '')
        .replace(/\b(and\s+my|my\s+phone|my\s+email|phone\s+is|email\s+is)\b.*$/i, '')
        .replace(/[.,!]/g, '')
        .trim();
      if (!isInvalidNameCandidate(direct)) {
        return direct;
      }
    }
    return null;
  }

  private static extractCustomerContact(utterance: string): { phone?: string; email?: string } {
    const emailMatch = utterance.match(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i);
    const withoutDatesAndEmails = utterance
      .replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ')
      .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, ' ');
    const phoneMatch = withoutDatesAndEmails.match(/(\+?\d[\d\s\-().]{5,}\d)/);

    let phone: string | undefined;
    if (phoneMatch) {
      const phoneCheck = validateAndNormalizePhoneNumber(phoneMatch[1]);
      if (phoneCheck.valid && phoneCheck.value) {
        phone = phoneCheck.value;
      }
    }

    let email: string | undefined;
    if (emailMatch) {
      const emailCheck = validateAndNormalizeEmailAddress(emailMatch[0]);
      if (emailCheck.valid && emailCheck.value) {
        email = emailCheck.value;
      }
    }

    return { email, phone };
  }

  /**
   * Detect explicit attempts to provide or correct email/phone/name and validate strictly
   * before updating session customer context (never silently accepting invalid corrections).
   */
  private static validateExplicitDetailUpdate(
    utterance: string,
    awaitingCustomerContact: boolean,
    awaitingCustomerName: boolean,
    availableServiceNames: string[]
  ): {
    validationError?: string;
    updatedName?: string;
    updatedPhone?: string;
    updatedEmail?: string;
  } {
    const trimmed = (utterance || '').trim();
    if (!trimmed) return {};

    // Check explicit email update intent
    const explicitEmailUpdate = trimmed.match(
      /(?:(?:my|new|updated|correct)\s+)?(?:e-?mail(?:\s+address)?)\s+(?:is|to|:)\s+([^\s,;]+@[^\s,;]*|[^\s,;]+)/i
    );
    if (explicitEmailUpdate || (awaitingCustomerContact && trimmed.includes('@'))) {
      const candidateEmail = (explicitEmailUpdate ? explicitEmailUpdate[1] : trimmed)
        .replace(/[.,!?]+$/, '')
        .trim();
      const check = validateAndNormalizeEmailAddress(candidateEmail);
      if (!check.valid || !check.value) {
        return {
          validationError: check.error || 'That email address does not look valid. Please share a valid email address.',
        };
      }
    }

    // Check explicit phone update intent
    const explicitPhoneUpdate = trimmed.match(
      /(?:(?:my|new|updated|correct)\s+)?(?:phone(?:\s+number)?|mobile(?:\s+number)?|cell(?:\s+number)?|number)\s+(?:is|to|:)\s+([+\d\s\-().]+)/i
    );
    if (explicitPhoneUpdate) {
      const candidatePhone = explicitPhoneUpdate[1].trim();
      const check = validateAndNormalizePhoneNumber(candidatePhone);
      if (!check.valid || !check.value) {
        return {
          validationError:
            check.error || 'That phone number does not look valid. Please provide a 7 to 15 digit phone number.',
        };
      }
    } else if (
      awaitingCustomerContact &&
      !trimmed.includes('@') &&
      /\d/.test(trimmed) &&
      !/\b(am|pm|a\.m\.|p\.m\.|o'?clock)\b/i.test(trimmed) &&
      !/\d{1,2}:\d{2}/.test(trimmed)
    ) {
      const check = validateAndNormalizePhoneNumber(trimmed);
      if (!check.valid || !check.value) {
        return {
          validationError:
            check.error || 'Please provide a valid phone number (7 to 15 digits) or email address.',
        };
      }
    }

    // Check explicit name update intent
    const explicitNameUpdate = trimmed.match(
      /(?:change|update|correct)\s+(?:my\s+)?name\s+(?:to|is)\s+([^\.,!?]+)/i
    );
    if (explicitNameUpdate) {
      const candidateName = explicitNameUpdate[1].trim();
      const nameCheck = validateAndNormalizeCustomerName(candidateName);
      if (!nameCheck.valid || !nameCheck.value) {
        return {
          validationError: nameCheck.error || 'Please provide a valid full name without numbers.',
        };
      }
      return { updatedName: nameCheck.value };
    }

    const contact = this.extractCustomerContact(trimmed);
    const name = this.extractCustomerName(trimmed, awaitingCustomerName, availableServiceNames);

    if (awaitingCustomerName && !name && !contact.phone && !contact.email && /\d/.test(trimmed)) {
      const nameCheck = validateAndNormalizeCustomerName(trimmed);
      if (!nameCheck.valid) {
        return {
          validationError: nameCheck.error || 'Please state your full name without numbers.',
        };
      }
    }

    return {
      updatedName: name || undefined,
      updatedPhone: contact.phone,
      updatedEmail: contact.email,
    };
  }

  private static isExplicitBookingConfirmationPhrase(utterance: string): boolean {
    const lower = (utterance || '').toLowerCase().trim();
    if (!lower) return false;
    if (/\b(no|nope|don'?t|do not|not now|not yet|wait|cancel|change|different|another|instead)\b/i.test(lower)) {
      return false;
    }
    if (lower.includes('?')) return false;
    return /\b(yes|yeah|yep|yup|sure|confirm|confirmed|please confirm|book it|book that|book now|go ahead|please do|sounds good|that works|lock it in|perfect|ok|okay|do it)\b/i.test(
      lower
    );
  }

  private static isExplicitBookingDeclinePhrase(utterance: string): boolean {
    const lower = (utterance || '').toLowerCase().trim();
    if (!lower) return false;
    return /^(no|nope|not yet|don'?t book|do not book|wait|cancel)\b/i.test(lower);
  }

  private static isBookingStatusQuery(lower: string): boolean {
    if (!lower) return false;
    if (this.isExplicitAdditionalBookingRequest(lower)) return false;
    return (
      /\b(?:is|was|has|did)\s+(?:my\s+|the\s+|our\s+)?(?:appointment|booking|reservation|slot)\s+(?:already\s+|actually\s+|successfully\s+|now\s+)?(?:been\s+)?(?:booked|confirmed|scheduled|created|completed|saved|made|set|done)\b/i.test(
        lower
      ) ||
      /\b(?:tell\s+me|let\s+me\s+know|check|confirm|verify)\s+(?:if|whether)\s+(?:my\s+|the\s+|our\s+)?(?:appointment|booking|reservation)\s+(?:is|was|has\s+been)\s+(?:booked|confirmed|scheduled|made|set)\b/i.test(
        lower
      ) ||
      /\b(?:am\s+i|are\s+we)\s+(?:actually\s+|now\s+|successfully\s+)?(?:booked|confirmed|scheduled|all\s+set)\b/i.test(
        lower
      ) ||
      /\bdid\s+(?:you|it|that)\s+(?:actually\s+)?(?:book|confirm|schedule|go\s+through)\b/i.test(lower) ||
      /\b(?:what|which)\s+(?:service|time|date|day)\s+(?:did\s+i|have\s+i|was\s+i|is\s+(?:my|the))\s*(?:book|booked|confirm|confirmed|schedule|scheduled|appointment)\b/i.test(
        lower
      ) ||
      /\b(?:what\s+time|what\s+date|what\s+day|which\s+day|what\s+service)\s+(?:is|was)\s+(?:my|the)\s+(?:appointment|booking|reservation)\b/i.test(
        lower
      ) ||
      /\b(?:repeat|remind\s+me(?:\s+of)?|tell\s+me|what\s+are)\s+(?:my\s+)?(?:appointment|booking|confirmation)\s+details\b/i.test(
        lower
      ) ||
      /\b(?:my\s+)?(?:booking|appointment|confirmation)\s+status\b/i.test(lower)
    );
  }

  private static isExplicitAdditionalBookingRequest(lower: string): boolean {
    if (!lower) return false;
    return (
      /\b(?:book|schedule|make|add|reserve)\s+(?:another|a\s+second|one\s+more|a\s+new|an\s+additional|a\s+different)\s+(?:appointment|booking|reservation|service|slot|time)\b/i.test(
        lower
      ) ||
      /\b(?:another|a\s+second|one\s+more|an\s+additional)\s+(?:appointment|booking)\b/i.test(lower)
    );
  }

  private static formatTime24To12(timeStr: string): string {
    const match = (timeStr || '').match(/^(\d{1,2}):(\d{2})$/);
    if (!match) return timeStr;
    const h24 = parseInt(match[1], 10);
    const m = match[2];
    const period = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    return `${h12}:${m} ${period}`;
  }

  private static formatBusinessHours(rawHours: any): string | null {
    if (!rawHours) return null;
    let parsed: any[] = [];
    try {
      parsed = typeof rawHours === 'string' ? JSON.parse(rawHours) : rawHours;
    } catch {
      return null;
    }
    if (!Array.isArray(parsed) || parsed.length === 0) return null;

    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const lines = parsed
      .map((entry: any) => {
        const dayLabel =
          typeof entry.dayOfWeek === 'number'
            ? dayNames[entry.dayOfWeek]
            : entry.day
              ? entry.day.charAt(0).toUpperCase() + entry.day.slice(1).toLowerCase()
              : null;
        if (!dayLabel) return null;
        if (entry.isClosed === true || entry.isOpen === false) {
          return `${dayLabel}: Closed`;
        }
        if (entry.openTime && entry.closeTime) {
          return `${dayLabel}: ${this.formatTime24To12(entry.openTime)} to ${this.formatTime24To12(entry.closeTime)}`;
        }
        return null;
      })
      .filter((x): x is string => Boolean(x));

    return lines.length > 0 ? lines.join('; ') : null;
  }

  private static isUnofferedServiceQuery(
    lowerUtterance: string,
    availableServiceNames: string[],
    servicesListText: string,
    knowledgeContext: string,
    businessType: string
  ): boolean {
    const catalogCombined = `${servicesListText}\n${knowledgeContext}`.toLowerCase();
    const matchedConfiguredService = availableServiceNames.some((s) =>
      lowerUtterance.includes(s.toLowerCase())
    );
    if (matchedConfiguredService) {
      return false;
    }

    const spaTermMatch = lowerUtterance.match(/\b(spa|massage|facial)\b/);
    if (spaTermMatch) {
      const requestedCategory = spaTermMatch[1];
      const hasCategoryInTenantData =
        catalogCombined.includes(requestedCategory) ||
        (requestedCategory === 'spa' &&
          (catalogCombined.includes('massage') || catalogCombined.includes('facial')));
      if (!hasCategoryInTenantData) {
        return true;
      }
    }

    if (/\bhaircut\b/.test(lowerUtterance)) {
      const hasHaircutInTenantData = catalogCombined.includes('haircut');
      if (!hasHaircutInTenantData && (businessType.includes('clinic') || businessType.includes('dental'))) {
        return true;
      }
    }

    return false;
  }

  private static validateSelectedServiceInCatalog(params: {
    serviceName?: string;
    serviceId?: string;
    serviceIdByName: Map<string, string>;
    activeServiceById: Map<string, { id: string; name: string; durationMinutes?: number; price?: number }>;
    ambiguousServiceNames?: Set<string>;
  }):
    | { valid: true; serviceId: string; serviceName: string; durationMinutes?: number; price?: number }
    | { valid: false; reason: 'NO_SERVICE_SELECTED' | 'MISSING_PERSISTED_ID' | 'INVALID_OR_MISMATCHED_ID' | 'AMBIGUOUS_SERVICE_MATCH' } {
    const cleanName = typeof params.serviceName === 'string' ? params.serviceName.trim() : '';
    const cleanId = typeof params.serviceId === 'string' ? params.serviceId.trim() : '';
    if (!cleanName) {
      return { valid: false, reason: cleanId ? 'INVALID_OR_MISMATCHED_ID' : 'NO_SERVICE_SELECTED' };
    }
    if (params.ambiguousServiceNames?.has(cleanName.toLowerCase())) {
      return { valid: false, reason: 'AMBIGUOUS_SERVICE_MATCH' };
    }
    if (!cleanId) {
      return { valid: false, reason: 'MISSING_PERSISTED_ID' };
    }
    if (!isGenuineServiceId(cleanId)) {
      return { valid: false, reason: 'INVALID_OR_MISMATCHED_ID' };
    }
    const activeRecord = params.activeServiceById.get(cleanId);
    const expectedId = params.serviceIdByName.get(cleanName.toLowerCase());
    if (
      !activeRecord ||
      activeRecord.name.trim().toLowerCase() !== cleanName.toLowerCase() ||
      expectedId !== cleanId
    ) {
      return { valid: false, reason: 'INVALID_OR_MISMATCHED_ID' };
    }
    return {
      valid: true,
      serviceId: activeRecord.id,
      serviceName: activeRecord.name,
      durationMinutes: activeRecord.durationMinutes,
      price: activeRecord.price,
    };
  }

  private static singularizeServiceToken(token: string): string {
    const t = token.toLowerCase().trim();
    if (t.length <= 3) return t;
    if (t.endsWith('ies') && t.length > 4) return `${t.slice(0, -3)}y`;
    if (/(ss|us|is|ous)$/.test(t)) return t;
    if (/(sses|ches|shes|xes|zes)$/.test(t) && t.length > 4) return t.slice(0, -2);
    if (t.endsWith('s')) return t.slice(0, -1);
    return t;
  }

  private static normalizeServiceTokens(text: string): string[] {
    if (!text) return [];
    return text
      .toLowerCase()
      .replace(/['’]s\b/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((t) => this.singularizeServiceToken(t));
  }

  private static extractServicePhraseTokens(utterance: string): string[] {
    const cleaned = utterance
      .toLowerCase()
      .replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ')
      .replace(/\b\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)\b/gi, ' ');
    const fillerWords = new Set([
      'i', 'id', 'im', 'we', 'you', 'your', 'my', 'me', 'us', 'our', 'it', 'its', 'that', 'this', 'those', 'these',
      'a', 'an', 'the', 'and', 'or', 'of', 'for', 'to', 'in', 'on', 'at', 'with', 'from', 'by', 'as', 'is', 'are',
      'am', 'was', 'were', 'be', 'do', 'does', 'did', 'can', 'could', 'would', 'will', 'should', 'may', 'might',
      'want', 'like', 'need', 'prefer', 'choose', 'pick', 'take', 'get', 'have', 'make', 'go', 'looking', 'book',
      'schedule', 'reserve', 'check', 'see', 'find', 'tell', 'know', 'ask', 'about', 'what', 'which', 'how', 'much',
      'does', 'cost', 'price', 'pricing', 'duration', 'long', 'appointment', 'slot', 'opening', 'open', 'free',
      'available', 'availability', 'service', 'option', 'choice', 'item', 'one', 'provide', 'providing', 'offer',
      'offering', 'please', 'thanks', 'thank', 'hello', 'hi', 'hey', 'luna', 'yes', 'yeah', 'sure', 'okay', 'ok',
      'today', 'tomorrow', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
      'january', 'february', 'march', 'april', 'june', 'july', 'august', 'september', 'october', 'november', 'december',
      'morning', 'afternoon', 'evening', 'night', 'first', '1st', 'second', '2nd', 'third', '3rd', 'fourth', '4th',
      'fifth', '5th', 'sixth', '6th', 'last', 'final', 'number', 'no',
      'actually', 'switch', 'switched', 'switching', 'change', 'changed', 'changing', 'instead', 'rather',
      'swap', 'replace', 'move', 'update', 'back', 'nevermind', 'never', 'mind', 'sorry', 'oh', 'wait', 'hmm',
      'else', 'different', 'another', 'well', 'maybe', 'treatment',
    ]);
    return this.normalizeServiceTokens(cleaned).filter((t) => !fillerWords.has(t));
  }

  private static extractCatalogOrdinalIndex(
    utterance: string,
    bookingState: CallBookingState,
    dateMentioned: boolean
  ): number | null {
    if (bookingState.awaitingDstClarification || bookingState.awaitingDate || bookingState.awaitingDateClarification) {
      return null;
    }

    const lower = utterance.toLowerCase().trim();
    const wordToIndex: Record<string, number> = {
      first: 0, '1st': 0, one: 0, '1': 0,
      second: 1, '2nd': 1, two: 1, '2': 1,
      third: 2, '3rd': 2, three: 2, '3': 2,
      fourth: 3, '4th': 3, four: 3, '4': 3,
      fifth: 4, '5th': 4, five: 4, '5': 4,
      sixth: 5, '6th': 5, six: 5, '6': 5,
      last: -1, final: -1,
    };

    const explicitServiceOrd = lower.match(
      /\b(?:the\s+)?(first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|sixth|6th|last|final)\s+(?:one\s+)?(?:service|treatment|offering)\b/
    );
    if (explicitServiceOrd) {
      return wordToIndex[explicitServiceOrd[1]] ?? null;
    }
    const explicitServiceNum = lower.match(
      /\bservice\s*(?:#|number|no\.?)?\s*(1|2|3|4|5|6|one|two|three|four|five|six)\b/
    );
    if (explicitServiceNum) {
      return wordToIndex[explicitServiceNum[1]] ?? null;
    }

    const choosingSlot = Boolean(bookingState.awaitingSlotSelection && bookingState.serviceId);
    if (!choosingSlot) {
      const optionOrd = lower.match(
        /\b(?:the\s+)?(first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|sixth|6th|last|final)\s+(?:option|choice|item|one)\b/
      );
      if (optionOrd) {
        return wordToIndex[optionOrd[1]] ?? null;
      }
      const optionNum = lower.match(
        /\b(?:option|choice)\s*(?:#|number|no\.?)?\s*(1|2|3|4|5|6|one|two|three|four|five|six)\b/
      );
      if (optionNum) {
        return wordToIndex[optionNum[1]] ?? null;
      }

      if ((bookingState.awaitingServiceSelection || bookingState.missingField === 'SERVICE') && !dateMentioned) {
        const bareOrd = lower.match(
          /^(?:the\s+)?(first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|sixth|6th|last|final)(?:\s+please)?[.!?]*$/
        );
        if (bareOrd) {
          return wordToIndex[bareOrd[1]] ?? null;
        }
        const bareNum = lower.match(/^(?:number|no\.?|#)\s*(1|2|3|4|5|6|one|two|three|four|five|six)(?:\s+please)?[.!?]*$/);
        if (bareNum) {
          return wordToIndex[bareNum[1]] ?? null;
        }
      }
    }

    return null;
  }

  private static tokensMatchCandidatePhrase(phraseTokens: string[], candidateTokens: string[]): boolean {
    if (phraseTokens.length === 0 || candidateTokens.length === 0) return false;
    const candidateCompact = candidateTokens.join('');
    let matchedTokenWeight = 0;
    for (const pt of phraseTokens) {
      if (candidateTokens.includes(pt)) {
        matchedTokenWeight += 1;
        continue;
      }
      let joinedMatch = false;
      for (let i = 0; i < candidateTokens.length && !joinedMatch; i++) {
        let combined = candidateTokens[i];
        for (let j = i + 1; j < candidateTokens.length; j++) {
          combined += candidateTokens[j];
          if (combined === pt) {
            joinedMatch = true;
            matchedTokenWeight += j - i + 1;
            break;
          }
        }
      }
      if (!joinedMatch) {
        return false;
      }
    }
    const phraseCompact = phraseTokens.join('');
    return candidateCompact.includes(phraseCompact) || matchedTokenWeight >= 1;
  }

  private static resolveTurnServiceSelection(params: {
    utterance: string;
    rawServices: Array<{ id?: string; name?: string; title?: string; description?: string; category?: string }>;
    availableServiceNames: string[];
    bookingState: CallBookingState;
    dateMentioned: boolean;
  }): {
    matchedService?: string;
    ambiguous: boolean;
    candidates: string[];
    outOfRangeOrdinal?: number;
    unavailablePresentedService?: string;
  } {
    const lower = params.utterance.toLowerCase();
    const uTokens = this.normalizeServiceTokens(params.utterance).filter((t) => t !== 'and');

    // Stage 1: Exact substring OR normalized token-aligned compact match (spaces/hyphens/plurals/compounds)
    const textMatchedNames: string[] = [];
    for (const name of params.availableServiceNames) {
      const exactHit = lower.includes(name.toLowerCase());
      let compactHit = false;
      const svcTokens = this.normalizeServiceTokens(name).filter((t) => t !== 'and');
      const svcCompact = svcTokens.join('');
      if (svcCompact.length >= 2) {
        for (let i = 0; i < uTokens.length && !compactHit; i++) {
          let joined = '';
          for (let j = i; j < uTokens.length; j++) {
            joined += uTokens[j];
            if (joined === svcCompact) {
              compactHit = true;
              break;
            }
            if (joined.length > svcCompact.length) break;
          }
        }
      }
      if (exactHit || compactHit) {
        textMatchedNames.push(name);
      }
    }

    const uniqueTextMatches: string[] = [];
    const seenTextLower = new Set<string>();
    for (const s of [...textMatchedNames].sort((a, b) => b.length - a.length)) {
      const lk = s.toLowerCase();
      if (!seenTextLower.has(lk)) {
        seenTextLower.add(lk);
        uniqueTextMatches.push(s);
      }
    }
    const independentTextMatches = uniqueTextMatches.filter((s) => {
      const sCompact = this.normalizeServiceTokens(s).filter((t) => t !== 'and').join('');
      return !uniqueTextMatches.some((longer) => {
        if (longer.length <= s.length || longer.toLowerCase() === s.toLowerCase()) return false;
        const lCompact = this.normalizeServiceTokens(longer).filter((t) => t !== 'and').join('');
        return (
          longer.toLowerCase().includes(s.toLowerCase()) ||
          (sCompact.length > 0 && lCompact.length > sCompact.length && lCompact.includes(sCompact))
        );
      });
    });

    // Stage 2: Catalog ordinal selection preserving exact previously presented slot indices
    const activeByLower = new Map<string, string>();
    for (const n of params.availableServiceNames) {
      if (!activeByLower.has(n.toLowerCase())) {
        activeByLower.set(n.toLowerCase(), n);
      }
    }
    const rawPresentedOrder = params.bookingState.presentedServiceOrder || [];
    const orderedCatalog = rawPresentedOrder.length > 0 ? rawPresentedOrder : params.availableServiceNames;
    const rawOrdinal = this.extractCatalogOrdinalIndex(params.utterance, params.bookingState, params.dateMentioned);
    let ordinalMatchName: string | undefined;
    let outOfRangeOrdinal: number | undefined;
    let unavailablePresentedService: string | undefined;
    if (rawOrdinal !== null && orderedCatalog.length > 0) {
      const resolvedIdx = rawOrdinal === -1 ? orderedCatalog.length - 1 : rawOrdinal;
      if (resolvedIdx >= 0 && resolvedIdx < orderedCatalog.length) {
        const targetPresented = orderedCatalog[resolvedIdx];
        const activeCanonical = activeByLower.get(targetPresented.toLowerCase());
        if (activeCanonical) {
          ordinalMatchName = activeCanonical;
        } else {
          unavailablePresentedService = targetPresented;
        }
      } else {
        outOfRangeOrdinal = rawOrdinal + 1;
      }
    }

    const combinedMatches: string[] = [...independentTextMatches];
    if (ordinalMatchName && !combinedMatches.some((m) => m.toLowerCase() === ordinalMatchName!.toLowerCase())) {
      combinedMatches.push(ordinalMatchName);
    }

    if (combinedMatches.length === 1) {
      return { matchedService: combinedMatches[0], ambiguous: false, candidates: combinedMatches };
    }
    if (combinedMatches.length > 1) {
      return { matchedService: undefined, ambiguous: true, candidates: combinedMatches };
    }
    if (unavailablePresentedService) {
      return {
        matchedService: undefined,
        ambiguous: false,
        candidates: [],
        unavailablePresentedService,
      };
    }
    if (outOfRangeOrdinal !== undefined) {
      return { matchedService: undefined, ambiguous: false, candidates: [], outOfRangeOrdinal };
    }

    // Explicit "the other service / the other one" switch cue when a service is already selected
    const wantsOtherService =
      Boolean(params.bookingState.serviceName) &&
      /\b(?:the\s+other\s+(?:service|one|option)|(?:another|a\s+different|other)\s+(?:service|option)|switch\s+(?:to\s+)?(?:the\s+)?other)\b/i.test(
        lower
      );
    if (wantsOtherService && params.bookingState.serviceName) {
      const currentLower = params.bookingState.serviceName.toLowerCase();
      const otherActiveServices = params.availableServiceNames.filter((n) => n.toLowerCase() !== currentLower);
      if (otherActiveServices.length === 1) {
        return { matchedService: otherActiveServices[0], ambiguous: false, candidates: otherActiveServices };
      }
      if (otherActiveServices.length > 1) {
        return { matchedService: undefined, ambiguous: true, candidates: otherActiveServices };
      }
    }

    const phraseTokens = this.extractServicePhraseTokens(params.utterance);
    if (phraseTokens.length === 0) {
      return { matchedService: undefined, ambiguous: false, candidates: [] };
    }

    // Stage 3: Supporting catalog metadata (description or category must explicitly support requested terms)
    const metadataMatches: string[] = [];
    for (const srv of params.rawServices) {
      const sName = String(srv?.name || srv?.title || '').trim();
      if (!sName) continue;
      const metaText = `${srv?.description || ''} ${srv?.category || ''}`.trim();
      if (!metaText) continue;
      const metaTokens = this.normalizeServiceTokens(metaText).filter((t) => t !== 'and');
      const combinedTokens = [
        ...this.normalizeServiceTokens(sName).filter((t) => t !== 'and'),
        ...metaTokens,
      ];
      const touchesMeta = phraseTokens.some((pt) => this.tokensMatchCandidatePhrase([pt], metaTokens));
      if (touchesMeta && this.tokensMatchCandidatePhrase(phraseTokens, combinedTokens)) {
        if (!metadataMatches.some((m) => m.toLowerCase() === sName.toLowerCase())) {
          metadataMatches.push(sName);
        }
      }
    }
    if (metadataMatches.length === 1) {
      return { matchedService: metadataMatches[0], ambiguous: false, candidates: metadataMatches };
    }
    if (metadataMatches.length > 1) {
      return { matchedService: undefined, ambiguous: true, candidates: metadataMatches };
    }

    // Stage 4: Distinctive unambiguous partial subset match (rejects unsupported modifiers like "Simple haircut")
    const phraseCompactLen = phraseTokens.join('').length;
    const allowSingleTokenAnswer = Boolean(params.bookingState.awaitingServiceSelection && phraseCompactLen >= 4);
    if (phraseTokens.length >= 2 || phraseCompactLen >= 5 || allowSingleTokenAnswer) {
      const partialMatches: string[] = [];
      for (const name of params.availableServiceNames) {
        const svcTokens = this.normalizeServiceTokens(name).filter((t) => t !== 'and');
        if (this.tokensMatchCandidatePhrase(phraseTokens, svcTokens)) {
          let matchedSvcTokenCount = 0;
          for (const st of svcTokens) {
            if (phraseTokens.includes(st)) {
              matchedSvcTokenCount += 1;
            }
          }
          for (const pt of phraseTokens) {
            for (let i = 0; i < svcTokens.length; i++) {
              let jStr = svcTokens[i];
              for (let j = i + 1; j < svcTokens.length; j++) {
                jStr += svcTokens[j];
                if (jStr === pt) {
                  matchedSvcTokenCount += j - i + 1;
                }
              }
            }
          }
          if (matchedSvcTokenCount >= 2 || allowSingleTokenAnswer) {
            if (!partialMatches.some((m) => m.toLowerCase() === name.toLowerCase())) {
              partialMatches.push(name);
            }
          }
        }
      }
      if (partialMatches.length === 1) {
        return { matchedService: partialMatches[0], ambiguous: false, candidates: partialMatches };
      }
      if (partialMatches.length > 1) {
        return { matchedService: undefined, ambiguous: true, candidates: partialMatches };
      }
    }

    return { matchedService: undefined, ambiguous: false, candidates: [] };
  }

  private static buildMissingServicePrompt(params: {
    mode: 'AVAILABILITY' | 'BOOKING';
    bookingState: CallBookingState;
    availableServiceNames: string[];
    retainedDateLabel?: string;
    outOfRangeOrdinal?: number;
  }): string {
    const { mode, bookingState, availableServiceNames, retainedDateLabel, outOfRangeOrdinal } = params;
    const alreadyAskedService =
      bookingState.lastPromptKey === 'AVAIL_MISSING_SERVICE' ||
      bookingState.lastPromptKey === 'BOOK_MISSING_SERVICE';
    const prevCount = alreadyAskedService ? bookingState.clarificationCount || 1 : 0;
    const nextPromptKey = mode === 'AVAILABILITY' ? 'AVAIL_MISSING_SERVICE' : 'BOOK_MISSING_SERVICE';

    bookingState.lastPromptKey = nextPromptKey;
    bookingState.clarificationCount = prevCount + 1;
    const spokenChoices = availableServiceNames.slice(0, 4);

    if (outOfRangeOrdinal !== undefined && availableServiceNames.length > 0) {
      if (prevCount >= 1 && bookingState.serviceCatalogOfferedInClarification) {
        const rangeHint = availableServiceNames.length === 1 ? 'the first option' : `between 1 and ${Math.min(availableServiceNames.length, spokenChoices.length)}`;
        return `We only have ${availableServiceNames.length} listed service${availableServiceNames.length === 1 ? '' : 's'} — please choose ${rangeHint}${retainedDateLabel ? ` for ${retainedDateLabel}` : ''}.`;
      }
      bookingState.presentedServiceOrder = spokenChoices;
      bookingState.serviceCatalogOfferedInClarification = true;
      return `We currently list ${availableServiceNames.length} service${availableServiceNames.length === 1 ? '' : 's'}: ${spokenChoices.join(', ')}. Which service would you like${retainedDateLabel ? ` for ${retainedDateLabel}` : ''}?`;
    }

    if (prevCount === 0) {
      if (mode === 'AVAILABILITY') {
        return retainedDateLabel
          ? `Which service would you like to book? I have noted ${retainedDateLabel}, and I can check available times once I know the service.`
          : `Which service would you like to book? I can check available times once I know the service.`;
      }
      if (retainedDateLabel && spokenChoices.length > 0) {
        if (!bookingState.serviceCatalogOfferedInClarification) {
          bookingState.presentedServiceOrder = spokenChoices;
          bookingState.serviceCatalogOfferedInClarification = true;
          return `Which service would you like to book for ${retainedDateLabel}? We offer ${spokenChoices.join(', ')}.`;
        }
        return `I have noted ${retainedDateLabel} — which service from our list would you like to book?`;
      }
      return `Which service would you like to book?`;
    }

    if (prevCount === 1) {
      if (!bookingState.serviceCatalogOfferedInClarification && spokenChoices.length > 0) {
        bookingState.presentedServiceOrder = spokenChoices;
        bookingState.serviceCatalogOfferedInClarification = true;
        const catalogChoices = spokenChoices.join(', ');
        if (mode === 'AVAILABILITY') {
          return `Once you let me know which service you want${retainedDateLabel ? ` for ${retainedDateLabel}` : ''} — such as ${catalogChoices} — I can check our open appointment slots for you.`;
        }
        return `Which of our services would you like to book${retainedDateLabel ? ` for ${retainedDateLabel}` : ''}? We offer ${catalogChoices}.`;
      }
      return `Which service from our list would you like${retainedDateLabel ? ` for ${retainedDateLabel}` : ''}? You can say the service name or its number.`;
    }

    if (prevCount === 2) {
      return `Please let me know which service you would like${retainedDateLabel ? ` for ${retainedDateLabel}` : ''} by saying its exact name or position (for example, first or second), or ask a general question instead.`;
    }
    return `I could not match a listed service from that request${retainedDateLabel ? ` for ${retainedDateLabel}` : ''}. Please give the exact service name from our list or reach out to our team directly for custom requests.`;
  }

  private static async fetchVerifiedAvailability(params: {
    callId: string;
    organizationId: string;
    dateStr: string;
    serviceId?: string;
    serviceName?: string;
    staffId?: string;
    durationMinutes?: number;
  }): Promise<{
    ok: boolean;
    hasAvailableSlots: boolean;
    slots: Array<{ startTime: string; endTime?: string; displayTime: string }>;
    raw?: any;
    error?: string;
  }> {
    if (!params.serviceName || !isGenuineServiceId(params.serviceId) || !isValidDateStr(params.dateStr)) {
      return {
        ok: false,
        hasAvailableSlots: false,
        slots: [],
        error: 'A genuine persisted service ID, matching service name, and valid date are required before checking availability.',
      };
    }

    const cleanServiceId = params.serviceId.trim();
    const cleanServiceName = params.serviceName.trim();

    try {
      const availRes = await VoiceService.executeVoiceTool({
        callId: params.callId,
        toolName: 'check_calendar_availability',
        args: {
          date: params.dateStr,
          serviceId: cleanServiceId,
          serviceName: cleanServiceName,
          staffId: params.staffId,
          durationMinutes: params.durationMinutes,
          includeAllSlots: true,
        },
        organizationId: params.organizationId,
      });

      if (!availRes || availRes.error || availRes.success === false) {
        return {
          ok: false,
          hasAvailableSlots: false,
          slots: [],
          raw: availRes,
          error: availRes?.error || 'Calendar availability cannot currently be verified.',
        };
      }

      if (availRes.serviceId !== undefined && String(availRes.serviceId).trim() !== cleanServiceId) {
        return {
          ok: false,
          hasAvailableSlots: false,
          slots: [],
          raw: availRes,
          error: 'Service ID validation mismatch during calendar availability check.',
        };
      }

      const slots = Array.isArray(availRes.slots) ? availRes.slots : [];
      return {
        ok: true,
        hasAvailableSlots: Boolean(availRes.hasAvailableSlots) && slots.length > 0,
        slots,
        raw: availRes,
      };
    } catch (err: any) {
      return {
        ok: false,
        hasAvailableSlots: false,
        slots: [],
        error: err?.message || 'Calendar availability lookup failed.',
      };
    }
  }

  /**
   * Synthesize final customer-facing speech using Deepgram Aura TTS.
   * Aura TTS is called strictly AFTER the final response text has been approved.
   * Returns 24,000 Hz, 16-bit linear PCM audio buffer.
   */
  static async synthesizeSpeech(
    text: string,
    options?: { voice?: string; sampleRate?: number }
  ): Promise<{ audioBuffer: Buffer; sampleRate: number; mimeType: string }> {
    const cleanText = text?.trim();
    if (!cleanText) {
      throw new Error('Text to synthesize cannot be empty');
    }

    const voice = options?.voice || config.deepgram.ttsVoice || 'aura-2-thalia-en';
    const sampleRate = options?.sampleRate || 24000;
    const apiKey = config.deepgram.apiKey;

    // If live API key is available, invoke Deepgram Aura TTS API directly
    if (apiKey && !apiKey.includes('placeholder') && !apiKey.includes('test_mock')) {
      try {
        const url = `https://api.deepgram.com/v1/speak?model=${encodeURIComponent(voice)}&encoding=linear16&sample_rate=${sampleRate}`;
        const res = await fetch(url, {
          method: 'POST',
          headers: {
            Authorization: `Token ${apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ text: cleanText }),
        });

        if (res.ok) {
          const arrayBuf = await res.arrayBuffer();
          const audioBuffer = Buffer.from(arrayBuf);
          return {
            audioBuffer,
            sampleRate,
            mimeType: 'audio/pcm;rate=24000',
          };
        } else {
          const errText = await res.text().catch(() => '');
          console.warn(`[ModularVoice] Deepgram Aura TTS request returned HTTP ${res.status}: ${errText}`);
        }
      } catch (err: any) {
        console.warn('[ModularVoice] Deepgram Aura TTS network error:', err?.message || err);
      }
    }

    if (config.nodeEnv === 'production') {
      throw new Error('DEEPGRAM_API_KEY is not configured or speech synthesis failed in production environment.');
    }

    // Deterministic mock audio generator for tests and offline/mock mode:
    // Produces valid 24kHz 16-bit mono linear PCM samples
    const numSamples = Math.max(2400, Math.min(24000, cleanText.length * 600));
    const audioBuffer = Buffer.alloc(numSamples * 2);
    for (let i = 0; i < numSamples; i++) {
      const sampleVal = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.1 * 32767;
      audioBuffer.writeInt16LE(Math.round(sampleVal), i * 2);
    }

    return {
      audioBuffer,
      sampleRate,
      mimeType: 'audio/pcm;rate=24000',
    };
  }

  /**
   * Process a finalized customer voice turn.
   * 1. Validate session ticket, tenant ownership, and session lifecycle.
   * 2. Enforce turn idempotency (prevent duplicate turn execution).
   * 3. Handle goodbye / session termination with clean farewell.
   * 4. Manage appointment booking conversation state (real availability check, date disambiguation,
   *    step-by-step detail collection, and real tool booking with ID verification).
   * 5. Handle service questions and continuity with multi-turn memory and truthful fallback.
   * 6. Call Aura TTS associated with a unique ONCEClic responseId.
   */
  static async handleVoiceTurn(params: VoiceTurnRequest): Promise<VoiceTurnResponse> {
    const { sessionTicket, userTranscript, clientTurnId } = params;

    // 1. Verify session ticket
    let payload: DeepgramSessionTicketPayload;
    try {
      payload = jwt.verify(sessionTicket, config.jwtSecret) as DeepgramSessionTicketPayload;
    } catch {
      return { success: false, error: 'Invalid or expired voice session ticket' };
    }

    const { organizationId, callId } = payload;
    if (!organizationId || !callId) {
      return { success: false, error: 'Invalid session ticket payload' };
    }

    if (params.expectedOrganizationId && organizationId !== params.expectedOrganizationId) {
      this.logDiagnostic('VOICE_TURN_TENANT_PARITY_MISMATCH', {
        callId,
        ticketOrganizationId: organizationId,
        expectedOrganizationId: params.expectedOrganizationId,
      });
      return {
        success: false,
        error: 'Tenant isolation violation: session ticket organization does not match authenticated organization.',
      };
    }

    // 2. Enforce tenant ownership and session lifecycle against database
    const persistedSession = await db.getOne<{
      id: string;
      organization_id: string;
      status: string;
      started_at?: string;
      max_duration_seconds?: number;
      metadata?: any;
    }>(
      'SELECT id, organization_id, status, started_at, max_duration_seconds, metadata FROM voice_sessions WHERE call_id = $1',
      [callId]
    );

    if (persistedSession) {
      if (persistedSession.organization_id !== organizationId) {
        throw new Error(`Tenant isolation violation: session ticket org ${organizationId} does not match recorded session org.`);
      }
      if (persistedSession.status === 'FINALIZING' || persistedSession.status === 'FINALIZED' || persistedSession.status === 'RECONCILED') {
        return { success: false, error: 'Voice session has ended and cannot accept new turns' };
      }
    }

    // 2b. Server-side 420-second (7-minute) hard limit enforcement (never resettable or bypassable)
    let sessionMetadata: Record<string, any> | null = null;
    if (persistedSession?.metadata) {
      try {
        sessionMetadata =
          typeof persistedSession.metadata === 'string'
            ? JSON.parse(persistedSession.metadata)
            : persistedSession.metadata;
      } catch {
        sessionMetadata = null;
      }
    }
    const trackedCall = VoiceService.activeCalls.get(callId);
    const effectiveStartedAtMs = trackedCall?.startedAt
      ? trackedCall.startedAt
      : persistedSession?.started_at
        ? new Date(persistedSession.started_at).getTime()
        : undefined;
    const effectiveMaxSec = Math.min(
      420,
      payload.maxDurationSeconds || persistedSession?.max_duration_seconds || trackedCall?.maxDurationSeconds || 420
    );
    if (effectiveStartedAtMs && Number.isFinite(effectiveStartedAtMs)) {
      const elapsedSec = Math.floor((Date.now() - effectiveStartedAtMs) / 1000);
      if (elapsedSec >= effectiveMaxSec) {
        await db.execute(
          `UPDATE voice_sessions
           SET status = 'FINALIZING', ended_at = CURRENT_TIMESTAMP, finalization_reason = 'MAX_DURATION_EXCEEDED', updated_at = CURRENT_TIMESTAMP
           WHERE call_id = $1 AND status = 'ACTIVE'`,
          [callId]
        ).catch(() => { });
        await VoiceService.terminateCall({
          callId,
          organizationId,
          reason: `Maximum call duration limit of ${effectiveMaxSec} seconds exceeded`,
        }).catch(() => { });
        const sessionStateForLead = this.callBookingState.get(`${organizationId}:${callId}`);
        await LeadRecoveryService.processUnbookedSessionLead({
          organizationId,
          callId,
          reason: 'MAX_DURATION_EXCEEDED',
          sessionStartedAt: new Date(effectiveStartedAtMs).toISOString(),
          bookingState: sessionStateForLead,
          sessionMetadata,
        }).catch(() => { });
        return {
          success: false,
          callEnded: true,
          error: 'Voice session has expired (420-second limit reached) and cannot accept new booking requests.',
        };
      }
    }

    // Rehydrate booking state from persistent voice_sessions.metadata.intake if cold cache
    const preHydrateKey = `${organizationId}:${callId}`;
    if (!this.callBookingState.has(preHydrateKey) && sessionMetadata?.intake) {
      this.seedSessionIntake(organizationId, callId, sessionMetadata.intake, {
        organizationTimezone: sessionMetadata.organizationTimezone,
      });
    }

    const cleanTranscript = (userTranscript || '').trim();
    if (!params.recoverOnly && (!cleanTranscript || !/[a-z0-9]/i.test(cleanTranscript))) {
      return { success: false, error: 'User transcript cannot be empty' };
    }

    const sessionScopeKey = `${organizationId}:${callId}`;

    // 3. IDEMPOTENCY: Check completed turn caches scoped strictly by tenant + call session.
    // clientTurnId is strictly authoritative whenever provided. Transcript/time fallback is only used if ID is absent.
    if (clientTurnId) {
      const sessionTurns = this.completedTurnIdsCache.get(sessionScopeKey);
      const matchedById = sessionTurns?.get(clientTurnId);
      if (matchedById && matchedById.organizationId === organizationId) {
        this.logDiagnostic('VOICE_TURN_DUPLICATE_SUPPRESSED', {
          callId,
          organizationId,
          transcript: cleanTranscript,
          clientTurnId,
        });
        return matchedById.response;
      }
    } else {
      const cachedTurn = this.recentTurnsCache.get(sessionScopeKey);
      const now = Date.now();
      if (
        cachedTurn &&
        cachedTurn.organizationId === organizationId &&
        cachedTurn.transcript.toLowerCase() === cleanTranscript.toLowerCase() &&
        now - cachedTurn.timestamp < 3500
      ) {
        this.logDiagnostic('VOICE_TURN_DUPLICATE_SUPPRESSED', {
          callId,
          organizationId,
          transcript: cleanTranscript,
        });
        return cachedTurn.response;
      }
    }

    // 3b. CONCURRENT IDEMPOTENCY: Guard against simultaneous in-flight requests scoped by tenant + call + turn key
    const inFlightKey = clientTurnId
      ? `${sessionScopeKey}:id:${clientTurnId}`
      : `${sessionScopeKey}:txt:${cleanTranscript.toLowerCase()}`;
    const activeInFlight = this.inFlightTurns.get(inFlightKey);
    if (activeInFlight) {
      this.logDiagnostic('VOICE_TURN_CONCURRENT_JOINED', {
        callId,
        organizationId,
        transcript: cleanTranscript,
        clientTurnId,
      });
      return await activeInFlight;
    }

    // 3c. Explicit turn recovery when client request timed out / aborted:
    // Wait for any serialized session turn tail, recheck cache, or fall back to persisted DB booking without creating a second booking.
    if (params.recoverOnly && clientTurnId) {
      const pendingTail = this.sessionTurnQueues.get(sessionScopeKey);
      if (pendingTail) {
        await pendingTail.catch(() => { });
      }
      const postWaitMatch = this.completedTurnIdsCache.get(sessionScopeKey)?.get(clientTurnId);
      if (postWaitMatch && postWaitMatch.organizationId === organizationId) {
        this.logDiagnostic('VOICE_TURN_RECOVERED_FROM_CACHE', {
          callId,
          organizationId,
          clientTurnId,
        });
        return postWaitMatch.response;
      }
      const recoveredBooking = await this.resolveSessionConfirmedBooking(
        organizationId,
        callId,
        sessionMetadata?.organizationTimezone || 'UTC',
        sessionMetadata
      );
      if (recoveredBooking) {
        const whenPart =
          recoveredBooking.displayDate && recoveredBooking.timeStr
            ? ` for ${recoveredBooking.displayDate} at ${recoveredBooking.timeStr}`
            : '';
        const recoverText = `Your ${recoveredBooking.serviceName} appointment is confirmed${whenPart}. We look forward to seeing you!`;
        const { audioBuffer, sampleRate } = await this.synthesizeSpeech(recoverText);
        const recoveredResp: VoiceTurnResponse = {
          success: true,
          responseId: `resp_${Date.now()}_${uuidv4().substring(0, 8)}`,
          assistantText: recoverText,
          audioBase64: audioBuffer.toString('base64'),
          sampleRate,
          callEnded: false,
          toolExecuted: 'book_appointment',
          toolResult: {
            success: true,
            idempotent: true,
            appointmentId: recoveredBooking.appointmentId,
            serviceName: recoveredBooking.serviceName,
            status: recoveredBooking.status,
          },
          confirmedBooking: recoveredBooking,
        };
        let sessionTurns = this.completedTurnIdsCache.get(sessionScopeKey);
        if (!sessionTurns) {
          sessionTurns = new Map<string, CachedTurn>();
          this.completedTurnIdsCache.set(sessionScopeKey, sessionTurns);
        }
        sessionTurns.set(clientTurnId, {
          organizationId,
          transcript: cleanTranscript,
          clientTurnId,
          response: recoveredResp,
          timestamp: Date.now(),
        });
        return recoveredResp;
      }
      return {
        success: false,
        error: 'Turn result is unavailable for recovery.',
      };
    }

    const priorSessionTurn = this.sessionTurnQueues.get(sessionScopeKey) || Promise.resolve();
    const executionPromise = (async (): Promise<VoiceTurnResponse> => {
      await priorSessionTurn.catch(() => { });
      const turnStartMs = Date.now();
      this.logDiagnostic('VOICE_TURN_RECEIVED', {
        callId,
        organizationId,
        transcriptLength: cleanTranscript.length,
        clientTurnId,
      });

      // 4. Retrieve Tenant Profile, Business Settings, Services, Staff, AI Employee (Luna) & KB in parallel
      const [org, settings, aiEmployee, salonRowsRes, staffRowsRes, knowledgeChunks] = await Promise.all([
        db.getOne<{
          id: string;
          name: string;
          slug: string;
          business_type: string;
          timezone: string;
          phone: string;
          email: string;
          website: string;
          address: string;
        }>('SELECT id, name, slug, business_type, timezone, phone, email, website, address FROM organizations WHERE id = $1', [organizationId]),
        db.getOne<{
          services: any;
          business_hours: any;
          cancellation_policy?: string;
          contact_instructions?: string;
          industry_type?: string;
        }>('SELECT services, business_hours, cancellation_policy, contact_instructions, industry_type FROM business_settings WHERE organization_id = $1', [organizationId]),
        db.getOne<{
          name: string;
          role_title: string;
          greeting_message: string;
          instructions: string;
        }>("SELECT name, role_title, greeting_message, instructions FROM ai_employees WHERE organization_id = $1 AND status = 'ACTIVE' LIMIT 1", [organizationId]),
        db.query<{
          id: string;
          name: string;
          description?: string;
          price?: any;
          duration_minutes?: number;
          is_active?: boolean;
        }>(
          'SELECT id, name, description, price, duration_minutes, is_active FROM salon_services WHERE organization_id = $1 ORDER BY created_at ASC',
          [organizationId]
        ).catch((err: any) => {
          const msg = String(err?.message || '');
          if (err?.code === '42P01' || /relation\s+.*salon_services.*\s+does not exist|no such table/i.test(msg)) {
            return { rows: [] as any[] };
          }
          throw err;
        }),
        db.query<{
          id: string;
          name: string;
        }>(
          'SELECT id, name FROM salon_staff WHERE organization_id = $1 AND is_active = TRUE ORDER BY created_at ASC',
          [organizationId]
        ).catch((err: any) => {
          const msg = String(err?.message || '');
          if (err?.code === '42P01' || /relation\s+.*salon_staff.*\s+does not exist|no such table/i.test(msg)) {
            return { rows: [] as any[] };
          }
          throw err;
        }),
        KnowledgeService.retrieveRelevantChunks(organizationId, cleanTranscript, 6),
      ]);

      const contextAndKbMs = Date.now() - turnStartMs;

      if (!org) {
        return { success: false, error: 'Organization not found' };
      }

      // Enforce tenant route slug integrity when caller passes orgSlug (e.g. /api/public/chat/:slug/voice/turn)
      if (params.orgSlug) {
        const requestedSlug = params.orgSlug.trim().toLowerCase();
        const actualSlug = (org.slug || '').trim().toLowerCase();
        const actualId = (org.id || '').trim().toLowerCase();
        if (requestedSlug !== actualSlug && requestedSlug !== actualId) {
          this.logDiagnostic('VOICE_TURN_TENANT_SLUG_MISMATCH', {
            callId,
            organizationId,
            requestedSlug: params.orgSlug,
            actualSlug: org.slug,
          });
          return { success: false, error: 'Invalid organization slug for this voice session.' };
        }
      }

      const orgTimezone = normalizeTimezone(org.timezone);

      const agentName = aiEmployee?.name || 'Luna';
      const businessName = org.name || 'this business';
      const businessType = (org.business_type || settings?.industry_type || '').toLowerCase();
      const businessAddress = org.address?.trim() || null;
      const cancellationPolicy = settings?.cancellation_policy?.trim() || null;
      const contactInstructions = settings?.contact_instructions?.trim() || null;
      const hoursSummary = this.formatBusinessHours(settings?.business_hours);

      // Parse configured services into structured text (never fabricate services or prices or ignore corrupt catalogs)
      let rawServices: any[] = [];
      let catalogMalformed = false;
      if (Array.isArray(settings?.services)) {
        rawServices = settings.services;
      } else if (typeof settings?.services === 'string' && settings.services.trim().length > 0) {
        try {
          const parsed = JSON.parse(settings.services);
          if (Array.isArray(parsed)) {
            rawServices = parsed;
          } else {
            catalogMalformed = true;
          }
        } catch {
          catalogMalformed = true;
        }
      }

      // Separate active vs explicitly deactivated configured services
      const allSettingsServices = Array.isArray(rawServices) ? rawServices : [];
      const inactiveServiceIds = new Set<string>();
      const inactiveServiceNamesMap = new Map<string, string>();
      for (const srv of allSettingsServices) {
        if (srv && srv.isActive === false) {
          const sName = String(srv?.name || srv?.title || '').trim();
          const sId = typeof srv?.id === 'string' ? srv.id.trim() : '';
          if (sName) inactiveServiceNamesMap.set(sName.toLowerCase(), sName);
          if (sId) inactiveServiceIds.add(sId);
        }
      }
      // Filter out inactive configured services so disabled services cannot be offered or matched
      rawServices = allSettingsServices.filter((s: any) => s && s.isActive !== false);

      // Index active persisted catalog records from salon_services strictly scoped to this organization
      const salonRowsByName = new Map<
        string,
        Array<{
          id: string;
          name: string;
          description?: string;
          price?: number;
          durationMinutes?: number;
        }>
      >();
      const inactiveSalonIds = new Set<string>();
      for (const sr of salonRowsRes.rows) {
        const n = (sr.name || '').trim();
        const srId = typeof sr.id === 'string' ? sr.id.trim() : '';
        if (sr.is_active === false) {
          if (n) inactiveServiceNamesMap.set(n.toLowerCase(), n);
          if (srId) {
            inactiveServiceIds.add(srId);
            inactiveSalonIds.add(srId);
          }
          continue;
        }
        if (!n || !isGenuineServiceId(srId)) continue;
        const entry = {
          id: srId,
          name: n,
          description: sr.description || undefined,
          price: sr.price !== undefined && sr.price !== null ? Number(sr.price) : undefined,
          durationMinutes:
            sr.duration_minutes !== undefined && sr.duration_minutes !== null
              ? Number(sr.duration_minutes)
              : undefined,
        };
        const matches = salonRowsByName.get(n.toLowerCase()) || [];
        matches.push(entry);
        salonRowsByName.set(n.toLowerCase(), matches);
      }

      // Exclude any settings entry whose persisted salon_services row was explicitly deactivated (is_active = FALSE)
      if (inactiveSalonIds.size > 0) {
        rawServices = rawServices.filter((s: any) => {
          const sid = typeof s?.id === 'string' ? s.id.trim() : '';
          if (sid && inactiveSalonIds.has(sid)) {
            const sName = String(s?.name || s?.title || '').trim();
            if (sName) inactiveServiceNamesMap.set(sName.toLowerCase(), sName);
            return false;
          }
          return true;
        });
      }

      // Detect duplicate active configured service names and reject ambiguous resolution
      const ambiguousServiceNames = new Set<string>();
      const settingsNameCounts = new Map<string, number>();
      for (const srv of rawServices) {
        const sName = String(srv?.name || srv?.title || '').trim();
        if (!sName) continue;
        const key = sName.toLowerCase();
        settingsNameCounts.set(key, (settingsNameCounts.get(key) || 0) + 1);
      }
      for (const [key, count] of settingsNameCounts.entries()) {
        if (count > 1) {
          ambiguousServiceNames.add(key);
        }
      }

      // Preserve only genuine persisted IDs; if missing, resolve ONLY via unambiguous org-scoped salon_services match
      const existingNames = new Set<string>();
      for (const srv of rawServices) {
        const sName = String(srv?.name || srv?.title || '').trim();
        if (!sName) continue;
        const key = sName.toLowerCase();
        existingNames.add(key);
        if (ambiguousServiceNames.has(key)) {
          srv.id = undefined;
          continue;
        }
        if (isGenuineServiceId(srv?.id)) {
          srv.id = String(srv.id).trim();
        } else {
          srv.id = undefined;
          const catalogMatches = salonRowsByName.get(key) || [];
          if (catalogMatches.length === 1) {
            const matchedCatalog = catalogMatches[0];
            srv.id = matchedCatalog.id;
            if (
              (srv.durationMinutes === undefined || srv.durationMinutes === null) &&
              matchedCatalog.durationMinutes !== undefined
            ) {
              srv.durationMinutes = matchedCatalog.durationMinutes;
            }
            if ((srv.price === undefined || srv.price === null || srv.price === '') && matchedCatalog.price !== undefined) {
              srv.price = matchedCatalog.price;
            }
            if (!srv.description && matchedCatalog.description) {
              srv.description = matchedCatalog.description;
            }
          } else if (catalogMatches.length > 1) {
            ambiguousServiceNames.add(key);
          }
        }
      }

      // Merge active catalog services from salon_services when missing from settings.services
      // Reject ambiguous duplicate exact-name rows instead of silently picking matches[0].
      for (const [key, matches] of salonRowsByName.entries()) {
        if (!existingNames.has(key)) {
          if (matches.length === 1) {
            const sr = matches[0];
            rawServices.push({
              id: sr.id,
              name: sr.name,
              description: sr.description,
              price: sr.price,
              durationMinutes: sr.durationMinutes,
            });
            existingNames.add(key);
          } else if (matches.length > 1) {
            ambiguousServiceNames.add(key);
            rawServices.push({
              id: undefined,
              name: matches[0].name,
            });
            existingNames.add(key);
          }
        }
      }

      const serviceDurationByName = new Map<string, number>();
      const servicePriceByName = new Map<string, number>();
      const serviceIdByName = new Map<string, string>();
      const activeServiceById = new Map<string, { id: string; name: string; durationMinutes?: number; price?: number }>();
      for (const srv of rawServices) {
        const sName = (srv?.name || srv?.title || '').trim();
        if (!sName) continue;
        const key = sName.toLowerCase();
        if (ambiguousServiceNames.has(key)) {
          serviceIdByName.delete(key);
          continue;
        }
        const dur = Number(srv?.durationMinutes);
        const validDur = Number.isFinite(dur) && dur > 0 ? Math.round(dur) : undefined;
        const priceNum = Number(srv?.price);
        const validPrice =
          srv?.price !== undefined && srv?.price !== null && srv?.price !== '' && Number.isFinite(priceNum)
            ? priceNum
            : undefined;
        if (isGenuineServiceId(srv?.id)) {
          const realId = String(srv.id).trim();
          serviceIdByName.set(key, realId);
          activeServiceById.set(realId, {
            id: realId,
            name: sName,
            durationMinutes: validDur,
            price: validPrice,
          });
        }
        if (validDur !== undefined) {
          serviceDurationByName.set(key, validDur);
        }
        if (validPrice !== undefined) {
          servicePriceByName.set(key, validPrice);
        }
      }
      const activeStaffList: Array<{ id: string; name: string }> = (staffRowsRes?.rows || [])
        .map((st: any) => ({ id: st.id, name: String(st.name || '').trim() }))
        .filter((st: { id: string; name: string }) => Boolean(st.id && st.name));

      const availableServiceNames: string[] = rawServices
        .map((s: any) => (s?.name || s?.title || '').trim())
        .filter(Boolean);
      const servicesSummaryList: string[] = rawServices
        .map((s: any) => {
          const name = (s?.name || s?.title || '').trim();
          if (!name) return '';
          const metaParts: string[] = [];
          if (s.price !== undefined && s.price !== null && s.price !== '') {
            metaParts.push(`$${s.price}`);
          }
          const durNum = Number(s?.durationMinutes);
          if (Number.isFinite(durNum) && durNum > 0) {
            metaParts.push(`${Math.round(durNum)} min`);
          }
          const metaSuffix = metaParts.length > 0 ? ` (${metaParts.join(', ')})` : '';
          const descPart = s.description ? `: ${s.description}` : '';
          return `${name}${descPart}${metaSuffix}`.trim();
        })
        .filter(Boolean);
      const servicesListText =
        servicesSummaryList.length > 0
          ? servicesSummaryList.map((s) => `- ${s}`).join('\n')
          : 'No services have been configured by this business.';

      const knowledgeContext = knowledgeChunks.map((k) => k.chunkContent).join('\n');

      // Load or initialize call conversation history (tenant + session scoped)
      const history = this.callHistory.get(sessionScopeKey) || [];
      // Load or initialize call booking state (tenant + session scoped)
      let bookingState = this.callBookingState.get(sessionScopeKey) || {};
      bookingState.organizationTimezone = orgTimezone;
      const confirmedSessionBooking = await this.resolveSessionConfirmedBooking(
        organizationId,
        callId,
        orgTimezone,
        sessionMetadata
      );
      if (confirmedSessionBooking && !bookingState.bookingConfirmed && !bookingState.pendingIntent) {
        bookingState.bookingConfirmed = true;
        bookingState.bookingStatus = 'CONFIRMED';
        bookingState.appointmentId = confirmedSessionBooking.appointmentId;
        bookingState.serviceName = bookingState.serviceName || confirmedSessionBooking.serviceName;
        bookingState.serviceId = bookingState.serviceId || confirmedSessionBooking.serviceId;
        bookingState.displayDate = bookingState.displayDate || confirmedSessionBooking.displayDate;
        bookingState.timeStr = bookingState.timeStr || confirmedSessionBooking.timeStr;
        bookingState.customerName = bookingState.customerName || confirmedSessionBooking.customerName;
      }

      const lower = cleanTranscript.toLowerCase();

      // 5. Detect Goodbye / Call Ending
      const isGoodbye =
        /^(goodbye|bye|bye-bye|see you|have a good day|have a great day|that('s| is) all(,? thank you)?|end( the)? call|hang up|disconnect|please end the call)$/i.test(lower) ||
        /\b(goodbye|bye bye|end the call|disconnect the call|that's all thank you|that is all thank you)\b/i.test(lower);

      let assistantText = '';
      let callEnded = false;
      let toolExecuted: string | undefined;
      let toolResult: any;
      let llmMs = 0;

      const isMedicalOrPhiSafetyQuery =
        /\b(pregnant|pregnancy|breastfeeding|nursing|diagnos(e|is)|prescrib(e|ed|ing|ption)|dosage|how many units|contraindicat|side effect|adverse reaction|allergic reaction|medical advice|medically eligible|candidate for|guarantee(d)? results?|guarantee outcomes?|medical history|medical records?|insurance card|insurance number|social security|ssn)\b/i.test(
          lower
        );

      if (isGoodbye) {
        // Single concise farewell
        assistantText = `Thank you for calling ${businessName}. Have a wonderful day! Goodbye.`;
        callEnded = true;

        // Update persistent session status immediately to block any subsequent turns
        await db.execute(
          `UPDATE voice_sessions
         SET status = 'FINALIZING', ended_at = CURRENT_TIMESTAMP, finalization_reason = 'USER_GOODBYE', updated_at = CURRENT_TIMESTAMP
         WHERE call_id = $1`,
          [callId]
        ).catch(() => { });
      } else if (isMedicalOrPhiSafetyQuery) {
        assistantText = `I cannot provide medical advice, evaluate clinical eligibility, recommend dosages, guarantee outcomes, or collect private medical history. Please contact ${businessName}'s clinical staff directly or schedule a consultation so a qualified provider can assist you.`;
      } else {
        // 6. APPOINTMENT BOOKING & AVAILABILITY STATE MACHINE
        const turnDateProbe = this.resolveRequestedDate(cleanTranscript, orgTimezone);
        const turnServiceResolution = this.resolveTurnServiceSelection({
          utterance: cleanTranscript,
          rawServices,
          availableServiceNames,
          bookingState,
          dateMentioned: turnDateProbe.isMentioned,
        });
        const independentTurnServiceMatches = turnServiceResolution.candidates;
        const ambiguousTurnServiceSelection = turnServiceResolution.ambiguous;
        const matchedTurnService = turnServiceResolution.matchedService;
        const outOfRangeServiceOrdinal = turnServiceResolution.outOfRangeOrdinal;
        const unavailablePresentedService = turnServiceResolution.unavailablePresentedService;
        const activeServiceLowerSet = new Set(availableServiceNames.map((n) => n.toLowerCase()));
        const matchedInactiveServiceName =
          !matchedTurnService && !ambiguousTurnServiceSelection && !unavailablePresentedService
            ? [...inactiveServiceNamesMap.entries()]
              .filter(([k]) => !activeServiceLowerSet.has(k))
              .sort((a, b) => b[0].length - a[0].length)
              .find(([k]) => lower.includes(k))?.[1]
            : undefined;
        const turnMentionedPrice = this.extractMentionedPrice(cleanTranscript);
        const matchedTurnStaff = [...activeStaffList]
          .sort((a, b) => b.name.length - a.name.length)
          .find((st) => lower.includes(st.name.toLowerCase()));
        const turnContactProbe = this.extractCustomerContact(cleanTranscript);
        const turnDetailValidation = this.validateExplicitDetailUpdate(
          cleanTranscript,
          Boolean(bookingState.awaitingCustomerContact),
          Boolean(bookingState.awaitingCustomerName),
          availableServiceNames
        );
        const rawTimeProbe = this.parseRequestedTime(cleanTranscript);
        const hasExplicitTimeCueOnContactTurn =
          /\b(am|pm|a\.m\.|p\.m\.|o'?clock|morning|afternoon|evening|night|slot)\b/i.test(lower) ||
          /\b(?:[01]?\d|2[0-3]):[0-5]\d\b/.test(cleanTranscript);
        const suppressTimeFromContactDigits = Boolean(
          (turnContactProbe.phone || turnContactProbe.email || turnDetailValidation.validationError) &&
          !hasExplicitTimeCueOnContactTurn
        );
        const turnTimeProbe = suppressTimeFromContactDigits ? ({ status: 'NONE' } as const) : rawTimeProbe;
        const turnTimeRangeProbe = suppressTimeFromContactDigits
          ? ({ kind: 'NONE' } as const)
          : this.parseAvailabilityTimeRequest(cleanTranscript);
        const isConstrainedRangeTurn =
          turnTimeRangeProbe.kind === 'AFTER' ||
          turnTimeRangeProbe.kind === 'ON_OR_AFTER' ||
          turnTimeRangeProbe.kind === 'BETWEEN' ||
          turnTimeRangeProbe.kind === 'INVALID_RANGE';
        const turnSlotOrdinal = suppressTimeFromContactDigits
          ? null
          : this.extractSlotOrdinalIndex(cleanTranscript, bookingState, turnDateProbe.isMentioned);
        const turnAnySlotRequested = suppressTimeFromContactDigits || isConstrainedRangeTurn
          ? false
          : this.isFlexibleAnySlotRequest(cleanTranscript);
        const hasSlotSelectionSignal = Boolean(
          turnTimeProbe.status !== 'NONE' ||
          turnTimeRangeProbe.kind !== 'NONE' ||
          turnSlotOrdinal !== null ||
          turnAnySlotRequested
        );
        const turnNameProbe = this.extractCustomerName(
          cleanTranscript,
          Boolean(bookingState.awaitingCustomerName) && !hasSlotSelectionSignal && !turnDateProbe.isMentioned,
          availableServiceNames
        );
        const isSwitchingServiceTurn = Boolean(
          unavailablePresentedService ||
          matchedInactiveServiceName ||
          (matchedTurnService &&
            bookingState.serviceName &&
            matchedTurnService.toLowerCase() !== bookingState.serviceName.toLowerCase()) ||
          (/\b(?:the\s+other\s+(?:service|one|option)|(?:switch|change|swap)\s+(?:my\s+|the\s+)?(?:service|services|to\s+(?:the\s+)?other)|(?:other|another|different)\s+(?:service|option)\s+(?:instead|rather|please))\b/i.test(
            lower
          ) &&
            Boolean(bookingState.serviceName))
        );
        const hasBookingConfirmConfirmation = Boolean(
          bookingState.awaitingBookingConfirmation &&
          bookingState.startTimeIso &&
          this.isExplicitBookingConfirmationPhrase(cleanTranscript) &&
          !turnDateProbe.isMentioned &&
          !hasSlotSelectionSignal &&
          !isSwitchingServiceTurn
        );
        const hasBookingConfirmDecline = Boolean(
          bookingState.awaitingBookingConfirmation &&
          this.isExplicitBookingDeclinePhrase(cleanTranscript) &&
          !turnDateProbe.isMentioned &&
          !hasSlotSelectionSignal &&
          !isSwitchingServiceTurn &&
          !turnDetailValidation.validationError &&
          !turnDetailValidation.updatedName &&
          !turnDetailValidation.updatedPhone &&
          !turnDetailValidation.updatedEmail &&
          !turnContactProbe.phone &&
          !turnContactProbe.email
        );

        const isBookingInProgress = Boolean(
          bookingState.awaitingDate ||
          bookingState.awaitingDateClarification ||
          bookingState.awaitingTimeClarification ||
          bookingState.awaitingDstClarification ||
          bookingState.awaitingSlotSelection ||
          bookingState.awaitingServiceSelection ||
          bookingState.awaitingCustomerName ||
          bookingState.awaitingCustomerContact ||
          bookingState.pendingIntent ||
          bookingState.serviceName ||
          bookingState.dateStr
        );
        const hasExplicitBookingVerb = /\b(book|schedule|reserve|appointment)\b/.test(lower);
        const isOpeningHoursQuery =
          /\b(opening|business|office|salon|clinic|store)\s+hours\b/.test(lower) ||
          /\bwhen\s+(do|are)\s+you\s+(open|close)\b/.test(lower);
        const isQuestionLike =
          cleanTranscript.includes('?') ||
          /^(?:what|when|where|who|why|how|tell|explain|describe|do\s+you|does\s+it|is\s+it|is\s+there|are\s+there|can\s+you\s+tell)\b/i.test(
            lower
          );
        const isAvailabilityPhrase =
          /\b(availab(le|ility)|openings?|slots?|time\s+slots?|free\s+time)\b/.test(lower) ||
          (/\b(free|open)\b/.test(lower) &&
            (/\b(slot|slots|load|loads|time|times|spot|spots|appointment|appointments|opening|openings|day|days|today|tomorrow|week|monday|tuesday|wednesday|thursday|friday|saturday|sunday|when)\b/.test(
              lower
            ) ||
              turnTimeRangeProbe.kind !== 'NONE')) ||
          (/\b(check|see)\b/.test(lower) && /\b(availab(le|ility)|open|slots?)\b/.test(lower)) ||
          /\b(is\s+anything\s+available|anything\s+available|any\s+free\s+appointments?)\b/.test(lower) ||
          /^(can i|could i|may i)\s+(get|have|make)\s+an?\s+appointment\b/i.test(lower) ||
          (isConstrainedRangeTurn &&
            (isQuestionLike || /\b(any\s+time|anything|openings?|slots?|times?|earliest)\b/.test(lower)));
        const hasExplicitSlotSelectionAction =
          (turnTimeProbe.status !== 'NONE' || turnSlotOrdinal !== null || turnAnySlotRequested) &&
          !isConstrainedRangeTurn &&
          !isQuestionLike &&
          Boolean(bookingState.serviceId && (bookingState.dateStr || bookingState.availableSlots?.length));
        const isAvailabilityCheckOnly =
          !isOpeningHoursQuery &&
          !turnContactProbe.phone &&
          !turnContactProbe.email &&
          !hasExplicitSlotSelectionAction &&
          !(hasExplicitBookingVerb && !isQuestionLike) &&
          isAvailabilityPhrase;

        const isClarificationRequest =
          !hasExplicitBookingVerb &&
          !isAvailabilityCheckOnly &&
          !matchedTurnService &&
          !turnDateProbe.isMentioned &&
          !hasSlotSelectionSignal &&
          !turnContactProbe.phone &&
          !turnContactProbe.email &&
          /\b(didn'?t\s+(understand|catch|hear|get)|don'?t\s+understand|say\s+that\s+again|repeat\s+that|can\s+you\s+repeat|could\s+you\s+repeat|come\s+again|what\s+did\s+you\s+(say|mean)|pardon\??|huh\??)\b/i.test(
            lower
          );

        const suppliesBookingField = Boolean(
          turnDateProbe.isMentioned ||
          turnTimeProbe.status !== 'NONE' ||
          turnTimeRangeProbe.kind !== 'NONE' ||
          turnSlotOrdinal !== null ||
          (turnAnySlotRequested && Boolean(bookingState.serviceId)) ||
          turnContactProbe.phone ||
          turnContactProbe.email ||
          turnNameProbe ||
          Boolean(turnDetailValidation.validationError) ||
          hasBookingConfirmConfirmation ||
          hasBookingConfirmDecline ||
          (bookingState.awaitingDateClarification && /\b(yes|yeah|yep|sure|that's right|correct|right)\b/i.test(lower)) ||
          (bookingState.awaitingTimeClarification && /\b(am|a\.m\.|morning|pm|p\.m\.|afternoon|evening|night)\b/i.test(lower)) ||
          (bookingState.awaitingDstClarification && /\b(first|earlier|second|later|edt|est)\b/i.test(lower))
        );

        const isBookingStatusQueryTurn = this.isBookingStatusQuery(lower);
        const wantsAdditionalBookingTurn = this.isExplicitAdditionalBookingRequest(lower);

        const looksLikeInfoQuestion =
          !hasExplicitBookingVerb &&
          !isAvailabilityCheckOnly &&
          !isClarificationRequest &&
          !suppliesBookingField &&
          !isSwitchingServiceTurn &&
          !isBookingStatusQueryTurn &&
          (/\b(tell me|can you tell|what services|which services|which service is|most popular|popular|best seller|recommend(?:ed)?|your services|about your services|what do you offer|which services do you offer|do you offer|what are your|how much|how long|duration|price|prices|pricing|cost|hours|open|opening|closing|where are you|location|address|policy|policies|cancel(lation)?|refund|deposit|parking|phone|email|website|contact|how are you|who created you|who made you|who built you|who are you|what are you|this service)\b/i.test(
            lower
          ) ||
            (!matchedTurnService && /\bservices\b/i.test(lower)) ||
            (isQuestionLike &&
              /^(?:who|how|what|why|where|which)\b/i.test(lower) &&
              !bookingState.awaitingCustomerName &&
              !bookingState.awaitingCustomerContact &&
              !bookingState.awaitingDateClarification &&
              !bookingState.awaitingTimeClarification &&
              !bookingState.awaitingDstClarification));

        const hasExplicitSelectionCue =
          /\b(?:i\s+(?:want|like|'d\s+like|would\s+like|prefer|choose|pick|need|will\s+take|'ll\s+take)|go\s+with|let'?s\s+(?:do|go\s+with)|sign\s+me\s+up\s+for)\b/i.test(
            lower
          ) ||
          Boolean(
            matchedTurnService &&
            /^(?:the\s+)?(?:first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|sixth|6th|last|final)\b/i.test(lower)
          );
        const isDirectServiceSelection =
          !looksLikeInfoQuestion &&
          !isQuestionLike &&
          !isAvailabilityCheckOnly &&
          !isClarificationRequest &&
          !isBookingStatusQueryTurn &&
          Boolean(matchedTurnService) &&
          hasExplicitSelectionCue;

        const isConfirmedSessionRepeatConfirmationOrVagueBooking = Boolean(
          confirmedSessionBooking &&
          !wantsAdditionalBookingTurn &&
          !bookingState.awaitingBookingConfirmation &&
          bookingState.pendingIntent !== 'BOOKING' &&
          !looksLikeInfoQuestion &&
          !isAvailabilityCheckOnly &&
          !isClarificationRequest &&
          !isBookingStatusQueryTurn &&
          !turnDetailValidation.updatedName &&
          !turnDetailValidation.updatedPhone &&
          !turnDetailValidation.updatedEmail &&
          (this.isExplicitBookingConfirmationPhrase(cleanTranscript) ||
            (hasExplicitBookingVerb && !isSwitchingServiceTurn))
        );

        const isBookingIntent =
          !looksLikeInfoQuestion &&
          !isAvailabilityCheckOnly &&
          !isClarificationRequest &&
          !isBookingStatusQueryTurn &&
          (wantsAdditionalBookingTurn ||
            ((!confirmedSessionBooking || bookingState.pendingIntent === 'BOOKING') &&
              (hasExplicitBookingVerb ||
                isSwitchingServiceTurn ||
                isDirectServiceSelection ||
                hasExplicitSlotSelectionAction ||
                Boolean(bookingState.startTimeIso && !bookingState.bookingConfirmed && !isQuestionLike) ||
                Boolean(
                  bookingState.awaitingDate ||
                  bookingState.awaitingDateClarification ||
                  bookingState.awaitingTimeClarification ||
                  bookingState.awaitingDstClarification ||
                  bookingState.awaitingSlotSelection ||
                  bookingState.awaitingServiceSelection ||
                  bookingState.awaitingCustomerName ||
                  bookingState.awaitingCustomerContact ||
                  bookingState.pendingIntent
                ))));

        const mentionsUnofferedBookingService = this.isUnofferedServiceQuery(
          lower,
          availableServiceNames,
          servicesListText,
          knowledgeContext,
          businessType
        );

        // ── Step C2: Authoritative Booking-Status & Already-Confirmed Guards (zero duplicate booking) ──
        if (isBookingStatusQueryTurn) {
          if (confirmedSessionBooking) {
            const datePart = confirmedSessionBooking.displayDate ? ` for ${confirmedSessionBooking.displayDate}` : '';
            const timePart = confirmedSessionBooking.timeStr ? ` at ${confirmedSessionBooking.timeStr}` : '';
            assistantText = `Yes, your ${confirmedSessionBooking.serviceName} appointment is confirmed${datePart}${timePart}. We look forward to seeing you!`;
          } else if (bookingState.awaitingBookingConfirmation && bookingState.startTimeIso && bookingState.serviceName) {
            assistantText = `Your appointment has not been booked yet. Would you like me to confirm your ${bookingState.serviceName} appointment for ${bookingState.displayDate || bookingState.dateStr} at ${bookingState.timeStr}?`;
          } else {
            const svcNote = bookingState.serviceName ? ` for ${bookingState.serviceName}` : '';
            assistantText = `No appointment has been booked yet in this conversation${svcNote}. Would you like me to check availability for you?`;
          }
        } else if (isConfirmedSessionRepeatConfirmationOrVagueBooking && confirmedSessionBooking) {
          const datePart = confirmedSessionBooking.displayDate ? ` for ${confirmedSessionBooking.displayDate}` : '';
          const timePart = confirmedSessionBooking.timeStr ? ` at ${confirmedSessionBooking.timeStr}` : '';
          assistantText = `Your ${confirmedSessionBooking.serviceName} appointment is already confirmed${datePart}${timePart}. Please let me know if you'd like to schedule another appointment or have any questions.`;
        }
        // ── Step D: Explicit Clarification Request (Rephrase missing field / last prompt cleanly without losing state) ──
        else if (isClarificationRequest) {
          if (bookingState.missingField === 'SERVICE') {
            if (availableServiceNames.length > 0) {
              const spokenChoices = availableServiceNames.slice(0, 4);
              bookingState.presentedServiceOrder = spokenChoices;
              bookingState.serviceCatalogOfferedInClarification = true;
              assistantText = `To clarify, which service at ${businessName} would you like? We offer ${spokenChoices.join(', ')}.`;
            } else {
              assistantText = `To clarify, which service at ${businessName} would you like to book?`;
            }
          } else if (bookingState.missingField === 'DATE') {
            assistantText = `To clarify, which calendar date or day works best${bookingState.serviceName ? ` for ${bookingState.serviceName}` : ''}?`;
          } else if (bookingState.missingField === 'TIME') {
            assistantText = `To clarify, which available time slot would you like${bookingState.displayDate ? ` on ${bookingState.displayDate}` : ''}?`;
          } else if (bookingState.missingField === 'CUSTOMER_NAME') {
            assistantText = `To clarify, may I have your full name for the appointment?`;
          } else if (bookingState.missingField === 'CUSTOMER_CONTACT') {
            assistantText = `To clarify, what phone number or email address can we use to reach you?`;
          } else {
            const prevAssistant = [...history].reverse().find((m) => m.role === 'assistant')?.content;
            assistantText = prevAssistant
              ? `Sorry about that — ${prevAssistant}`
              : `Of course — how can I help you with ${businessName} today?`;
          }
        }
        // ── Step E: Checking availability (strict 4-cell decision table: require service AND date before calendar lookup) ──
        else if (isAvailabilityCheckOnly) {
          let availProgressMade = false;
          if (matchedTurnService) {
            const prevService = bookingState.serviceName;
            const serviceChanged = Boolean(prevService && prevService.toLowerCase() !== matchedTurnService.toLowerCase());
            bookingState.serviceName = matchedTurnService;
            bookingState.serviceId = serviceIdByName.get(matchedTurnService.toLowerCase());
            bookingState.durationMinutes = serviceDurationByName.get(matchedTurnService.toLowerCase()) ?? 30;
            bookingState.servicePrice = servicePriceByName.get(matchedTurnService.toLowerCase());
            bookingState.awaitingServiceSelection = false;
            if (!prevService || serviceChanged) {
              availProgressMade = true;
              bookingState.availableSlots = undefined;
              bookingState.presentedSlots = undefined;
              bookingState.startTimeIso = undefined;
              bookingState.serviceCatalogOfferedInClarification = false;
              if (serviceChanged) {
                bookingState.timeStr = undefined;
                bookingState.awaitingSlotSelection = false;
                bookingState.awaitingDstClarification = false;
                bookingState.pendingDstOptions = undefined;
                bookingState.awaitingTimeClarification = false;
                bookingState.pendingAmbiguousHour = undefined;
                bookingState.pendingAmbiguousMinute = undefined;
                bookingState.awaitingCustomerName = false;
                bookingState.awaitingCustomerContact = false;
                bookingState.missingField = null;
              }
            }
          }
          if (turnMentionedPrice !== undefined) {
            bookingState.mentionedPrice = turnMentionedPrice;
            if (bookingState.servicePrice !== undefined) {
              bookingState.servicePriceVerified = Math.abs(bookingState.servicePrice - turnMentionedPrice) < 0.01;
            }
          }
          if (matchedTurnStaff) {
            bookingState.staffId = matchedTurnStaff.id;
            bookingState.staffName = matchedTurnStaff.name;
          }
          if (
            turnTimeRangeProbe.kind === 'AFTER' ||
            turnTimeRangeProbe.kind === 'ON_OR_AFTER' ||
            turnTimeRangeProbe.kind === 'BETWEEN'
          ) {
            bookingState.pendingTimeRange = {
              kind: turnTimeRangeProbe.kind,
              startMinutes: turnTimeRangeProbe.startMinutes,
              endMinutes: turnTimeRangeProbe.kind === 'BETWEEN' ? turnTimeRangeProbe.endMinutes : undefined,
              startDisplay: turnTimeRangeProbe.startDisplay,
              endDisplay: turnTimeRangeProbe.kind === 'BETWEEN' ? turnTimeRangeProbe.endDisplay : undefined,
              preferEarliest: turnTimeRangeProbe.preferEarliest,
              rangeDescription: turnTimeRangeProbe.rangeDescription,
            };
            bookingState.requestedTimeHhmm = undefined;
            bookingState.requestedTimeDisplay = undefined;
            bookingState.startTimeIso = undefined;
            bookingState.timeStr = undefined;
          } else if (turnTimeRangeProbe.kind === 'EXACT') {
            bookingState.pendingTimeRange = undefined;
            bookingState.requestedTimeHhmm = turnTimeRangeProbe.hhmm;
            bookingState.requestedTimeDisplay = turnTimeRangeProbe.displayTime;
            bookingState.startTimeIso = undefined;
          } else if (turnTimeProbe.status === 'RESOLVED') {
            bookingState.pendingTimeRange = undefined;
            bookingState.requestedTimeHhmm = turnTimeProbe.hhmm;
            bookingState.requestedTimeDisplay = turnTimeProbe.displayTime;
            bookingState.startTimeIso = undefined;
          }

          const requestedDate = turnDateProbe;
          if (requestedDate.isMentioned && !requestedDate.isInvalid && !requestedDate.isAmbiguous && requestedDate.targetDateStr) {
            if (bookingState.dateStr !== requestedDate.targetDateStr) {
              bookingState.dateStr = requestedDate.targetDateStr;
              bookingState.displayDate = requestedDate.displayDate;
              bookingState.availableSlots = undefined;
              bookingState.presentedSlots = undefined;
              bookingState.startTimeIso = undefined;
              availProgressMade = true;
            }
            bookingState.awaitingDate = false;
            bookingState.awaitingDateClarification = false;
          }

          if (availProgressMade) {
            bookingState.lastPromptKey = undefined;
            bookingState.clarificationCount = 0;
          }

          const effectiveService = matchedTurnService || bookingState.serviceName;
          const effectiveServiceId = matchedTurnService
            ? serviceIdByName.get(matchedTurnService.toLowerCase())
            : bookingState.serviceId;
          const availServiceValidation = this.validateSelectedServiceInCatalog({
            serviceName: effectiveService,
            serviceId: effectiveServiceId,
            serviceIdByName,
            activeServiceById,
            ambiguousServiceNames,
          });
          const effectiveDateStr = requestedDate.isMentioned
            ? requestedDate.targetDateStr
            : bookingState.dateStr;
          const effectiveDisplayDate = requestedDate.isMentioned
            ? requestedDate.displayDate
            : bookingState.displayDate || (effectiveDateStr ? this.formatDisplayDate(effectiveDateStr) : undefined);

          if (catalogMalformed) {
            assistantText = `I'm sorry, our service catalog configuration cannot be verified right now, so I cannot check availability or confirm an appointment. Please contact ${businessName} directly for assistance.`;
            bookingState = {};
          } else if (ambiguousTurnServiceSelection) {
            const spokenAmbiguous = independentTurnServiceMatches.slice(0, 3);
            bookingState.presentedServiceOrder = spokenAmbiguous;
            bookingState.serviceCatalogOfferedInClarification = true;
            bookingState.awaitingServiceSelection = true;
            bookingState.missingField = 'SERVICE';
            assistantText = `It sounds like you mentioned more than one service — did you mean ${spokenAmbiguous.join(' or ')}? Please choose one to check availability.`;
          } else if (unavailablePresentedService || matchedInactiveServiceName) {
            const removedLabel = unavailablePresentedService || matchedInactiveServiceName!;
            const activeChoices = availableServiceNames.slice(0, 4);
            bookingState.serviceId = undefined;
            bookingState.serviceName = undefined;
            bookingState.durationMinutes = undefined;
            bookingState.servicePrice = undefined;
            bookingState.availableSlots = undefined;
            bookingState.presentedSlots = undefined;
            bookingState.startTimeIso = undefined;
            bookingState.timeStr = undefined;
            bookingState.awaitingSlotSelection = false;
            if (activeChoices.length > 0) {
              bookingState.presentedServiceOrder = activeChoices;
              bookingState.serviceCatalogOfferedInClarification = true;
              bookingState.awaitingServiceSelection = true;
              bookingState.missingField = 'SERVICE';
              bookingState.pendingIntent = 'AVAILABILITY';
              bookingState.bookingStatus = 'COLLECTING';
              assistantText = `I'm sorry, ${removedLabel} is no longer available. Our currently active services are ${activeChoices.join(', ')}. Which service would you like instead?`;
            } else {
              assistantText = `I'm sorry, ${removedLabel} is no longer available, and ${businessName} currently has no active services to check. Please contact ${businessName} directly for assistance.`;
              bookingState = {};
            }
          } else if (!availServiceValidation.valid && availServiceValidation.reason !== 'NO_SERVICE_SELECTED') {
            const serviceLabel = effectiveService || 'The selected service';
            const wasDeactivatedMidCall =
              Boolean(effectiveService) &&
              availServiceValidation.reason !== 'AMBIGUOUS_SERVICE_MATCH' &&
              !serviceIdByName.has(effectiveService!.toLowerCase()) &&
              !ambiguousServiceNames.has(effectiveService!.toLowerCase()) &&
              (inactiveServiceNamesMap.has(effectiveService!.toLowerCase()) ||
                (Boolean(effectiveServiceId) && inactiveServiceIds.has(effectiveServiceId!)) ||
                isGenuineServiceId(effectiveServiceId));
            if (wasDeactivatedMidCall) {
              const activeChoices = availableServiceNames.slice(0, 4);
              bookingState.serviceId = undefined;
              bookingState.serviceName = undefined;
              bookingState.durationMinutes = undefined;
              bookingState.servicePrice = undefined;
              bookingState.availableSlots = undefined;
              bookingState.presentedSlots = undefined;
              bookingState.startTimeIso = undefined;
              bookingState.timeStr = undefined;
              bookingState.awaitingSlotSelection = false;
              if (activeChoices.length > 0) {
                bookingState.presentedServiceOrder = activeChoices;
                bookingState.serviceCatalogOfferedInClarification = true;
                bookingState.awaitingServiceSelection = true;
                bookingState.missingField = 'SERVICE';
                bookingState.pendingIntent = 'AVAILABILITY';
                bookingState.bookingStatus = 'COLLECTING';
                assistantText = `I'm sorry, ${serviceLabel} is no longer available. Our currently active services are ${activeChoices.join(', ')}. Which service would you like instead?`;
              } else {
                assistantText = `I'm sorry, ${serviceLabel} is no longer available, and ${businessName} currently has no active services to check. Please contact ${businessName} directly for assistance.`;
                bookingState = {};
              }
            } else {
              assistantText =
                availServiceValidation.reason === 'AMBIGUOUS_SERVICE_MATCH'
                  ? `I'm sorry, there are multiple active catalog entries matching ${serviceLabel} in our booking system, so I cannot determine which one to schedule. Please contact ${businessName} directly for assistance.`
                  : `I'm sorry, ${serviceLabel} is missing a valid service configuration in our booking system right now, so I cannot check availability or confirm an appointment. Please contact ${businessName} directly for assistance.`;
              bookingState = {};
            }
          } else if (requestedDate.isMentioned && requestedDate.isInvalid) {
            assistantText = requestedDate.errorMessage!;
          } else if (turnTimeRangeProbe.kind === 'INVALID_RANGE') {
            assistantText = turnTimeRangeProbe.errorMessage;
          } else if (
            turnTimeRangeProbe.kind === 'AMBIGUOUS' &&
            turnTimeRangeProbe.mode !== 'EXACT'
          ) {
            assistantText = turnTimeRangeProbe.clarificationQuestion;
          } else if (!availServiceValidation.valid) {
            // Preserve any explicit or pending date while strictly requiring service selection first
            if (requestedDate.isMentioned && requestedDate.isAmbiguous) {
              bookingState.pendingDateClarificationTarget = requestedDate.targetDateStr;
              bookingState.pendingDateClarificationDisplay = requestedDate.displayDate;
            }
            bookingState.pendingIntent = 'AVAILABILITY';
            bookingState.missingField = 'SERVICE';
            bookingState.awaitingServiceSelection = true;
            bookingState.awaitingDate = false;
            bookingState.bookingStatus = 'COLLECTING';

            const savedDateLabel = effectiveDisplayDate || bookingState.pendingDateClarificationDisplay;
            assistantText = this.buildMissingServicePrompt({
              mode: 'AVAILABILITY',
              bookingState,
              availableServiceNames,
              retainedDateLabel: savedDateLabel,
              outOfRangeOrdinal: outOfRangeServiceOrdinal,
            });
          } else if (requestedDate.isMentioned && requestedDate.isAmbiguous) {
            bookingState.pendingIntent = 'AVAILABILITY';
            bookingState.missingField = 'DATE';
            bookingState.awaitingDateClarification = true;
            bookingState.awaitingServiceSelection = false;
            bookingState.pendingDateClarificationTarget = requestedDate.targetDateStr;
            bookingState.pendingDateClarificationDisplay = requestedDate.displayDate;
            assistantText = requestedDate.clarificationQuestion!;
          } else if (!effectiveDateStr) {
            bookingState.pendingIntent = 'AVAILABILITY';
            bookingState.missingField = 'DATE';
            bookingState.awaitingDate = true;
            bookingState.awaitingServiceSelection = false;
            bookingState.bookingStatus = 'COLLECTING';

            if (bookingState.lastPromptKey === 'AVAIL_MISSING_DATE' || bookingState.lastPromptKey === 'BOOK_MISSING_DATE') {
              bookingState.clarificationCount = (bookingState.clarificationCount || 1) + 1;
              assistantText = `For ${effectiveService}, please let me know the specific date (for example, tomorrow or a calendar date) so I can check live availability.`;
            } else {
              bookingState.lastPromptKey = 'AVAIL_MISSING_DATE';
              bookingState.clarificationCount = 1;
              assistantText = `Which date would you prefer?`;
            }
          } else {
            bookingState.dateStr = effectiveDateStr;
            bookingState.displayDate = effectiveDisplayDate;
            bookingState.awaitingDate = false;
            bookingState.awaitingDateClarification = false;
            bookingState.awaitingServiceSelection = false;
            bookingState.missingField = null;
            bookingState.pendingIntent = null;
            bookingState.lastPromptKey = undefined;
            bookingState.clarificationCount = 0;
            bookingState.bookingStatus = 'CHECKING_AVAILABILITY';

            const availService = availServiceValidation.serviceName;
            const availServiceId = availServiceValidation.serviceId;
            const availDuration = availService
              ? serviceDurationByName.get(availService.toLowerCase()) ?? bookingState.durationMinutes
              : bookingState.durationMinutes;
            toolExecuted = 'check_calendar_availability';
            const avail = await this.fetchVerifiedAvailability({
              callId,
              organizationId,
              dateStr: effectiveDateStr,
              serviceId: availServiceId,
              serviceName: availService,
              staffId: bookingState.staffId,
              durationMinutes: availDuration,
            });
            toolResult = avail.raw || { error: avail.error };
            if (!avail.ok) {
              assistantText = `I'm sorry, I am currently unable to check our calendar availability. Please try again shortly or contact ${businessName} directly.`;
            } else if (!avail.hasAvailableSlots) {
              assistantText = `There are no available appointment slots${availService ? ` for ${availService}` : ''} on ${effectiveDisplayDate}. Would you like me to check another date?`;
              bookingState.availableSlots = undefined;
              bookingState.presentedSlots = undefined;
              bookingState.startTimeIso = undefined;
            } else {
              const activeRange = bookingState.pendingTimeRange;
              bookingState.pendingTimeRange = undefined;
              bookingState.availableSlots = avail.slots;
              bookingState.presentedSlots = avail.slots.slice(0, 3);
              bookingState.awaitingSlotSelection = true;
              bookingState.bookingStatus = 'AWAITING_SLOT';
              const displaySlots = avail.slots.slice(0, 3).map((s) => s.displayTime).join(', ');

              if (activeRange) {
                const rangeOutcome = this.applyTimeRangeResolution({
                  slots: avail.slots,
                  range: activeRange,
                  bookingState,
                  displayDate: effectiveDisplayDate || bookingState.dateStr || '',
                  serviceName: availService,
                  timeZone: orgTimezone,
                });
                assistantText = rangeOutcome.assistantText;
              } else if (bookingState.requestedTimeHhmm && bookingState.requestedTimeDisplay) {
                const [reqH, reqM] = bookingState.requestedTimeHhmm.split(':').map(Number);
                const zonedTarget = zonedLocalTimeToUtc(effectiveDateStr, reqH, reqM, orgTimezone);
                const matchedSlot = zonedTarget.ok && !zonedTarget.isAmbiguous
                  ? this.matchAvailableSlot(
                    avail.slots,
                    {
                      hhmm: bookingState.requestedTimeHhmm,
                      displayTime: bookingState.requestedTimeDisplay,
                      targetUtcIso: zonedTarget.utcIso,
                    },
                    orgTimezone
                  )
                  : null;
                if (matchedSlot) {
                  bookingState.startTimeIso = matchedSlot.startTime;
                  bookingState.timeStr = matchedSlot.displayTime;
                  bookingState.awaitingSlotSelection = false;
                  bookingState.bookingStatus = 'AWAITING_DETAILS';
                  bookingState.awaitingBookingConfirmation = Boolean(
                    bookingState.customerName && (bookingState.customerPhone || bookingState.customerEmail)
                  );
                  assistantText = `Yes, ${matchedSlot.displayTime} on ${effectiveDisplayDate}${availService ? ` for ${availService}` : ''} is available. Other openings include ${displaySlots}. Would you like me to book ${matchedSlot.displayTime}?`;
                } else {
                  bookingState.requestedTimeHhmm = undefined;
                  bookingState.requestedTimeDisplay = undefined;
                  assistantText = `I'm sorry, ${turnTimeProbe.status === 'RESOLVED' ? turnTimeProbe.displayTime : 'that time'} is not available on ${effectiveDisplayDate}. Available times${availService ? ` for ${availService}` : ''} include ${displaySlots}. Which of those times would you prefer?`;
                }
              } else {
                assistantText = `We have openings${availService ? ` for ${availService}` : ''} on ${effectiveDisplayDate} at ${displaySlots}. Would you like to book one of these times?`;
              }
            }
          }
        }
        // ── Booking Flow: Collect & verify every detail genuinely before calling book_appointment ──
        else if (isBookingIntent) {
          // If session already has a confirmed booking and customer explicitly asked for ANOTHER appointment,
          // initialize a clean draft booking flow preserving customer contact while requiring explicit new confirmation.
          if (confirmedSessionBooking && wantsAdditionalBookingTurn && bookingState.bookingConfirmed) {
            bookingState = {
              intakeSubmitted: bookingState.intakeSubmitted,
              customerName: bookingState.customerName || confirmedSessionBooking.customerName,
              customerPhone: bookingState.customerPhone,
              customerEmail: bookingState.customerEmail,
              organizationTimezone: orgTimezone,
              pendingIntent: 'BOOKING',
              bookingStatus: 'COLLECTING',
              bookingConfirmed: false,
            };
          }
          if (mentionsUnofferedBookingService) {
            const spokenOffered = availableServiceNames.slice(0, 3);
            const catalogNote =
              spokenOffered.length > 0
                ? ` Our configured services include ${spokenOffered.join(', ')}.`
                : '';
            assistantText = `${businessName} does not offer that service.${catalogNote}`;
            if (!bookingState.serviceId && !bookingState.dateStr) {
              bookingState = {};
            } else if (spokenOffered.length > 0) {
              bookingState.presentedServiceOrder = spokenOffered;
              bookingState.serviceCatalogOfferedInClarification = true;
            }
          } else {
            // Capture service, verified price, staff, time, name, contact, and date supplied in this turn
            let bookingProgressMade = false;
            if (matchedTurnService) {
              const prevService = bookingState.serviceName;
              const serviceChanged = Boolean(prevService && prevService.toLowerCase() !== matchedTurnService.toLowerCase());
              bookingState.serviceName = matchedTurnService;
              bookingState.serviceId = serviceIdByName.get(matchedTurnService.toLowerCase());
              bookingState.durationMinutes = serviceDurationByName.get(matchedTurnService.toLowerCase()) ?? 30;
              bookingState.servicePrice = servicePriceByName.get(matchedTurnService.toLowerCase());
              bookingState.awaitingServiceSelection = false;
              if (!prevService || serviceChanged) {
                bookingProgressMade = true;
                bookingState.serviceCatalogOfferedInClarification = false;
                bookingState.availableSlots = undefined;
                bookingState.presentedSlots = undefined;
                bookingState.startTimeIso = undefined;
                if (serviceChanged) {
                  bookingState.timeStr = undefined;
                  bookingState.awaitingSlotSelection = false;
                  bookingState.awaitingDstClarification = false;
                  bookingState.pendingDstOptions = undefined;
                  bookingState.awaitingTimeClarification = false;
                  bookingState.pendingAmbiguousHour = undefined;
                  bookingState.pendingAmbiguousMinute = undefined;
                  bookingState.awaitingCustomerName = false;
                  bookingState.awaitingCustomerContact = false;
                  bookingState.missingField = null;
                  bookingState.bookingStatus = 'COLLECTING';
                }
              }
            }

            if (turnMentionedPrice !== undefined) {
              bookingState.mentionedPrice = turnMentionedPrice;
              if (bookingState.servicePrice !== undefined) {
                bookingState.servicePriceVerified = Math.abs(bookingState.servicePrice - turnMentionedPrice) < 0.01;
              }
            } else if (bookingState.servicePrice !== undefined && bookingState.mentionedPrice !== undefined) {
              bookingState.servicePriceVerified = Math.abs(bookingState.servicePrice - bookingState.mentionedPrice) < 0.01;
            }

            if (matchedTurnStaff) {
              bookingState.staffId = matchedTurnStaff.id;
              bookingState.staffName = matchedTurnStaff.name;
            }

            // Time resolution + AM/PM clarification on bare ambiguous hours ("2 o'clock")
            let timeClarificationPrompt: string | null = null;
            if (bookingState.awaitingDstClarification && bookingState.pendingDstOptions && bookingState.pendingDstOptions.length > 1) {
              const opts = bookingState.pendingDstOptions;
              const wantsFirst =
                /\b(first|earlier)\b/i.test(lower) ||
                lower.includes(opts[0].offsetLabel.toLowerCase()) ||
                /\bedt\b/i.test(lower);
              const wantsSecond =
                /\b(second|later)\b/i.test(lower) ||
                lower.includes(opts[1].offsetLabel.toLowerCase()) ||
                /\best\b/i.test(lower);
              const chosenOpt = wantsFirst && !wantsSecond ? opts[0] : wantsSecond && !wantsFirst ? opts[1] : null;
              if (chosenOpt && bookingState.availableSlots) {
                const matchedSlot = bookingState.availableSlots.find((s) => s.startTime === chosenOpt.utcIso);
                if (matchedSlot) {
                  bookingState.startTimeIso = matchedSlot.startTime;
                  bookingState.timeStr = `${matchedSlot.displayTime} (${chosenOpt.offsetLabel})`;
                  bookingState.awaitingDstClarification = false;
                  bookingState.pendingDstOptions = undefined;
                  bookingState.awaitingSlotSelection = false;
                } else {
                  timeClarificationPrompt = `That occurrence is not available. Please choose the other option or a different time.`;
                }
              }
            }

            const parsedTime = suppressTimeFromContactDigits ? ({ status: 'NONE' } as const) : this.parseRequestedTime(cleanTranscript);
            const resolvedTurnTime = this.resolveParsedTimeAgainstSlots(
              parsedTime,
              bookingState.availableSlots,
              orgTimezone
            );
            let explicitSlotSelectionThisTurn = false;
            let anySlotCheckNeeded = false;
            let outOfRangeSlotMessage: string | null = null;
            let unavailableBothLabel: string | null = null;
            const pad2Time = (n: number) => n.toString().padStart(2, '0');

            // Confirming or declining a pre-proposed slot (e.g. from pre-call intake or slot summary)
            const confirmedProposedSlotThisTurn = Boolean(
              bookingState.awaitingBookingConfirmation &&
              bookingState.startTimeIso &&
              hasBookingConfirmConfirmation &&
              !turnDateProbe.isMentioned &&
              turnSlotOrdinal === null &&
              resolvedTurnTime.status === 'NONE'
            );
            if (confirmedProposedSlotThisTurn) {
              bookingState.awaitingBookingConfirmation = false;
              bookingState.bookingAttempted = true;
              bookingProgressMade = true;
            } else if (
              bookingState.awaitingBookingConfirmation &&
              (hasBookingConfirmDecline ||
                turnDateProbe.isMentioned ||
                turnSlotOrdinal !== null ||
                resolvedTurnTime.status !== 'NONE' ||
                turnAnySlotRequested ||
                isSwitchingServiceTurn)
            ) {
              bookingState.awaitingBookingConfirmation = false;
              if (hasBookingConfirmDecline) {
                bookingState.startTimeIso = undefined;
                bookingState.timeStr = undefined;
                bookingState.requestedTimeHhmm = undefined;
                bookingState.requestedTimeDisplay = undefined;
                bookingState.awaitingSlotSelection = Boolean(bookingState.availableSlots?.length);
                bookingProgressMade = true;
              }
            }
            const setRequestedSlotTarget = (slot: { startTime: string; displayTime: string }) => {
              const dt = new Date(slot.startTime);
              if (!isNaN(dt.getTime())) {
                const lp = getLocalDateParts(dt, orgTimezone);
                bookingState.requestedTimeHhmm = `${pad2Time(lp.hour)}:${pad2Time(lp.minute)}`;
              }
              bookingState.requestedTimeDisplay = slot.displayTime;
              bookingState.awaitingTimeClarification = false;
              bookingState.pendingAmbiguousHour = undefined;
              bookingState.pendingAmbiguousMinute = undefined;
              bookingState.awaitingDstClarification = false;
              bookingState.pendingDstOptions = undefined;
              bookingState.startTimeIso = undefined;
              bookingProgressMade = true;
              explicitSlotSelectionThisTurn = true;
            };

            if (turnSlotOrdinal !== null) {
              bookingState.pendingTimeRange = undefined;
              const slotChoices =
                bookingState.presentedSlots && bookingState.presentedSlots.length > 0
                  ? bookingState.presentedSlots
                  : bookingState.availableSlots || [];
              const resolvedIdx = turnSlotOrdinal === -1 ? slotChoices.length - 1 : turnSlotOrdinal;
              if (resolvedIdx >= 0 && resolvedIdx < slotChoices.length) {
                setRequestedSlotTarget(slotChoices[resolvedIdx]);
              } else if (slotChoices.length > 0) {
                bookingState.startTimeIso = undefined;
                bookingState.timeStr = undefined;
                bookingState.requestedTimeHhmm = undefined;
                bookingState.requestedTimeDisplay = undefined;
                bookingState.awaitingTimeClarification = false;
                bookingState.pendingAmbiguousHour = undefined;
                bookingState.pendingAmbiguousMinute = undefined;
                bookingState.awaitingDstClarification = false;
                bookingState.pendingDstOptions = undefined;
                bookingState.awaitingSlotSelection = true;
                bookingState.missingField = 'TIME';
                bookingState.bookingStatus = 'AWAITING_SLOT';
                bookingState.lastPromptKey = undefined;
                bookingState.clarificationCount = 0;
                const offeredLabels = slotChoices.slice(0, 3).map((s) => s.displayTime).join(', ');
                outOfRangeSlotMessage = `We only offered ${slotChoices.length} time option${slotChoices.length === 1 ? '' : 's'} (${offeredLabels}). Which of those times would you prefer?`;
              }
            } else if (bookingState.awaitingTimeClarification && bookingState.pendingAmbiguousHour !== undefined) {
              if (resolvedTurnTime.status === 'RESOLVED') {
                bookingState.requestedTimeHhmm = resolvedTurnTime.hhmm;
                bookingState.requestedTimeDisplay = resolvedTurnTime.displayTime;
                bookingState.awaitingTimeClarification = false;
                bookingState.pendingAmbiguousHour = undefined;
                bookingState.pendingAmbiguousMinute = undefined;
                bookingState.awaitingDstClarification = false;
                bookingState.pendingDstOptions = undefined;
                bookingState.startTimeIso = undefined;
                bookingProgressMade = true;
                explicitSlotSelectionThisTurn = true;
              } else if (resolvedTurnTime.status === 'UNAVAILABLE_BOTH') {
                unavailableBothLabel = resolvedTurnTime.displayLabel;
                bookingState.awaitingTimeClarification = false;
                bookingState.pendingAmbiguousHour = undefined;
                bookingState.pendingAmbiguousMinute = undefined;
                bookingState.requestedTimeHhmm = undefined;
                bookingState.requestedTimeDisplay = undefined;
                bookingState.startTimeIso = undefined;
              } else if (/\b(am|a\.m\.|morning|pm|p\.m\.|afternoon|evening|night)\b/i.test(lower)) {
                const isPm = /\b(pm|p\.m\.|afternoon|evening|night)\b/i.test(lower);
                const rawH = bookingState.pendingAmbiguousHour;
                const minute = bookingState.pendingAmbiguousMinute || 0;
                const hour24 = isPm ? (rawH < 12 ? rawH + 12 : 12) : (rawH === 12 ? 0 : rawH);
                const period = hour24 >= 12 ? 'PM' : 'AM';
                const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
                bookingState.requestedTimeHhmm = `${pad2Time(hour24)}:${pad2Time(minute)}`;
                bookingState.requestedTimeDisplay = `${hour12}:${pad2Time(minute)} ${period}`;
                bookingState.awaitingTimeClarification = false;
                bookingState.pendingAmbiguousHour = undefined;
                bookingState.pendingAmbiguousMinute = undefined;
                bookingState.awaitingDstClarification = false;
                bookingState.pendingDstOptions = undefined;
                bookingState.startTimeIso = undefined;
                bookingProgressMade = true;
                explicitSlotSelectionThisTurn = true;
              }
            } else if (
              turnTimeRangeProbe.kind === 'AFTER' ||
              turnTimeRangeProbe.kind === 'ON_OR_AFTER' ||
              turnTimeRangeProbe.kind === 'BETWEEN'
            ) {
              bookingState.pendingTimeRange = {
                kind: turnTimeRangeProbe.kind,
                startMinutes: turnTimeRangeProbe.startMinutes,
                endMinutes: turnTimeRangeProbe.kind === 'BETWEEN' ? turnTimeRangeProbe.endMinutes : undefined,
                startDisplay: turnTimeRangeProbe.startDisplay,
                endDisplay: turnTimeRangeProbe.kind === 'BETWEEN' ? turnTimeRangeProbe.endDisplay : undefined,
                preferEarliest: turnTimeRangeProbe.preferEarliest,
                rangeDescription: turnTimeRangeProbe.rangeDescription,
              };
              bookingState.requestedTimeHhmm = undefined;
              bookingState.requestedTimeDisplay = undefined;
              bookingState.startTimeIso = undefined;
              bookingState.timeStr = undefined;
              bookingState.awaitingTimeClarification = false;
              bookingState.pendingAmbiguousHour = undefined;
              bookingState.pendingAmbiguousMinute = undefined;
              bookingState.awaitingDstClarification = false;
              bookingState.pendingDstOptions = undefined;
              bookingProgressMade = true;
              explicitSlotSelectionThisTurn = true;
            } else if (turnTimeRangeProbe.kind === 'INVALID_RANGE') {
              timeClarificationPrompt = turnTimeRangeProbe.errorMessage;
            } else if (turnTimeRangeProbe.kind === 'AMBIGUOUS' && turnTimeRangeProbe.mode !== 'EXACT') {
              timeClarificationPrompt = turnTimeRangeProbe.clarificationQuestion;
            } else if (resolvedTurnTime.status === 'RESOLVED') {
              bookingState.pendingTimeRange = undefined;
              bookingState.requestedTimeHhmm = resolvedTurnTime.hhmm;
              bookingState.requestedTimeDisplay = resolvedTurnTime.displayTime;
              bookingState.awaitingTimeClarification = false;
              bookingState.pendingAmbiguousHour = undefined;
              bookingState.pendingAmbiguousMinute = undefined;
              bookingState.awaitingDstClarification = false;
              bookingState.pendingDstOptions = undefined;
              bookingState.startTimeIso = undefined;
              bookingProgressMade = true;
              explicitSlotSelectionThisTurn = true;
            } else if (resolvedTurnTime.status === 'UNAVAILABLE_BOTH') {
              unavailableBothLabel = resolvedTurnTime.displayLabel;
              bookingState.awaitingTimeClarification = false;
              bookingState.pendingAmbiguousHour = undefined;
              bookingState.pendingAmbiguousMinute = undefined;
              bookingState.requestedTimeHhmm = undefined;
              bookingState.requestedTimeDisplay = undefined;
              bookingState.startTimeIso = undefined;
            } else if (resolvedTurnTime.status === 'AMBIGUOUS') {
              bookingState.awaitingTimeClarification = true;
              bookingState.pendingAmbiguousHour = resolvedTurnTime.hour12;
              bookingState.pendingAmbiguousMinute = resolvedTurnTime.minute;
              bookingState.requestedTimeHhmm = undefined;
              bookingState.requestedTimeDisplay = undefined;
              bookingState.startTimeIso = undefined;
              timeClarificationPrompt = resolvedTurnTime.clarificationQuestion;
            }

            if (
              turnAnySlotRequested &&
              !explicitSlotSelectionThisTurn &&
              !unavailableBothLabel &&
              !outOfRangeSlotMessage &&
              !timeClarificationPrompt
            ) {
              anySlotCheckNeeded = true;
            }

            if (turnDetailValidation.validationError) {
              assistantText = turnDetailValidation.validationError;
            } else {
              if (turnDetailValidation.updatedName) {
                bookingState.customerName = turnDetailValidation.updatedName;
                bookingState.awaitingCustomerName = false;
                bookingProgressMade = true;
              } else {
                const extractedName = this.extractCustomerName(
                  cleanTranscript,
                  Boolean(bookingState.awaitingCustomerName) && !hasSlotSelectionSignal && !turnDateProbe.isMentioned,
                  availableServiceNames
                );
                if (extractedName) {
                  const nameCheck = validateAndNormalizeCustomerName(extractedName);
                  if (nameCheck.valid && nameCheck.value) {
                    bookingState.customerName = nameCheck.value;
                    bookingState.awaitingCustomerName = false;
                    bookingProgressMade = true;
                  }
                }
              }

              if (turnDetailValidation.updatedPhone) {
                bookingState.customerPhone = turnDetailValidation.updatedPhone;
                bookingState.awaitingCustomerContact = false;
                bookingProgressMade = true;
              } else if (turnContactProbe.phone) {
                bookingState.customerPhone = turnContactProbe.phone;
                bookingState.awaitingCustomerContact = false;
                bookingProgressMade = true;
              }
              if (turnDetailValidation.updatedEmail) {
                bookingState.customerEmail = turnDetailValidation.updatedEmail;
                bookingState.awaitingCustomerContact = false;
                bookingProgressMade = true;
              } else if (turnContactProbe.email) {
                bookingState.customerEmail = turnContactProbe.email;
                bookingState.awaitingCustomerContact = false;
                bookingProgressMade = true;
              }
            }

            const contactUpdateOnlyWithoutSlot = Boolean(
              !turnDetailValidation.validationError &&
              (turnDetailValidation.updatedName ||
                turnDetailValidation.updatedPhone ||
                turnDetailValidation.updatedEmail) &&
              !turnDateProbe.isMentioned &&
              !hasSlotSelectionSignal &&
              !confirmedProposedSlotThisTurn &&
              !hasExplicitBookingVerb &&
              (bookingState.awaitingBookingConfirmation || !bookingState.startTimeIso)
            );

            // Date resolution & clarification handling (strict calendar + timezone validation)
            let calendarFailedMessage: string | null = null;
            let slotRejectedMessage: string | null = null;
            let checkedAvailabilityThisTurn = false;

            if (bookingState.awaitingDateClarification) {
              const isAffirmative = /\b(yes|yeah|yep|sure|that's right|correct|right|please|sounds good)\b/i.test(lower);
              if (isAffirmative && bookingState.pendingDateClarificationTarget) {
                bookingState.dateStr = bookingState.pendingDateClarificationTarget;
                bookingState.displayDate = bookingState.pendingDateClarificationDisplay;
                bookingState.awaitingDateClarification = false;
                bookingState.pendingDateClarificationTarget = undefined;
                bookingState.pendingDateClarificationDisplay = undefined;
                bookingState.availableSlots = undefined;
                bookingState.presentedSlots = undefined;
                bookingState.startTimeIso = undefined;
                bookingProgressMade = true;
              } else {
                const newDate = this.resolveRequestedDate(cleanTranscript, orgTimezone);
                if (newDate.isMentioned && newDate.isInvalid) {
                  bookingState.awaitingDateClarification = false;
                  bookingState.awaitingDate = true;
                  bookingState.pendingDateClarificationTarget = undefined;
                  bookingState.pendingDateClarificationDisplay = undefined;
                  assistantText = newDate.errorMessage!;
                } else if (newDate.isMentioned && !newDate.isAmbiguous) {
                  bookingState.dateStr = newDate.targetDateStr;
                  bookingState.displayDate = newDate.displayDate;
                  bookingState.awaitingDateClarification = false;
                  bookingState.availableSlots = undefined;
                  bookingState.presentedSlots = undefined;
                  bookingState.startTimeIso = undefined;
                  bookingProgressMade = true;
                } else if (newDate.isMentioned && newDate.isAmbiguous) {
                  bookingState.pendingDateClarificationTarget = newDate.targetDateStr;
                  bookingState.pendingDateClarificationDisplay = newDate.displayDate;
                  if (bookingState.serviceName) {
                    assistantText = newDate.clarificationQuestion!;
                  } else {
                    bookingState.awaitingDateClarification = false;
                  }
                } else {
                  bookingState.awaitingDateClarification = false;
                  bookingState.awaitingDate = true;
                }
              }
            } else {
              const explicitDate = this.resolveRequestedDate(cleanTranscript, orgTimezone);
              if (explicitDate.isMentioned) {
                if (explicitDate.isInvalid) {
                  bookingState.dateStr = undefined;
                  bookingState.displayDate = undefined;
                  bookingState.availableSlots = undefined;
                  bookingState.presentedSlots = undefined;
                  bookingState.startTimeIso = undefined;
                  bookingState.awaitingDate = true;
                  assistantText = explicitDate.errorMessage!;
                } else if (explicitDate.isAmbiguous) {
                  // Preserve ambiguous date while strictly establishing the service before clarifying it
                  bookingState.pendingDateClarificationTarget = explicitDate.targetDateStr;
                  bookingState.pendingDateClarificationDisplay = explicitDate.displayDate;
                  if (bookingState.serviceName) {
                    bookingState.awaitingDateClarification = true;
                    assistantText = explicitDate.clarificationQuestion!;
                  } else {
                    bookingState.awaitingDateClarification = false;
                    bookingState.awaitingServiceSelection = true;
                  }
                } else {
                  if (bookingState.dateStr !== explicitDate.targetDateStr) {
                    bookingState.dateStr = explicitDate.targetDateStr;
                    bookingState.displayDate = explicitDate.displayDate;
                    bookingState.availableSlots = undefined;
                    bookingState.presentedSlots = undefined;
                    bookingState.startTimeIso = undefined;
                    bookingProgressMade = true;
                  }
                  bookingState.pendingDateClarificationTarget = undefined;
                  bookingState.pendingDateClarificationDisplay = undefined;
                  bookingState.awaitingDate = false;
                }
              }
            }

            if (bookingProgressMade) {
              bookingState.lastPromptKey = undefined;
              bookingState.clarificationCount = 0;
            }

            // Strictly validate selected service ID against active catalog for this organization
            const bookingServiceValidation =
              bookingState.serviceName || bookingState.serviceId
                ? this.validateSelectedServiceInCatalog({
                  serviceName: bookingState.serviceName,
                  serviceId: bookingState.serviceId,
                  serviceIdByName,
                  activeServiceById,
                  ambiguousServiceNames,
                })
                : null;
            if (catalogMalformed) {
              assistantText = `I'm sorry, our service catalog configuration cannot be verified right now, so I cannot check availability or confirm an appointment. Please contact ${businessName} directly for assistance.`;
              bookingState = {};
            } else if (ambiguousTurnServiceSelection) {
              const spokenAmbiguous = independentTurnServiceMatches.slice(0, 3);
              bookingState.presentedServiceOrder = spokenAmbiguous;
              bookingState.serviceCatalogOfferedInClarification = true;
              bookingState.awaitingServiceSelection = true;
              bookingState.missingField = 'SERVICE';
              assistantText = `It sounds like you mentioned more than one service — did you mean ${spokenAmbiguous.join(' or ')}? Which one would you like to book?`;
            } else if (unavailablePresentedService || matchedInactiveServiceName) {
              const removedLabel = unavailablePresentedService || matchedInactiveServiceName!;
              const activeChoices = availableServiceNames.slice(0, 4);
              bookingState.serviceId = undefined;
              bookingState.serviceName = undefined;
              bookingState.durationMinutes = undefined;
              bookingState.servicePrice = undefined;
              bookingState.availableSlots = undefined;
              bookingState.startTimeIso = undefined;
              bookingState.timeStr = undefined;
              bookingState.awaitingSlotSelection = false;
              bookingState.awaitingCustomerName = false;
              bookingState.awaitingCustomerContact = false;
              if (activeChoices.length > 0) {
                bookingState.presentedServiceOrder = activeChoices;
                bookingState.serviceCatalogOfferedInClarification = true;
                bookingState.awaitingServiceSelection = true;
                bookingState.missingField = 'SERVICE';
                bookingState.pendingIntent = bookingState.pendingIntent || 'BOOKING';
                bookingState.bookingStatus = 'COLLECTING';
                assistantText = `I'm sorry, ${removedLabel} is no longer available. Our currently active services are ${activeChoices.join(', ')}. Which service would you like instead?`;
              } else {
                assistantText = `I'm sorry, ${removedLabel} is no longer available, and ${businessName} currently has no active services to schedule. Please contact ${businessName} directly for assistance.`;
                bookingState = {};
              }
            }

            if (!assistantText && bookingServiceValidation && !bookingServiceValidation.valid) {
              const serviceLabel = bookingState.serviceName || 'That service';
              const wasDeactivatedMidCall =
                Boolean(bookingState.serviceName) &&
                bookingServiceValidation.reason !== 'AMBIGUOUS_SERVICE_MATCH' &&
                !serviceIdByName.has(bookingState.serviceName!.toLowerCase()) &&
                !ambiguousServiceNames.has(bookingState.serviceName!.toLowerCase()) &&
                (inactiveServiceNamesMap.has(bookingState.serviceName!.toLowerCase()) ||
                  (Boolean(bookingState.serviceId) && inactiveServiceIds.has(bookingState.serviceId!)) ||
                  isGenuineServiceId(bookingState.serviceId));
              if (wasDeactivatedMidCall) {
                const activeChoices = availableServiceNames.slice(0, 4);
                bookingState.serviceId = undefined;
                bookingState.serviceName = undefined;
                bookingState.durationMinutes = undefined;
                bookingState.servicePrice = undefined;
                bookingState.availableSlots = undefined;
                bookingState.startTimeIso = undefined;
                bookingState.timeStr = undefined;
                bookingState.awaitingSlotSelection = false;
                bookingState.awaitingCustomerName = false;
                bookingState.awaitingCustomerContact = false;
                if (activeChoices.length > 0) {
                  bookingState.presentedServiceOrder = activeChoices;
                  bookingState.serviceCatalogOfferedInClarification = true;
                  bookingState.awaitingServiceSelection = true;
                  bookingState.missingField = 'SERVICE';
                  bookingState.pendingIntent = bookingState.pendingIntent || 'BOOKING';
                  bookingState.bookingStatus = 'COLLECTING';
                  assistantText = `I'm sorry, ${serviceLabel} is no longer available. Our currently active services are ${activeChoices.join(', ')}. Which service would you like instead?`;
                } else {
                  assistantText = `I'm sorry, ${serviceLabel} is no longer available, and ${businessName} currently has no active services to schedule. Please contact ${businessName} directly for assistance.`;
                  bookingState = {};
                }
              } else {
                assistantText =
                  bookingServiceValidation.reason === 'AMBIGUOUS_SERVICE_MATCH'
                    ? `I'm sorry, there are multiple active catalog entries matching ${serviceLabel} in our booking system, so I cannot determine which one to schedule. Please contact ${businessName} directly for assistance.`
                    : `I'm sorry, ${serviceLabel} is missing a valid service configuration in our booking system right now, so I cannot check availability or confirm an appointment. Please contact ${businessName} directly for assistance.`;
                bookingState = {};
              }
            }

            if (!assistantText && bookingState.serviceName && timeClarificationPrompt) {
              assistantText = timeClarificationPrompt;
            }

            // Verify real calendar availability when a verified service + confirmed date exist and either
            // no slots are cached yet OR the caller is making a time/slot selection from an earlier turn's slots
            const shouldRefreshAvailabilityForSelection =
              Boolean(bookingState.availableSlots) &&
              !checkedAvailabilityThisTurn &&
              (explicitSlotSelectionThisTurn || anySlotCheckNeeded || Boolean(unavailableBothLabel));
            if (
              !assistantText &&
              bookingServiceValidation &&
              bookingServiceValidation.valid &&
              bookingState.dateStr &&
              (!bookingState.availableSlots || shouldRefreshAvailabilityForSelection)
            ) {
              const targetDuration =
                bookingState.durationMinutes ??
                serviceDurationByName.get(bookingServiceValidation.serviceName.toLowerCase());
              toolExecuted = 'check_calendar_availability';
              const avail = await this.fetchVerifiedAvailability({
                callId,
                organizationId,
                dateStr: bookingState.dateStr,
                serviceId: bookingServiceValidation.serviceId,
                serviceName: bookingServiceValidation.serviceName,
                staffId: bookingState.staffId,
                durationMinutes: targetDuration,
              });
              toolResult = avail.raw || { error: avail.error };
              if (!avail.ok) {
                calendarFailedMessage = `I'm sorry, I am currently unable to check our calendar availability. Your appointment has NOT been booked. Please contact ${businessName} directly to schedule.`;
                bookingState = {};
              } else if (!avail.hasAvailableSlots) {
                calendarFailedMessage = `There are no available appointment slots on ${bookingState.displayDate || bookingState.dateStr}. Would another date work for you?`;
                bookingState.dateStr = undefined;
                bookingState.displayDate = undefined;
                bookingState.availableSlots = undefined;
                bookingState.presentedSlots = undefined;
                bookingState.startTimeIso = undefined;
                bookingState.requestedTimeHhmm = undefined;
                bookingState.requestedTimeDisplay = undefined;
              } else {
                bookingState.availableSlots = avail.slots;
                bookingState.presentedSlots = avail.slots.slice(0, 3);
                checkedAvailabilityThisTurn = true;
              }
            }

            // Match / validate requested time, flexible "any one of them" selection, or reject unavailable times
            if (!assistantText && !calendarFailedMessage && bookingState.availableSlots) {
              const offered = bookingState.availableSlots.slice(0, 3).map((s) => s.displayTime).join(', ');
              if (outOfRangeSlotMessage) {
                slotRejectedMessage = outOfRangeSlotMessage;
                bookingState.awaitingSlotSelection = true;
              } else if (bookingState.pendingTimeRange && bookingState.dateStr) {
                const activeRange = bookingState.pendingTimeRange;
                bookingState.pendingTimeRange = undefined;
                const rangeOutcome = this.applyTimeRangeResolution({
                  slots: bookingState.availableSlots,
                  range: activeRange,
                  bookingState,
                  displayDate: bookingState.displayDate || bookingState.dateStr,
                  serviceName: bookingState.serviceName,
                  timeZone: orgTimezone,
                });
                if (!rangeOutcome.earliestMatched || !rangeOutcome.preferEarliest) {
                  slotRejectedMessage = rangeOutcome.assistantText;
                }
              } else if (unavailableBothLabel) {
                slotRejectedMessage = `I'm sorry, ${unavailableBothLabel} is not available on ${bookingState.displayDate || bookingState.dateStr}. Available times include ${offered}. Which of those times would you prefer?`;
                bookingState.awaitingSlotSelection = true;
              } else if (anySlotCheckNeeded) {
                if (bookingState.startTimeIso) {
                  const retainedSlot = bookingState.availableSlots.find((s) => s.startTime === bookingState.startTimeIso);
                  if (retainedSlot) {
                    bookingState.startTimeIso = retainedSlot.startTime;
                    bookingState.timeStr = retainedSlot.displayTime;
                    bookingState.awaitingSlotSelection = false;
                    bookingState.lastPromptKey = undefined;
                    bookingState.clarificationCount = 0;
                    bookingProgressMade = true;
                  } else {
                    const prevLabel = bookingState.timeStr || bookingState.requestedTimeDisplay || 'that previously selected time';
                    bookingState.startTimeIso = undefined;
                    bookingState.timeStr = undefined;
                    bookingState.requestedTimeHhmm = undefined;
                    bookingState.requestedTimeDisplay = undefined;
                    bookingState.awaitingSlotSelection = true;
                    slotRejectedMessage = `I'm sorry, ${prevLabel} is no longer available for ${bookingState.serviceName} on ${bookingState.displayDate || bookingState.dateStr}. Available times now include ${offered}. Which of those times would you prefer?`;
                  }
                } else {
                  const preferredSource =
                    bookingState.presentedSlots && bookingState.presentedSlots.length > 0
                      ? bookingState.presentedSlots.filter((ps) =>
                        bookingState.availableSlots!.some((as) => as.startTime === ps.startTime)
                      )
                      : bookingState.availableSlots;
                  const chosenSlot = preferredSource[0] || bookingState.availableSlots[0];
                  if (chosenSlot) {
                    const chosenDt = new Date(chosenSlot.startTime);
                    if (!isNaN(chosenDt.getTime())) {
                      const lp = getLocalDateParts(chosenDt, orgTimezone);
                      bookingState.requestedTimeHhmm = `${pad2Time(lp.hour)}:${pad2Time(lp.minute)}`;
                    }
                    bookingState.requestedTimeDisplay = chosenSlot.displayTime;
                    bookingState.startTimeIso = chosenSlot.startTime;
                    bookingState.timeStr = chosenSlot.displayTime;
                    bookingState.awaitingSlotSelection = false;
                    bookingState.lastPromptKey = undefined;
                    bookingState.clarificationCount = 0;
                    bookingState.bookingAttempted = true;
                    bookingProgressMade = true;
                    if (bookingState.intakeSubmitted) {
                      bookingState.awaitingBookingConfirmation = true;
                    }
                  }
                }
              } else if (!bookingState.startTimeIso && bookingState.requestedTimeHhmm && bookingState.requestedTimeDisplay && bookingState.dateStr) {
                const [reqH, reqM] = bookingState.requestedTimeHhmm.split(':').map(Number);
                const zonedTarget = zonedLocalTimeToUtc(bookingState.dateStr, reqH, reqM, orgTimezone);

                if (!zonedTarget.ok) {
                  slotRejectedMessage =
                    zonedTarget.reason === 'NONEXISTENT_DST_TIME'
                      ? `${bookingState.requestedTimeDisplay} on ${bookingState.displayDate || bookingState.dateStr} does not exist due to Daylight Saving Time in ${orgTimezone}. Available times include ${offered}. Which of those times would you prefer?`
                      : `That requested date or time is invalid. Available times include ${offered}.`;
                  bookingState.requestedTimeHhmm = undefined;
                  bookingState.requestedTimeDisplay = undefined;
                  bookingState.awaitingSlotSelection = true;
                } else if (zonedTarget.isAmbiguous) {
                  bookingState.awaitingDstClarification = true;
                  bookingState.pendingDstOptions = zonedTarget.options;
                  slotRejectedMessage = `Because Daylight Saving Time ends on ${bookingState.displayDate || bookingState.dateStr}, ${bookingState.requestedTimeDisplay} occurs twice (${zonedTarget.options.map((o, idx) => `${idx === 0 ? 'earlier' : 'later'} occurrence ${o.offsetLabel}`).join(' or ')}). Which occurrence would you prefer?`;
                } else {
                  const matchedSlot = this.matchAvailableSlot(
                    bookingState.availableSlots,
                    {
                      hhmm: bookingState.requestedTimeHhmm,
                      displayTime: bookingState.requestedTimeDisplay,
                      targetUtcIso: zonedTarget.utcIso,
                    },
                    orgTimezone
                  );
                  if (matchedSlot) {
                    bookingState.startTimeIso = matchedSlot.startTime;
                    bookingState.timeStr = matchedSlot.displayTime;
                    bookingState.awaitingSlotSelection = false;
                    bookingState.lastPromptKey = undefined;
                    bookingState.clarificationCount = 0;
                    bookingState.bookingAttempted = true;
                    bookingProgressMade = true;
                    if (bookingState.intakeSubmitted) {
                      bookingState.awaitingBookingConfirmation = true;
                    }
                  } else {
                    slotRejectedMessage = `I'm sorry, ${bookingState.requestedTimeDisplay} is not available on ${bookingState.displayDate || bookingState.dateStr}. Available times include ${offered}. Which of those times would you prefer?`;
                    bookingState.requestedTimeHhmm = undefined;
                    bookingState.requestedTimeDisplay = undefined;
                    bookingState.awaitingSlotSelection = true;
                    bookingState.lastFailureReason = `Requested time ${bookingState.requestedTimeDisplay} was unavailable.`;
                  }
                }
              }
            }

            if (calendarFailedMessage) {
              assistantText = calendarFailedMessage;
            } else if (slotRejectedMessage) {
              assistantText = slotRejectedMessage;
            } else if (!assistantText) {
              // Strictly establish service BEFORE clarifying dates, checking availability, or offering time slots
              if (!bookingState.serviceName || !bookingState.serviceId) {
                if (availableServiceNames.length > 0) {
                  bookingState.awaitingServiceSelection = true;
                  bookingState.awaitingDate = false;
                  bookingState.awaitingDateClarification = false;
                  bookingState.pendingIntent = bookingState.pendingIntent || 'BOOKING';
                  bookingState.missingField = 'SERVICE';
                  bookingState.bookingStatus = 'COLLECTING';
                  const retainedDateLabel = bookingState.displayDate || bookingState.pendingDateClarificationDisplay;
                  assistantText = this.buildMissingServicePrompt({
                    mode: 'BOOKING',
                    bookingState,
                    availableServiceNames,
                    retainedDateLabel,
                    outOfRangeOrdinal: outOfRangeServiceOrdinal,
                  });
                } else {
                  assistantText = `I cannot complete the booking because ${businessName} has not configured its bookable services yet.`;
                  bookingState = {};
                }
              } else if (!bookingState.dateStr) {
                if (bookingState.pendingDateClarificationTarget && bookingState.pendingDateClarificationDisplay) {
                  bookingState.awaitingDateClarification = true;
                  bookingState.awaitingServiceSelection = false;
                  bookingState.missingField = 'DATE';
                  bookingState.bookingStatus = 'COLLECTING';
                  assistantText = `Would that be ${bookingState.pendingDateClarificationDisplay} for ${bookingState.serviceName}?`;
                } else {
                  bookingState.awaitingDate = true;
                  bookingState.awaitingServiceSelection = false;
                  bookingState.pendingIntent = bookingState.pendingIntent || 'BOOKING';
                  bookingState.missingField = 'DATE';
                  bookingState.bookingStatus = 'COLLECTING';
                  if (bookingState.lastPromptKey === 'BOOK_MISSING_DATE' || bookingState.lastPromptKey === 'AVAIL_MISSING_DATE') {
                    bookingState.clarificationCount = (bookingState.clarificationCount || 1) + 1;
                    assistantText = `For ${bookingState.serviceName}, please share the calendar date or day you have in mind so I can check our live schedule.`;
                  } else {
                    bookingState.lastPromptKey = 'BOOK_MISSING_DATE';
                    bookingState.clarificationCount = 1;
                    assistantText = `Which date would you prefer?`;
                  }
                }
              } else if (!bookingState.startTimeIso && bookingState.availableSlots) {
                bookingState.presentedSlots = bookingState.availableSlots.slice(0, 3);
                bookingState.awaitingSlotSelection = true;
                bookingState.missingField = 'TIME';
                bookingState.bookingStatus = 'AWAITING_SLOT';
                bookingState.pendingIntent = 'BOOKING';
                const displayTimes = bookingState.presentedSlots.map((s) => s.displayTime).join(', ');
                assistantText = `We have openings for ${bookingState.serviceName} on ${bookingState.displayDate || bookingState.dateStr} at ${displayTimes}. Which time works best for you?`;
              } else if (!bookingState.customerName) {
                bookingState.awaitingCustomerName = true;
                bookingState.missingField = 'CUSTOMER_NAME';
                bookingState.bookingStatus = 'AWAITING_DETAILS';
                if (bookingState.lastPromptKey === 'BOOK_MISSING_NAME') {
                  bookingState.clarificationCount = (bookingState.clarificationCount || 1) + 1;
                  assistantText = `Sorry, I didn't catch your name — could you please spell or state your full name for ${bookingState.serviceName}?`;
                } else {
                  bookingState.lastPromptKey = 'BOOK_MISSING_NAME';
                  bookingState.clarificationCount = 1;
                  assistantText = `Great, I have ${bookingState.serviceName} on ${bookingState.displayDate || bookingState.dateStr} at ${bookingState.timeStr}. May I have your full name for the appointment, please?`;
                }
              } else if (!bookingState.customerPhone && !bookingState.customerEmail) {
                bookingState.awaitingCustomerContact = true;
                bookingState.missingField = 'CUSTOMER_CONTACT';
                bookingState.bookingStatus = 'AWAITING_DETAILS';
                if (bookingState.lastPromptKey === 'BOOK_MISSING_CONTACT') {
                  bookingState.clarificationCount = (bookingState.clarificationCount || 1) + 1;
                  assistantText = `Sorry, I still need a phone number or email address for ${bookingState.customerName} to send your confirmation.`;
                } else {
                  bookingState.lastPromptKey = 'BOOK_MISSING_CONTACT';
                  bookingState.clarificationCount = 1;
                  assistantText = `Thank you, ${bookingState.customerName}. What is the best phone number or email address to reach you at?`;
                }
              } else if (contactUpdateOnlyWithoutSlot) {
                const updatedParts: string[] = [];
                if (turnDetailValidation.updatedName) updatedParts.push(`name (${bookingState.customerName})`);
                if (turnDetailValidation.updatedPhone) updatedParts.push(`phone number (${bookingState.customerPhone})`);
                if (turnDetailValidation.updatedEmail) updatedParts.push(`email (${bookingState.customerEmail})`);
                const nextQuestion = bookingState.awaitingBookingConfirmation && bookingState.timeStr
                  ? `Would you like me to go ahead and confirm your ${bookingState.serviceName} appointment on ${bookingState.displayDate || bookingState.dateStr} at ${bookingState.timeStr}?`
                  : !bookingState.dateStr
                    ? `Which date would you prefer for ${bookingState.serviceName}?`
                    : bookingState.presentedSlots?.length
                      ? `Which time works best for you on ${bookingState.displayDate || bookingState.dateStr}?`
                      : `How would you like to proceed with your ${bookingState.serviceName} appointment?`;
                assistantText = `Got it, I've updated your ${updatedParts.join(' and ')}. ${nextQuestion}`;
              } else if (bookingState.awaitingBookingConfirmation && bookingState.startTimeIso && !confirmedProposedSlotThisTurn) {
                bookingState.bookingStatus = 'AWAITING_DETAILS';
                assistantText = `Would you like me to confirm your ${bookingState.serviceName} appointment on ${bookingState.displayDate || bookingState.dateStr} at ${bookingState.timeStr}?`;
              } else {
                // All details present -> REVALIDATE live availability & exact configured service duration right before insert
                // whenever availability came from a prior turn.
                const resolvedDurationMinutes =
                  bookingState.durationMinutes ??
                  serviceDurationByName.get(bookingState.serviceName.toLowerCase()) ??
                  30;

                let freshAvail: {
                  ok: boolean;
                  hasAvailableSlots: boolean;
                  slots: Array<{ startTime: string; endTime?: string; displayTime: string }>;
                  raw?: any;
                  error?: string;
                };
                if (checkedAvailabilityThisTurn) {
                  freshAvail = {
                    ok: true,
                    hasAvailableSlots: Boolean(bookingState.availableSlots && bookingState.availableSlots.length > 0),
                    slots: bookingState.availableSlots || [],
                  };
                } else {
                  freshAvail = await this.fetchVerifiedAvailability({
                    callId,
                    organizationId,
                    dateStr: bookingState.dateStr,
                    serviceId: bookingState.serviceId,
                    serviceName: bookingState.serviceName,
                    staffId: bookingState.staffId,
                    durationMinutes: resolvedDurationMinutes,
                  });
                }

                let slotStillValid = Boolean(
                  freshAvail.ok &&
                  freshAvail.hasAvailableSlots &&
                  freshAvail.slots.some((s) => s.startTime === bookingState.startTimeIso)
                );
                if (
                  !slotStillValid &&
                  freshAvail.ok &&
                  freshAvail.hasAvailableSlots &&
                  bookingState.intakeSubmitted &&
                  bookingState.startTimeIso &&
                  !bookingState.staffId
                ) {
                  slotStillValid = await AppointmentService.isExactSlotAvailable({
                    organizationId,
                    startTimeIso: bookingState.startTimeIso,
                    durationMinutes: resolvedDurationMinutes,
                  });
                }

                if (!freshAvail.ok) {
                  toolExecuted = 'check_calendar_availability';
                  toolResult = freshAvail.raw || { error: freshAvail.error };
                  assistantText = `I'm sorry, I am currently unable to verify calendar availability before confirming. Your appointment has NOT been booked. Please contact ${businessName} directly.`;
                  bookingState = {};
                } else if (!slotStillValid) {
                  toolExecuted = 'check_calendar_availability';
                  toolResult = freshAvail.raw || { error: freshAvail.error };
                  bookingState.availableSlots = freshAvail.slots;
                  bookingState.presentedSlots = freshAvail.slots.slice(0, 3);
                  bookingState.startTimeIso = undefined;
                  bookingState.requestedTimeHhmm = undefined;
                  bookingState.requestedTimeDisplay = undefined;
                  bookingState.timeStr = undefined;
                  bookingState.awaitingSlotSelection = true;

                  if (!freshAvail.hasAvailableSlots || freshAvail.slots.length === 0) {
                    assistantText = `I'm sorry, ${bookingState.displayDate || bookingState.dateStr} is no longer available for a ${bookingState.serviceName}. Would you like me to check another date?`;
                    bookingState.dateStr = undefined;
                    bookingState.displayDate = undefined;
                    bookingState.availableSlots = undefined;
                    bookingState.presentedSlots = undefined;
                    bookingState.awaitingSlotSelection = false;
                    bookingState.awaitingDate = true;
                  } else {
                    const offered = freshAvail.slots.slice(0, 3).map((s) => s.displayTime).join(', ');
                    assistantText = `I'm sorry, that time is no longer available for ${bookingState.serviceName}. Available times on ${bookingState.displayDate || bookingState.dateStr} now include ${offered}. Which of those times would you prefer?`;
                  }
                } else {
                  const finalServiceValidation = this.validateSelectedServiceInCatalog({
                    serviceName: bookingState.serviceName,
                    serviceId: bookingState.serviceId,
                    serviceIdByName,
                    activeServiceById,
                    ambiguousServiceNames,
                  });
                  if (!finalServiceValidation.valid) {
                    const serviceLabel = bookingState.serviceName || 'The selected service';
                    assistantText =
                      finalServiceValidation.reason === 'AMBIGUOUS_SERVICE_MATCH'
                        ? `I'm sorry, there are multiple active catalog entries matching ${serviceLabel} in our booking system, so your appointment has NOT been booked. Please contact ${businessName} directly.`
                        : `I'm sorry, ${serviceLabel} is missing a valid service configuration in our booking system right now, so your appointment has NOT been booked. Please contact ${businessName} directly.`;
                    bookingState = {};
                  } else {
                    toolExecuted = 'book_appointment';
                    try {
                      const bookingRes = await VoiceService.executeVoiceTool({
                        callId,
                        toolName: 'book_appointment',
                        args: {
                          serviceId: finalServiceValidation.serviceId,
                          serviceName: finalServiceValidation.serviceName,
                          durationMinutes: resolvedDurationMinutes,
                          customerName: bookingState.customerName,
                          customerPhone: bookingState.customerPhone,
                          customerEmail: bookingState.customerEmail,
                          startTime: bookingState.startTimeIso,
                          date: bookingState.dateStr,
                          time: bookingState.timeStr,
                          staffId: bookingState.staffId,
                          deferPostBookingSideEffects: true,
                        },
                        organizationId,
                      });
                      toolResult = bookingRes;

                      const apptId = bookingRes?.appointmentId || bookingRes?.id;
                      if (bookingRes && bookingRes.success && apptId) {
                        const confirmedDisplayDate = bookingState.displayDate || bookingState.dateStr;
                        const confirmedTimeStr = bookingState.timeStr;
                        bookingState.bookingStatus = 'CONFIRMED';
                        bookingState.bookingConfirmed = true;
                        bookingState.appointmentId = apptId;
                        bookingState.serviceId = finalServiceValidation.serviceId;
                        bookingState.serviceName = finalServiceValidation.serviceName;
                        bookingState.displayDate = confirmedDisplayDate;
                        bookingState.awaitingBookingConfirmation = false;
                        bookingState.awaitingSlotSelection = false;
                        bookingState.awaitingServiceSelection = false;
                        bookingState.awaitingDate = false;
                        bookingState.awaitingDateClarification = false;
                        bookingState.awaitingTimeClarification = false;
                        bookingState.awaitingDstClarification = false;
                        bookingState.awaitingCustomerName = false;
                        bookingState.awaitingCustomerContact = false;
                        bookingState.missingField = null;
                        bookingState.pendingIntent = null;
                        bookingState.lastPromptKey = undefined;
                        bookingState.clarificationCount = 0;
                        this.confirmedSessions.set(sessionScopeKey, {
                          appointmentId: apptId,
                          serviceName: finalServiceValidation.serviceName,
                          serviceId: finalServiceValidation.serviceId,
                          displayDate: confirmedDisplayDate,
                          timeStr: confirmedTimeStr,
                          customerName: bookingState.customerName,
                          status: 'CONFIRMED',
                        });
                        // Speak concise, natural confirmation without raw UUID so Aura TTS plays immediately without timing out
                        assistantText = `Your ${finalServiceValidation.serviceName} appointment is confirmed for ${confirmedDisplayDate} at ${confirmedTimeStr}. We look forward to seeing you!`;
                      } else {
                        const freshAfterErr = await this.fetchVerifiedAvailability({
                          callId,
                          organizationId,
                          dateStr: bookingState.dateStr,
                          serviceId: finalServiceValidation.serviceId,
                          serviceName: finalServiceValidation.serviceName,
                          staffId: bookingState.staffId,
                          durationMinutes: resolvedDurationMinutes,
                        });
                        if (freshAfterErr.ok && freshAfterErr.hasAvailableSlots && freshAfterErr.slots.length > 0) {
                          bookingState.availableSlots = freshAfterErr.slots;
                          bookingState.presentedSlots = freshAfterErr.slots.slice(0, 3);
                          bookingState.startTimeIso = undefined;
                          bookingState.timeStr = undefined;
                          bookingState.requestedTimeHhmm = undefined;
                          bookingState.requestedTimeDisplay = undefined;
                          bookingState.awaitingSlotSelection = true;
                          const offeredAfterErr = bookingState.presentedSlots.map((s) => s.displayTime).join(', ');
                          assistantText = `I'm sorry, your appointment could NOT be booked: ${bookingRes?.error || 'The slot is unavailable'}. Your appointment has NOT been booked. Available times on ${bookingState.displayDate || bookingState.dateStr} include ${offeredAfterErr}. Which of those times would you prefer?`;
                        } else {
                          assistantText = `I'm sorry, your appointment could NOT be booked: ${bookingRes?.error || 'The slot is unavailable'}. Your appointment has NOT been booked.`;
                          bookingState = {};
                        }
                      }
                    } catch {
                      assistantText = `I'm sorry, an error occurred while scheduling. Your appointment has NOT been booked. Please contact ${businessName} directly.`;
                      bookingState = {};
                    }
                  }
                }
              }
            }
          }
        }
        // ── Step G: General Information & Service Queries (Strictly Tenant-Grounded, Zero Fabrication) ──
        else {
          const isUnknownService = this.isUnofferedServiceQuery(
            lower,
            availableServiceNames,
            servicesListText,
            knowledgeContext,
            businessType
          );

          if (isUnknownService) {
            if (availableServiceNames.length > 0) {
              const spokenChoices = availableServiceNames.slice(0, 3);
              bookingState.presentedServiceOrder = spokenChoices;
              assistantText = `${businessName} does not offer that service. Our available services include ${spokenChoices.join(', ')}.`;
            } else {
              assistantText = `${businessName} does not list that service in its configured offerings.`;
            }
          } else if (matchedInactiveServiceName) {
            const activeChoices = availableServiceNames.slice(0, 4);
            if (activeChoices.length > 0) {
              bookingState.presentedServiceOrder = activeChoices;
              assistantText = `${businessName} no longer offers ${matchedInactiveServiceName}. Our currently active services are ${activeChoices.join(', ')}.`;
            } else {
              assistantText = `${businessName} no longer offers ${matchedInactiveServiceName}.`;
            }
          } else {
            const buildGroundedFallback = (): string => {
              if (/\b(popular|most\s+requested|best\s+seller|top\s+service|favorite)\b/i.test(lower)) {
                const popularChunk = knowledgeChunks.find((c) =>
                  /\b(popular|most\s+requested|best\s+seller|top\s+service|favorite|most\s+common)\b/i.test(c.chunkContent)
                );
                if (popularChunk) return popularChunk.chunkContent;
                return `${businessName} has not provided information about which service is most popular yet. I can share our available services and pricing if you'd like.`;
              }
              if (/\b(who\s+created\s+you|who\s+made\s+you|who\s+built\s+you|who\s+developed\s+you|who\s+are\s+you)\b/i.test(lower)) {
                const creatorChunk = knowledgeChunks.find((c) =>
                  /\b(created|built|developed|onceclic|luna|team|ai\s+receptionist)\b/i.test(c.chunkContent)
                );
                if (creatorChunk && /\b(created|built|developed)\b/i.test(creatorChunk.chunkContent)) {
                  return creatorChunk.chunkContent;
                }
                if (/\bwho\s+are\s+you\b/i.test(lower)) {
                  return `I am ${agentName}, the AI receptionist for ${businessName}. How can I help you today?`;
                }
                return `I am ${agentName}, ${businessName}'s AI receptionist powered by ONCEClic. How can I assist you today?`;
              }
              if (/\b(hour|open|opening|close|closing|when are you)\b/.test(lower)) {
                if (hoursSummary) return `${businessName} operating hours are ${hoursSummary}.`;
                const hourChunk = knowledgeChunks.find((c) => /\b(am|pm|open|hours|monday|tuesday|wednesday|thursday|friday|saturday|sunday|daily|\d{1,2}:\d{2})\b/i.test(c.chunkContent));
                if (hourChunk) return hourChunk.chunkContent;
                return `${businessName} has not provided opening hours in its settings or knowledge base yet.`;
              }
              if (/\b(location|located|address|where are you|where is)\b/.test(lower)) {
                if (businessAddress) return `${businessName} is located at ${businessAddress}.`;
                const addrChunk = knowledgeChunks.find((c) => /\b(street|st\.?|avenue|ave\.?|blvd|road|rd\.?|suite|located|location|address|floor|city|building|tower|drive|dr\.?|lane|way)\b/i.test(c.chunkContent));
                if (addrChunk) return addrChunk.chunkContent;
                return `${businessName} has not provided a physical address in its settings or knowledge base yet.`;
              }
              if (/\b(phone|telephone|call|number|email|e-mail|website|url|reach|contact)\b/.test(lower)) {
                const contactParts: string[] = [];
                if (org.phone?.trim()) contactParts.push(`phone ${org.phone.trim()}`);
                if (org.email?.trim()) contactParts.push(`email ${org.email.trim()}`);
                if (org.website?.trim()) contactParts.push(`website ${org.website.trim()}`);
                if (contactInstructions) contactParts.push(contactInstructions);
                if (contactParts.length > 0) {
                  return `You can reach ${businessName} via ${contactParts.join(', ')}.`;
                }
                const contactChunk = knowledgeChunks.find((c) => /\b(phone|call|email|website|contact|reach)\b/i.test(c.chunkContent));
                if (contactChunk) return contactChunk.chunkContent;
                return `${businessName} has not provided contact details in its settings or knowledge base yet.`;
              }
              if (/\b(policy|policies|cancel|cancellation|refund|deposit|reschedul)\b/.test(lower)) {
                if (/\b(cancel|cancellation|reschedul|no-show)\b/.test(lower) && cancellationPolicy) {
                  return `${businessName} policy: ${cancellationPolicy}`;
                }
                const stopWords = new Set(['what', 'your', 'policy', 'policies', 'about', 'tell', 'please', 'does', 'have']);
                const topicWords = lower.split(/\W+/).filter((w) => w.length > 2 && !stopWords.has(w));
                if (topicWords.length > 0) {
                  const topicChunk = knowledgeChunks.find((c) =>
                    topicWords.some((tw) => c.chunkContent.toLowerCase().includes(tw))
                  );
                  if (topicChunk) return topicChunk.chunkContent;
                }
                if (cancellationPolicy) return `${businessName} policy: ${cancellationPolicy}`;
                const policyChunk = knowledgeChunks.find((c) => /\b(policy|cancel|refund|deposit|notice|fee|reschedul)\b/i.test(c.chunkContent));
                if (policyChunk) return policyChunk.chunkContent;
                return `${businessName} has not provided cancellation or business policy details in its settings or knowledge base yet.`;
              }
              if (/\b(how long|duration|minutes|mins|take|takes)\b/.test(lower)) {
                const matchedServiceName =
                  matchedTurnService ||
                  availableServiceNames.find((name) => lower.includes(name.toLowerCase()));
                if (matchedServiceName) {
                  const dur = serviceDurationByName.get(matchedServiceName.toLowerCase());
                  if (dur) {
                    return `${matchedServiceName} at ${businessName} takes ${dur} minutes.`;
                  }
                }
                if (servicesSummaryList.length > 0) {
                  return `${businessName} offers ${servicesSummaryList.join(', ')}.`;
                }
                if (knowledgeChunks.length > 0) return knowledgeChunks[0].chunkContent;
                return `${businessName} has not provided service duration details yet.`;
              }
              if (/\b(service|services|offer|menu|price|prices|pricing|cost|how much|fee)\b/.test(lower)) {
                const contextualService =
                  matchedTurnService ||
                  (/\bthis\s+service\b/i.test(lower) ? bookingState.serviceName : undefined);
                if (contextualService) {
                  const priceVal = servicePriceByName.get(contextualService.toLowerCase());
                  const durVal = serviceDurationByName.get(contextualService.toLowerCase());
                  if (priceVal !== undefined) {
                    return `${contextualService} at ${businessName} is $${priceVal}${durVal ? ` (${durVal} minutes)` : ''}.`;
                  }
                }
                if (servicesSummaryList.length > 0) {
                  return `${businessName} offers ${servicesSummaryList.join(', ')}.`;
                }
                if (knowledgeChunks.length > 0) return knowledgeChunks[0].chunkContent;
                return `${businessName} has not provided service or pricing details yet.`;
              }
              if (lower.includes('bridal') && !knowledgeContext.toLowerCase().includes('bridal') && !servicesListText.toLowerCase().includes('bridal')) {
                return `${businessName} has not provided specific details for bridal hairstyling in our notes, and I would be happy to check with the team for you.`;
              }
              if (/^(hi|hello|hey|good\s+(morning|afternoon|evening)|how\s+are\s+you)(\b|[\s,!?.])*$/i.test(lower) || /\bhow are you\b/i.test(lower)) {
                if (/\bhow are you\b/i.test(lower)) {
                  return `I'm doing wonderfully, thank you for asking! How can I help you with ${businessName} today?`;
                }
                return `Hi there! How can I assist you with ${businessName} today?`;
              }
              if (/\b(thanks|thank you|appreciate it)\b/i.test(lower)) {
                return `You're very welcome! Is there anything else I can help you with?`;
              }
              const kbStopWords = new Set(['what', 'when', 'where', 'which', 'would', 'could', 'should', 'there', 'their', 'about', 'have', 'does', 'your', 'with', 'that', 'this', 'from', 'they', 'here', 'tell', 'know', 'just', 'like', 'please']);
              const kbQueryWords = lower.split(/\W+/).filter((w) => w.length >= 3 && !kbStopWords.has(w));
              if (kbQueryWords.length > 0) {
                const matchingChunk = knowledgeChunks.find((c) =>
                  kbQueryWords.some((qw) => c.chunkContent.toLowerCase().includes(qw))
                );
                if (matchingChunk) {
                  return matchingChunk.chunkContent;
                }
              }
              const looksLikeGenuineQuestion =
                cleanTranscript.includes('?') ||
                /^(what|when|where|who|why|how|do|does|did|can|could|would|will|are|is|tell|explain|show)\b/i.test(lower);
              if (looksLikeGenuineQuestion) {
                return `That information has not been provided by ${businessName} yet. How else may I help you?`;
              }
              return `Sorry, I didn't quite catch that. Could you please repeat?`;
            };

            const promptMessages: ChatMessageParam[] = [
              {
                role: 'system',
                content: `You are ${agentName}, the professional and friendly AI Receptionist for ${businessName}.
BUSINESS PROFILE:
Name: ${businessName}
Type: ${org.business_type || 'Not specified'}
Timezone: ${org.timezone || 'UTC'}
Physical Address: ${businessAddress || 'NOT PROVIDED'}
Phone: ${org.phone || 'NOT PROVIDED'}
Email: ${org.email || 'NOT PROVIDED'}
Website: ${org.website || 'NOT PROVIDED'}
Operating Hours: ${hoursSummary || 'NOT PROVIDED'}
Cancellation Policy: ${cancellationPolicy || 'NOT PROVIDED'}
Contact Instructions: ${contactInstructions || 'NOT PROVIDED'}

OFFICIALLY CONFIGURED SERVICES:
${servicesListText}

VERIFIED BUSINESS KNOWLEDGE & POLICIES:
${knowledgeContext || 'No additional documents or FAQ notes configured.'}
${(isBookingInProgress || bookingState.customerName || bookingState.serviceName || confirmedSessionBooking)
                    ? `\nVALIDATED SESSION & BOOKING CONTEXT (PRESERVE UNLESS CUSTOMER EXPLICITLY CHANGES IT — DO NOT RE-ASK FOR THESE ALREADY PROVIDED FIELDS): Customer Name=${bookingState.customerName || confirmedSessionBooking?.customerName || 'not provided'}, Phone=${bookingState.customerPhone ? 'provided' : 'not provided'}, Email=${bookingState.customerEmail ? 'provided' : 'not provided'}, Service=${bookingState.serviceName || confirmedSessionBooking?.serviceName || 'not yet chosen'}${bookingState.servicePrice !== undefined ? ` ($${bookingState.servicePrice})` : ''}, Date=${bookingState.displayDate || bookingState.dateStr || confirmedSessionBooking?.displayDate || 'not yet chosen'}, Time=${bookingState.timeStr || bookingState.requestedTimeDisplay || confirmedSessionBooking?.timeStr || 'not yet chosen'}${confirmedSessionBooking ? `, BOOKING STATUS=CONFIRMED (${confirmedSessionBooking.serviceName} on ${confirmedSessionBooking.displayDate || 'scheduled date'} at ${confirmedSessionBooking.timeStr || 'scheduled time'})` : ''}. Answer the caller's current question directly first without repeating previous booking prompts.`
                    : ''
                  }

CRITICAL RESPONSE RULES:
1. Provide ONE concise, conversational spoken answer (1-3 sentences maximum).
2. CONVERSATION CONTINUITY: This is an ongoing conversation. DO NOT repeat your greeting ("Hello / Welcome to...") after the first turn. DO NOT repeat the entire service list unless explicitly requested. Answer follow-up questions directly using conversational context. If the caller greets you again or asks how you are, reply warmly in 1 brief sentence and ask how you can help.
3. STRICT TENANT GROUNDING: Answer ONLY from ${businessName}'s profile, configured services, hours, policies, and verified knowledge above. NEVER invent hours, addresses, prices, services, popularity rankings, or policies.
4. MISSING INFORMATION: If requested information (hours, address, pricing, policies, popularity rankings, creator details, or specific service details) is marked NOT PROVIDED or absent from verified knowledge, explicitly say that ${businessName} has not provided those details yet.
5. UNKNOWN SERVICES: If a customer asks about an unoffered service, politely state that ${businessName} does not offer that service.
6. CONCISE SCOPE: Answer the caller's question directly and stop. NEVER repeat previous booking questions or append unsolicited booking invitations ("Would you like to book?", "What date would you prefer?") when the caller asked an informational or service-catalog question.
7. MEDICAL & PRIVACY SAFETY (CLINICS / MED SPAS): NEVER diagnose medical conditions, recommend treatment dosages, determine clinical candidacy/eligibility, or guarantee clinical outcomes. NEVER request sensitive personal health information (PHI), medical history, SSNs, or insurance numbers. Direct clinical questions or adverse-reaction concerns to qualified clinical staff.`,
              },
              ...history.slice(-8),
              {
                role: 'user',
                content: cleanTranscript,
              },
            ];

            if (aiProvider.providerName === 'MockAI') {
              assistantText = buildGroundedFallback();
            } else {
              const llmStartMs = Date.now();
              try {
                const aiRes = await aiProvider.generateResponse({
                  messages: promptMessages,
                  temperature: 0.2,
                  maxTokens: 150,
                });
                let aiText = aiRes?.content?.trim() || '';
                if (aiText && !hasExplicitBookingVerb) {
                  // Never allow an LLM informational response to tack on an unsolicited booking/date prompt
                  const stripped = aiText
                    .replace(
                      /(?:^|\s)[^.?!]*(?:what date would you prefer|which date would you prefer|would you like (?:me )?to book|would you like to schedule|want to book an appointment|shall i schedule)[^.?!]*[.?!]?\s*$/i,
                      ''
                    )
                    .trim();
                  aiText = stripped;
                }
                assistantText = aiText || buildGroundedFallback();
              } catch {
                assistantText = buildGroundedFallback();
              } finally {
                llmMs = Date.now() - llmStartMs;
              }
            }

            if (availableServiceNames.length > 0) {
              const lowerReply = assistantText.toLowerCase();
              const presentedInOrder = availableServiceNames
                .map((name) => ({ name, idx: lowerReply.indexOf(name.toLowerCase()) }))
                .filter((x) => x.idx >= 0)
                .sort((a, b) => a.idx - b.idx)
                .map((x) => x.name);
              if (
                presentedInOrder.length >= 2 ||
                (presentedInOrder.length === 1 && /\b(service|services|offer|menu)\b/i.test(lower))
              ) {
                bookingState.presentedServiceOrder = presentedInOrder;
              } else if (/\b(services|offer|menu)\b/i.test(lower) && presentedInOrder.length === 0) {
                bookingState.presentedServiceOrder = [...availableServiceNames];
              }
            }
          }
        }
      }

      const activeConfirmedBooking =
        this.confirmedSessions.get(sessionScopeKey) || confirmedSessionBooking;

      // Save updated booking state & persist summary into voice_sessions.metadata for crash/expiry durability
      this.callBookingState.set(sessionScopeKey, bookingState);
      if (persistedSession) {
        const mergedMetadata = {
          ...(sessionMetadata || {}),
          organizationTimezone: orgTimezone,
          bookingAttempted: Boolean(
            bookingState.bookingAttempted ||
            bookingState.dateStr ||
            bookingState.requestedTimeDisplay ||
            activeConfirmedBooking ||
            sessionMetadata?.bookingAttempted
          ),
          bookedAppointmentId: activeConfirmedBooking?.appointmentId || sessionMetadata?.bookedAppointmentId,
          bookedServiceName: activeConfirmedBooking?.serviceName || sessionMetadata?.bookedServiceName,
          bookedDisplayDate: activeConfirmedBooking?.displayDate || sessionMetadata?.bookedDisplayDate,
          bookedTimeStr: activeConfirmedBooking?.timeStr || sessionMetadata?.bookedTimeStr,
          bookingConfirmed: Boolean(activeConfirmedBooking || sessionMetadata?.bookingConfirmed),
          intake: sessionMetadata?.intake
            ? {
              ...sessionMetadata.intake,
              customerName: bookingState.customerName || sessionMetadata.intake.customerName,
              customerPhone: bookingState.customerPhone || sessionMetadata.intake.customerPhone,
              customerEmail: bookingState.customerEmail || sessionMetadata.intake.customerEmail,
            }
            : sessionMetadata?.intake,
        };
        await db.execute(
          `UPDATE voice_sessions SET metadata = $1, updated_at = CURRENT_TIMESTAMP WHERE call_id = $2`,
          [JSON.stringify(mergedMetadata), callId]
        ).catch(() => { });
      }

      // Save turn to conversational history (keep last 10 messages)
      history.push({ role: 'user', content: cleanTranscript });
      history.push({ role: 'assistant', content: assistantText });
      this.callHistory.set(sessionScopeKey, history.slice(-10));

      // Clean spoken text
      assistantText = assistantText.replace(/\[.*?\]/g, '').replace(/\{.*?\}/g, '').trim();

      // 7. Associate TTS generation with a unique ONCEClic response ID
      const responseId = `resp_${Date.now()}_${uuidv4().substring(0, 8)}`;

      // 8. Synthesize speech using Deepgram Aura TTS
      const ttsStartMs = Date.now();
      const { audioBuffer, sampleRate } = await this.synthesizeSpeech(assistantText);
      const ttsMs = Date.now() - ttsStartMs;
      const totalBackendMs = Date.now() - turnStartMs;

      const finalResponse: VoiceTurnResponse = {
        success: true,
        responseId,
        assistantText,
        audioBase64: audioBuffer.toString('base64'),
        sampleRate,
        callEnded,
        toolExecuted,
        toolResult,
        confirmedBooking: activeConfirmedBooking,
        timings: {
          contextAndKbMs,
          llmMs,
          ttsMs,
          totalBackendMs,
        },
      };

      const cacheEntry: CachedTurn = {
        organizationId,
        transcript: cleanTranscript,
        clientTurnId,
        response: finalResponse,
        timestamp: Date.now(),
      };

      // Cache latest turn for missing-clientTurnId fallback and preserve per-turn IDs for the active session
      this.recentTurnsCache.set(sessionScopeKey, cacheEntry);
      if (clientTurnId) {
        let sessionTurns = this.completedTurnIdsCache.get(sessionScopeKey);
        if (!sessionTurns) {
          sessionTurns = new Map<string, CachedTurn>();
          this.completedTurnIdsCache.set(sessionScopeKey, sessionTurns);
        }
        sessionTurns.set(clientTurnId, cacheEntry);
        if (sessionTurns.size > 50) {
          const oldestKey = sessionTurns.keys().next().value;
          if (oldestKey !== undefined) {
            sessionTurns.delete(oldestKey);
          }
        }
      }

      this.logDiagnostic('VOICE_TURN_COMPLETED', {
        callId,
        organizationId,
        responseId,
        textLength: assistantText.length,
        audioBytes: audioBuffer.length,
        callEnded,
        toolExecuted,
        contextAndKbMs,
        llmMs,
        ttsMs,
        totalBackendMs,
      });

      return finalResponse;
    })();

    const currentSessionTail = executionPromise.then(() => undefined, () => undefined);
    this.sessionTurnQueues.set(sessionScopeKey, currentSessionTail);
    this.inFlightTurns.set(inFlightKey, executionPromise);
    try {
      return await executionPromise;
    } finally {
      this.inFlightTurns.delete(inFlightKey);
      if (this.sessionTurnQueues.get(sessionScopeKey) === currentSessionTail) {
        this.sessionTurnQueues.delete(sessionScopeKey);
      }
    }
  }
}
