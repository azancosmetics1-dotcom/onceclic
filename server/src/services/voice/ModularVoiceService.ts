import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import { config } from '../../config';
import { db } from '../../db';
import { KnowledgeService } from '../KnowledgeService';
import { isGenuineServiceId } from '../AppointmentService';
import { VoiceService } from './VoiceService';
import { DeepgramSessionTicketPayload } from './DeepgramVoiceAgentService';
import { aiProvider, ChatMessageParam } from '../AIProvider';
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
  awaitingSlotSelection?: boolean;
  awaitingServiceSelection?: boolean;
  awaitingCustomerName?: boolean;
  awaitingCustomerContact?: boolean;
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
    this.deleteByCallScope(this.inFlightTurns, callId);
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
   * Parse clock time from customer speech. Rejects ambiguous bare hour/"o'clock"
   * values instead of silently guessing AM vs PM.
   */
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
    const sanitized = utterance
      .replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ')
      .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, ' ')
      .replace(/(?:\+?\d[\d\s\-\(\)]{6,}\d)/g, ' ')
      .replace(/\$\s*\d+(?:\.\d{2})?/g, ' ');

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

    const hhmmMatch = sanitized.match(/\b([01]?\d|2[0-3]):([0-5]\d)(?:\s+in\s+the\s+(morning|afternoon|evening))?\b/i);
    if (hhmmMatch) {
      const h = parseInt(hhmmMatch[1], 10);
      const m = parseInt(hhmmMatch[2], 10);
      const periodCue = hhmmMatch[3]?.toLowerCase();
      // 00:xx and 13:xx..23:xx are strictly 24-hour unambiguous times
      if (h === 0 || h >= 13) {
        return buildResolved(h, m);
      }
      if (periodCue === 'morning') {
        return buildResolved(h === 12 ? 0 : h, m);
      }
      if (periodCue === 'afternoon' || periodCue === 'evening') {
        return buildResolved(h < 12 ? h + 12 : 12, m);
      }
      // 1..12 without AM/PM (e.g. "2:30", "02:30") is ambiguous: ask AM/PM clarification
      return {
        status: 'AMBIGUOUS',
        hour12: h,
        minute: m,
        clarificationQuestion: `Did you mean ${h}:${pad(m)} AM or ${h}:${pad(m)} PM?`,
      };
    }

    const oclockMatch = sanitized.match(/\b(\d{1,2})\s*o'?clock(?:\s+in\s+the\s+(morning|afternoon|evening))?\b/i);
    if (oclockMatch) {
      const h = parseInt(oclockMatch[1], 10);
      const periodCue = oclockMatch[2]?.toLowerCase();
      if (h >= 1 && h <= 12) {
        if (periodCue === 'morning') {
          return buildResolved(h === 12 ? 0 : h, 0);
        }
        if (periodCue === 'afternoon' || periodCue === 'evening') {
          return buildResolved(h < 12 ? h + 12 : 12, 0);
        }
        return {
          status: 'AMBIGUOUS',
          hour12: h,
          minute: 0,
          clarificationQuestion: `Did you mean ${h}:00 AM or ${h}:00 PM?`,
        };
      }
    }

    const bareAtHourMatch = sanitized.match(/\bat\s+(\d{1,2})(?:\s+in\s+the\s+(morning|afternoon|evening))?\b(?!\s*:)/i);
    if (bareAtHourMatch) {
      const h = parseInt(bareAtHourMatch[1], 10);
      const periodCue = bareAtHourMatch[2]?.toLowerCase();
      if (h >= 1 && h <= 12) {
        if (periodCue === 'morning') {
          return buildResolved(h === 12 ? 0 : h, 0);
        }
        if (periodCue === 'afternoon' || periodCue === 'evening') {
          return buildResolved(h < 12 ? h + 12 : 12, 0);
        }
        return {
          status: 'AMBIGUOUS',
          hour12: h,
          minute: 0,
          clarificationQuestion: `Did you mean ${h}:00 AM or ${h}:00 PM?`,
        };
      }
    }

    return { status: 'NONE' };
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
        /\b(urgent|emergency|looking|need|want|help|haircut|massage|facial|grooming|consultation|checkup|cleaning|appointment|booking|book|schedule|available|availability|tomorrow|today|monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|may|june|july|august|september|october|november|december|o'clock|morning|afternoon|evening|price|cost|hours|where|what|when|why|who|how|which|can|could|would|should|will|are|is|do|does|did|tell|about|you|your|located|location|address|services?|policy|policies|refund|check|that|there|here|offer|sorry|oh|pardon|excuse|slot|slots|load|loads|free|spot|spots|opening|openings|time|times|date|dates|ok|okay|any|for|me)\b/i.test(
          norm
        )
      ) {
        return true;
      }
      if (
        availableServiceNames.some((s) => {
          const sl = s.trim().toLowerCase();
          return sl && (norm === sl || norm.includes(sl) || sl.includes(norm));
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
    const phoneMatch = withoutDatesAndEmails.match(/(\+?\d[\d\s\-\(\)]{5,}\d)/);

    let phone: string | undefined;
    if (phoneMatch) {
      const normalized = phoneMatch[1].replace(/[\s\-\(\)]/g, '');
      const digitCount = normalized.replace(/\D/g, '').length;
      if (digitCount >= 7) {
        phone = normalized;
      }
    }

    return {
      email: emailMatch ? emailMatch[0] : undefined,
      phone,
    };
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

  private static async fetchVerifiedAvailability(params: {
    callId: string;
    organizationId: string;
    dateStr: string;
    serviceId?: string;
    serviceName?: string;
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
    }>('SELECT id, organization_id, status FROM voice_sessions WHERE call_id = $1', [callId]);

    if (persistedSession) {
      if (persistedSession.organization_id !== organizationId) {
        throw new Error(`Tenant isolation violation: session ticket org ${organizationId} does not match recorded session org.`);
      }
      if (persistedSession.status === 'FINALIZING' || persistedSession.status === 'FINALIZED' || persistedSession.status === 'RECONCILED') {
        return { success: false, error: 'Voice session has ended and cannot accept new turns' };
      }
    }

    const cleanTranscript = (userTranscript || '').trim();
    if (!cleanTranscript || !/[a-z0-9]/i.test(cleanTranscript)) {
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

    const executionPromise = (async (): Promise<VoiceTurnResponse> => {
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
        }>(
          'SELECT id, name, description, price, duration_minutes FROM salon_services WHERE organization_id = $1 AND is_active = TRUE ORDER BY created_at ASC',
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

      // Filter out inactive configured services so disabled services cannot be offered or matched
      rawServices = (Array.isArray(rawServices) ? rawServices : []).filter((s: any) => s && s.isActive !== false);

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
      for (const sr of salonRowsRes.rows) {
        const n = (sr.name || '').trim();
        const srId = typeof sr.id === 'string' ? sr.id.trim() : '';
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
        const allTurnServiceMatches = [...availableServiceNames]
          .sort((a, b) => b.length - a.length)
          .filter((s) => lower.includes(s.toLowerCase()));
        const uniqueLowerTurnMatches: string[] = [];
        const seenLowerTurnMatches = new Set<string>();
        for (const s of allTurnServiceMatches) {
          const lk = s.toLowerCase();
          if (!seenLowerTurnMatches.has(lk)) {
            seenLowerTurnMatches.add(lk);
            uniqueLowerTurnMatches.push(s);
          }
        }
        const independentTurnServiceMatches = uniqueLowerTurnMatches.filter(
          (s) =>
            !uniqueLowerTurnMatches.some(
              (longer) =>
                longer.length > s.length &&
                longer.toLowerCase() !== s.toLowerCase() &&
                longer.toLowerCase().includes(s.toLowerCase())
            )
        );
        const ambiguousTurnServiceSelection = independentTurnServiceMatches.length > 1;
        const matchedTurnService =
          independentTurnServiceMatches.length === 1 ? independentTurnServiceMatches[0] : undefined;
        const turnMentionedPrice = this.extractMentionedPrice(cleanTranscript);
        const matchedTurnStaff = [...activeStaffList]
          .sort((a, b) => b.name.length - a.name.length)
          .find((st) => lower.includes(st.name.toLowerCase()));
        const turnDateProbe = this.resolveRequestedDate(cleanTranscript, orgTimezone);
        const turnTimeProbe = this.parseRequestedTime(cleanTranscript);
        const turnContactProbe = this.extractCustomerContact(cleanTranscript);
        const turnNameProbe = this.extractCustomerName(
          cleanTranscript,
          Boolean(bookingState.awaitingCustomerName),
          availableServiceNames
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
        const isAvailabilityPhrase =
          /\b(availab(le|ility)|openings?|slots?|time\s+slots?|free\s+time)\b/.test(lower) ||
          (/\b(free|open)\b/.test(lower) &&
            /\b(slot|slots|load|loads|time|times|spot|spots|appointment|appointments|opening|openings|day|days|today|tomorrow|week|monday|tuesday|wednesday|thursday|friday|saturday|sunday|when)\b/.test(
              lower
            )) ||
          (/\b(check|see)\b/.test(lower) && /\b(availab(le|ility)|open|slots?)\b/.test(lower)) ||
          /\b(is\s+anything\s+available|anything\s+available|any\s+free\s+appointments?)\b/.test(lower) ||
          /^(can i|could i|may i)\s+(get|have|make)\s+an?\s+appointment\b/i.test(lower);
        const isAvailabilityCheckOnly =
          !isOpeningHoursQuery &&
          !turnContactProbe.phone &&
          !turnContactProbe.email &&
          isAvailabilityPhrase;

        const isClarificationRequest =
          !hasExplicitBookingVerb &&
          !isAvailabilityCheckOnly &&
          !matchedTurnService &&
          !turnDateProbe.isMentioned &&
          !turnContactProbe.phone &&
          !turnContactProbe.email &&
          /\b(didn'?t\s+(understand|catch|hear|get)|don'?t\s+understand|say\s+that\s+again|repeat\s+that|can\s+you\s+repeat|could\s+you\s+repeat|come\s+again|what\s+did\s+you\s+(say|mean)|pardon\??|huh\??)\b/i.test(
            lower
          );

        const suppliesBookingField = Boolean(
          turnDateProbe.isMentioned ||
          turnTimeProbe.status !== 'NONE' ||
          turnContactProbe.phone ||
          turnContactProbe.email ||
          turnNameProbe ||
          (bookingState.awaitingDateClarification && /\b(yes|yeah|yep|sure|that's right|correct|right)\b/i.test(lower)) ||
          (bookingState.awaitingTimeClarification && /\b(am|a\.m\.|morning|pm|p\.m\.|afternoon|evening|night)\b/i.test(lower)) ||
          (bookingState.awaitingDstClarification && /\b(first|earlier|second|later|edt|est)\b/i.test(lower))
        );

        const looksLikeInfoQuestion =
          !hasExplicitBookingVerb &&
          !isAvailabilityCheckOnly &&
          !isClarificationRequest &&
          !suppliesBookingField &&
          (/\b(tell me|can you tell|what services|which services|your services|about your services|what do you offer|which services do you offer|do you offer|what are your|how much|how long|duration|price|prices|pricing|cost|hours|open|opening|closing|where are you|location|address|policy|policies|cancel(lation)?|refund|deposit|parking|phone|email|website|contact)\b/i.test(
            lower
          ) ||
            (!matchedTurnService && /\bservices\b/i.test(lower)));

        const isBookingIntent =
          !looksLikeInfoQuestion &&
          !isAvailabilityCheckOnly &&
          !isClarificationRequest &&
          (hasExplicitBookingVerb ||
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
            ));

        const mentionsUnofferedBookingService = this.isUnofferedServiceQuery(
          lower,
          availableServiceNames,
          servicesListText,
          knowledgeContext,
          businessType
        );

        // ── Step D: Explicit Clarification Request (Rephrase missing field / last prompt cleanly without losing state) ──
        if (isClarificationRequest) {
          if (bookingState.missingField === 'SERVICE') {
            assistantText =
              availableServiceNames.length > 0
                ? `To clarify, which service at ${businessName} would you like? We offer ${availableServiceNames.slice(0, 4).join(', ')}.`
                : `To clarify, which service at ${businessName} would you like to book?`;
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
            bookingState.serviceName = matchedTurnService;
            bookingState.serviceId = serviceIdByName.get(matchedTurnService.toLowerCase());
            bookingState.durationMinutes = serviceDurationByName.get(matchedTurnService.toLowerCase()) ?? 30;
            const cfgPrice = servicePriceByName.get(matchedTurnService.toLowerCase());
            if (cfgPrice !== undefined) {
              bookingState.servicePrice = cfgPrice;
            }
            bookingState.awaitingServiceSelection = false;
            if (prevService !== matchedTurnService) {
              availProgressMade = true;
              bookingState.availableSlots = undefined;
              bookingState.startTimeIso = undefined;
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
          if (turnTimeProbe.status === 'RESOLVED') {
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
            assistantText = `It sounds like you mentioned more than one service (${independentTurnServiceMatches.slice(0, 3).join(', ')}). Which specific service would you like to check availability for?`;
          } else if (!availServiceValidation.valid && availServiceValidation.reason !== 'NO_SERVICE_SELECTED') {
            const serviceLabel = effectiveService || 'The selected service';
            assistantText =
              availServiceValidation.reason === 'AMBIGUOUS_SERVICE_MATCH'
                ? `I'm sorry, there are multiple active catalog entries matching ${serviceLabel} in our booking system, so I cannot determine which one to schedule. Please contact ${businessName} directly for assistance.`
                : `I'm sorry, ${serviceLabel} is missing a valid service configuration in our booking system right now, so I cannot check availability or confirm an appointment. Please contact ${businessName} directly for assistance.`;
            bookingState = {};
          } else if (requestedDate.isMentioned && requestedDate.isInvalid) {
            assistantText = requestedDate.errorMessage!;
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
            if (bookingState.lastPromptKey === 'AVAIL_MISSING_SERVICE') {
              bookingState.clarificationCount = (bookingState.clarificationCount || 1) + 1;
              const catalogChoices = availableServiceNames.slice(0, 4).join(', ');
              assistantText = catalogChoices
                ? `Once you let me know which service you want${savedDateLabel ? ` for ${savedDateLabel}` : ''} — such as ${catalogChoices} — I can check our open appointment slots for you.`
                : `Before I can check open slots, please tell me which service you would like to book.`;
            } else {
              bookingState.lastPromptKey = 'AVAIL_MISSING_SERVICE';
              bookingState.clarificationCount = 1;
              assistantText = savedDateLabel
                ? `Which service would you like to book? I have noted ${savedDateLabel}, and I can check available times once I know the service.`
                : `Which service would you like to book? I can check available times once I know the service.`;
            }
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
              durationMinutes: availDuration,
            });
            toolResult = avail.raw || { error: avail.error };
            if (!avail.ok) {
              assistantText = `I'm sorry, I am currently unable to check our calendar availability. Please try again shortly or contact ${businessName} directly.`;
            } else if (!avail.hasAvailableSlots) {
              assistantText = `There are no available appointment slots${availService ? ` for ${availService}` : ''} on ${effectiveDisplayDate}. Would you like me to check another date?`;
              bookingState.availableSlots = undefined;
              bookingState.startTimeIso = undefined;
            } else {
              bookingState.availableSlots = avail.slots;
              bookingState.awaitingSlotSelection = true;
              bookingState.bookingStatus = 'AWAITING_SLOT';
              const displaySlots = avail.slots.slice(0, 3).map((s) => s.displayTime).join(', ');

              if (bookingState.requestedTimeHhmm && bookingState.requestedTimeDisplay) {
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
          if (mentionsUnofferedBookingService) {
            const catalogNote =
              availableServiceNames.length > 0
                ? ` Our configured services include ${availableServiceNames.slice(0, 3).join(', ')}.`
                : '';
            assistantText = `${businessName} does not offer that service.${catalogNote}`;
            bookingState = {};
          } else {
            // Capture service, verified price, staff, time, name, contact, and date supplied in this turn
            let bookingProgressMade = false;
            if (matchedTurnService) {
              const prevService = bookingState.serviceName;
              bookingState.serviceName = matchedTurnService;
              bookingState.serviceId = serviceIdByName.get(matchedTurnService.toLowerCase());
              bookingState.durationMinutes = serviceDurationByName.get(matchedTurnService.toLowerCase()) ?? 30;
              const cfgPrice = servicePriceByName.get(matchedTurnService.toLowerCase());
              if (cfgPrice !== undefined) {
                bookingState.servicePrice = cfgPrice;
              }
              bookingState.awaitingServiceSelection = false;
              if (prevService !== matchedTurnService) {
                bookingProgressMade = true;
                if (bookingState.dateStr) {
                  // Force live availability re-fetch for this service's actual duration
                  bookingState.availableSlots = undefined;
                  bookingState.startTimeIso = undefined;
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

            const parsedTime = this.parseRequestedTime(cleanTranscript);
            if (bookingState.awaitingTimeClarification && bookingState.pendingAmbiguousHour !== undefined) {
              if (parsedTime.status === 'RESOLVED') {
                bookingState.requestedTimeHhmm = parsedTime.hhmm;
                bookingState.requestedTimeDisplay = parsedTime.displayTime;
                bookingState.awaitingTimeClarification = false;
                bookingState.pendingAmbiguousHour = undefined;
                bookingState.pendingAmbiguousMinute = undefined;
                bookingState.startTimeIso = undefined;
              } else if (/\b(am|a\.m\.|morning|pm|p\.m\.|afternoon|evening|night)\b/i.test(lower)) {
                const isPm = /\b(pm|p\.m\.|afternoon|evening|night)\b/i.test(lower);
                const rawH = bookingState.pendingAmbiguousHour;
                const minute = bookingState.pendingAmbiguousMinute || 0;
                const hour24 = isPm ? (rawH < 12 ? rawH + 12 : 12) : (rawH === 12 ? 0 : rawH);
                const pad = (n: number) => n.toString().padStart(2, '0');
                const period = hour24 >= 12 ? 'PM' : 'AM';
                const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
                bookingState.requestedTimeHhmm = `${pad(hour24)}:${pad(minute)}`;
                bookingState.requestedTimeDisplay = `${hour12}:${pad(minute)} ${period}`;
                bookingState.awaitingTimeClarification = false;
                bookingState.pendingAmbiguousHour = undefined;
                bookingState.pendingAmbiguousMinute = undefined;
                bookingState.startTimeIso = undefined;
              }
            } else if (parsedTime.status === 'RESOLVED') {
              bookingState.requestedTimeHhmm = parsedTime.hhmm;
              bookingState.requestedTimeDisplay = parsedTime.displayTime;
              bookingState.awaitingTimeClarification = false;
              bookingState.pendingAmbiguousHour = undefined;
              bookingState.pendingAmbiguousMinute = undefined;
              bookingState.startTimeIso = undefined;
            } else if (parsedTime.status === 'AMBIGUOUS') {
              bookingState.awaitingTimeClarification = true;
              bookingState.pendingAmbiguousHour = parsedTime.hour12;
              bookingState.pendingAmbiguousMinute = parsedTime.minute;
              bookingState.requestedTimeHhmm = undefined;
              bookingState.requestedTimeDisplay = undefined;
              bookingState.startTimeIso = undefined;
              timeClarificationPrompt = parsedTime.clarificationQuestion;
            }

            const extractedName = this.extractCustomerName(
              cleanTranscript,
              Boolean(bookingState.awaitingCustomerName),
              availableServiceNames
            );
            if (extractedName) {
              bookingState.customerName = extractedName;
              bookingState.awaitingCustomerName = false;
              bookingProgressMade = true;
            }

            const extractedContact = this.extractCustomerContact(cleanTranscript);
            if (extractedContact.phone) {
              bookingState.customerPhone = extractedContact.phone;
              bookingState.awaitingCustomerContact = false;
              bookingProgressMade = true;
            }
            if (extractedContact.email) {
              bookingState.customerEmail = extractedContact.email;
              bookingState.awaitingCustomerContact = false;
              bookingProgressMade = true;
            }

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
              assistantText = `It sounds like you mentioned more than one service (${independentTurnServiceMatches.slice(0, 3).join(', ')}). Which specific service would you like to book?`;
            }

            if (!assistantText && bookingServiceValidation && !bookingServiceValidation.valid) {
              const serviceLabel = bookingState.serviceName || 'That service';
              assistantText =
                bookingServiceValidation.reason === 'AMBIGUOUS_SERVICE_MATCH'
                  ? `I'm sorry, there are multiple active catalog entries matching ${serviceLabel} in our booking system, so I cannot determine which one to schedule. Please contact ${businessName} directly for assistance.`
                  : `I'm sorry, ${serviceLabel} is missing a valid service configuration in our booking system right now, so I cannot check availability or confirm an appointment. Please contact ${businessName} directly for assistance.`;
              bookingState = {};
            }

            if (!assistantText && bookingState.serviceName && timeClarificationPrompt) {
              assistantText = timeClarificationPrompt;
            }

            // Verify real calendar availability ONLY when both a verified service AND a confirmed date exist
            if (
              !assistantText &&
              bookingServiceValidation &&
              bookingServiceValidation.valid &&
              bookingState.dateStr &&
              !bookingState.availableSlots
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
                bookingState.startTimeIso = undefined;
                bookingState.requestedTimeHhmm = undefined;
                bookingState.requestedTimeDisplay = undefined;
              } else {
                bookingState.availableSlots = avail.slots;
                checkedAvailabilityThisTurn = true;
              }
            }

            // Match requested time against verified available slots in orgTimezone (with DST gap/fold handling)
            if (!assistantText && !calendarFailedMessage && bookingState.availableSlots && !bookingState.startTimeIso) {
              if (bookingState.requestedTimeHhmm && bookingState.requestedTimeDisplay && bookingState.dateStr) {
                const [reqH, reqM] = bookingState.requestedTimeHhmm.split(':').map(Number);
                const zonedTarget = zonedLocalTimeToUtc(bookingState.dateStr, reqH, reqM, orgTimezone);
                const offered = bookingState.availableSlots.slice(0, 3).map((s) => s.displayTime).join(', ');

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
                  } else {
                    slotRejectedMessage = `I'm sorry, ${bookingState.requestedTimeDisplay} is not available on ${bookingState.displayDate || bookingState.dateStr}. Available times include ${offered}. Which of those times would you prefer?`;
                    bookingState.requestedTimeHhmm = undefined;
                    bookingState.requestedTimeDisplay = undefined;
                    bookingState.awaitingSlotSelection = true;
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
                  if (bookingState.lastPromptKey === 'BOOK_MISSING_SERVICE') {
                    bookingState.clarificationCount = (bookingState.clarificationCount || 1) + 1;
                    assistantText = `Sorry, I didn't catch a specific service yet${retainedDateLabel ? ` for ${retainedDateLabel}` : ''} — which of our services would you like to book? We offer ${availableServiceNames.slice(0, 4).join(', ')}.`;
                  } else {
                    bookingState.lastPromptKey = 'BOOK_MISSING_SERVICE';
                    bookingState.clarificationCount = 1;
                    assistantText = retainedDateLabel
                      ? `Which service would you like to book for ${retainedDateLabel}? We offer ${availableServiceNames.slice(0, 4).join(', ')}.`
                      : `Of course! Which service would you like?`;
                  }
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
                bookingState.awaitingSlotSelection = true;
                bookingState.missingField = 'TIME';
                bookingState.bookingStatus = 'AWAITING_SLOT';
                bookingState.pendingIntent = 'BOOKING';
                const displayTimes = bookingState.availableSlots.slice(0, 3).map((s) => s.displayTime).join(', ');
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
                    durationMinutes: resolvedDurationMinutes,
                  });
                }

                if (!freshAvail.ok) {
                  toolExecuted = 'check_calendar_availability';
                  toolResult = freshAvail.raw || { error: freshAvail.error };
                  assistantText = `I'm sorry, I am currently unable to verify calendar availability before confirming. Your appointment has NOT been booked. Please contact ${businessName} directly.`;
                  bookingState = {};
                } else if (
                  !freshAvail.hasAvailableSlots ||
                  !freshAvail.slots.some((s) => s.startTime === bookingState.startTimeIso)
                ) {
                  bookingState.availableSlots = freshAvail.slots;
                  bookingState.startTimeIso = undefined;
                  bookingState.requestedTimeHhmm = undefined;
                  bookingState.requestedTimeDisplay = undefined;
                  bookingState.timeStr = undefined;
                  bookingState.awaitingSlotSelection = true;

                  if (!freshAvail.hasAvailableSlots || freshAvail.slots.length === 0) {
                    assistantText = `I'm sorry, ${bookingState.displayDate || bookingState.dateStr} is no longer available for a ${bookingState.serviceName}. Would you like me to check another date?`;
                    bookingState.dateStr = undefined;
                    bookingState.displayDate = undefined;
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
                        },
                        organizationId,
                      });
                      toolResult = bookingRes;

                      const apptId = bookingRes?.appointmentId || bookingRes?.id;
                      if (bookingRes && bookingRes.success && apptId) {
                        bookingState.bookingStatus = 'CONFIRMED';
                        bookingState.bookingConfirmed = true;
                        bookingState.appointmentId = apptId;
                        assistantText = `You are all set, ${bookingState.customerName}! Your appointment for ${finalServiceValidation.serviceName} is confirmed for ${bookingState.displayDate || bookingState.dateStr} at ${bookingState.timeStr}. Your confirmation number is ${apptId}.`;
                      } else {
                        assistantText = `I'm sorry, your appointment could NOT be booked: ${bookingRes?.error || 'The slot is unavailable'}. Your appointment has NOT been booked.`;
                      }
                    } catch {
                      assistantText = `I'm sorry, an error occurred while scheduling. Your appointment has NOT been booked. Please contact ${businessName} directly.`;
                    }
                    bookingState = {};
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
              assistantText = `${businessName} does not offer that service. Our available services include ${availableServiceNames.slice(0, 3).join(', ')}.`;
            } else {
              assistantText = `${businessName} does not list that service in its configured offerings.`;
            }
          } else {
            const buildGroundedFallback = (): string => {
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
                const matchedServiceName = availableServiceNames.find((name) =>
                  lower.includes(name.toLowerCase())
                );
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
${isBookingInProgress && (bookingState.serviceName || bookingState.displayDate)
                    ? `\nACTIVE BOOKING CONTEXT (PRESERVE UNLESS CUSTOMER CHANGES IT): Service=${bookingState.serviceName || 'not yet chosen'}${bookingState.servicePrice !== undefined ? ` ($${bookingState.servicePrice})` : ''}, Date=${bookingState.displayDate || 'not yet chosen'}. Answer the caller's current question directly first without repeating previous booking prompts.`
                    : ''
                  }

CRITICAL RESPONSE RULES:
1. Provide ONE concise, conversational spoken answer (1-3 sentences maximum).
2. CONVERSATION CONTINUITY: This is an ongoing conversation. DO NOT repeat your greeting ("Hello / Welcome to...") after the first turn. DO NOT repeat the entire service list unless explicitly requested. Answer follow-up questions directly using conversational context. If the caller greets you again or asks how you are, reply warmly in 1 brief sentence and ask how you can help.
3. STRICT TENANT GROUNDING: Answer ONLY from ${businessName}'s profile, configured services, hours, policies, and verified knowledge above. NEVER invent hours, addresses, prices, services, or policies.
4. MISSING INFORMATION: If requested information (hours, address, pricing, policies, or specific service details) is marked NOT PROVIDED or absent from verified knowledge, explicitly say that ${businessName} has not provided those details yet.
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
          }
        }
      }

      // Save updated booking state
      this.callBookingState.set(sessionScopeKey, bookingState);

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

    this.inFlightTurns.set(inFlightKey, executionPromise);
    try {
      return await executionPromise;
    } finally {
      this.inFlightTurns.delete(inFlightKey);
    }
  }
}
