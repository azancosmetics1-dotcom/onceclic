/**
 * Pure Node Intl.DateTimeFormat helpers for strict calendar validation and
 * IANA business-timezone <-> UTC conversions (including DST gap & fold detection).
 */

export interface LocalDateParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  hour: number; // 0..23
  minute: number; // 0..59
  second: number; // 0..59
  weekday: number; // 0 (Sun) .. 6 (Sat)
}

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const pad2 = (n: number): string => String(n).padStart(2, '0');

export function isValidIanaTimezone(timeZone?: string | null): boolean {
  if (!timeZone || typeof timeZone !== 'string' || !timeZone.trim()) {
    return false;
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timeZone.trim() }).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}

export function normalizeTimezone(timeZone?: string | null): string {
  if (timeZone && isValidIanaTimezone(timeZone)) {
    return timeZone.trim();
  }
  return 'UTC';
}

export function isValidCalendarDate(year: number, month1to12: number, day: number): boolean {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month1to12) ||
    !Number.isInteger(day) ||
    month1to12 < 1 ||
    month1to12 > 12 ||
    day < 1 ||
    day > 31
  ) {
    return false;
  }
  const d = new Date(Date.UTC(year, month1to12 - 1, day, 12, 0, 0));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() + 1 === month1to12 &&
    d.getUTCDate() === day
  );
}

export function isValidDateStr(dateStr: string): boolean {
  const m = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  return isValidCalendarDate(Number(m[1]), Number(m[2]), Number(m[3]));
}

export function getLocalDateParts(date: Date, timeZone?: string | null): LocalDateParts {
  const tz = normalizeTimezone(timeZone);
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
    hourCycle: 'h23',
  });
  const parts = dtf.formatToParts(date);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') {
      map[p.type] = p.value;
    }
  }
  const hourVal = Number(map.hour);
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: hourVal === 24 ? 0 : hourVal,
    minute: Number(map.minute),
    second: Number(map.second),
    weekday: WEEKDAY_MAP[map.weekday] ?? 0,
  };
}

export function getLocalDateString(date: Date, timeZone?: string | null): string {
  const p = getLocalDateParts(date, timeZone);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

export function getLocalWeekday(date: Date, timeZone?: string | null): number {
  return getLocalDateParts(date, timeZone).weekday;
}

export function getDateStrWeekday(dateStr: string): number {
  const m = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return 0;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0)).getUTCDay();
}

export function addDaysToDateStr(dateStr: string, days: number): string {
  const m = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return dateStr;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days, 12, 0, 0));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

function getLocalWallAsUtcMs(utcMs: number, tz: string): number {
  const p = getLocalDateParts(new Date(utcMs), tz);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, 0);
}

function formatOffsetLabel(utcMs: number, tz: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      timeZoneName: 'shortOffset',
      hour: '2-digit',
      minute: '2-digit',
    }).formatToParts(new Date(utcMs));
    const tzName = parts.find((p) => p.type === 'timeZoneName')?.value;
    if (tzName) return tzName;
  } catch {
    // Fallback below
  }
  const offsetMin = Math.round((getLocalWallAsUtcMs(utcMs, tz) - utcMs) / 60000);
  const sign = offsetMin >= 0 ? '+' : '-';
  const absMin = Math.abs(offsetMin);
  return `UTC${sign}${pad2(Math.floor(absMin / 60))}:${pad2(absMin % 60)}`;
}

export type ZonedTimeResolution =
  | {
      ok: true;
      utcIso: string;
      date: Date;
      isAmbiguous: boolean;
      options: Array<{ utcIso: string; offsetLabel: string }>;
    }
  | {
      ok: false;
      reason: 'INVALID_DATE' | 'NONEXISTENT_DST_TIME';
    };

/**
 * Converts a local calendar date (`YYYY-MM-DD`) and local wall-clock time (`hour`, `minute`)
 * in `timeZone` into UTC, detecting DST spring-forward gaps (nonexistent times) and
 * DST fall-back folds (ambiguous repeated wall times).
 */
export function zonedLocalTimeToUtc(
  dateStr: string,
  hour: number,
  minute: number,
  timeZone?: string | null
): ZonedTimeResolution {
  const m = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return { ok: false, reason: 'INVALID_DATE' };

  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);

  if (!isValidCalendarDate(year, month, day) || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return { ok: false, reason: 'INVALID_DATE' };
  }

  const tz = normalizeTimezone(timeZone);
  const targetWallUtcMs = Date.UTC(year, month - 1, day, hour, minute, 0, 0);

  // Coarse estimate near the target local time
  const offsetAtTarget = getLocalWallAsUtcMs(targetWallUtcMs, tz) - targetWallUtcMs;
  const coarseCandidate = targetWallUtcMs - offsetAtTarget;

  // Probe around the coarse candidate to catch both sides of any DST transition (30m or 60m shifts)
  const probeAnchors = [
    coarseCandidate - 2 * 3600000,
    coarseCandidate - 3600000,
    coarseCandidate,
    coarseCandidate + 3600000,
    coarseCandidate + 2 * 3600000,
  ];

  const matchedUtcMs = new Set<number>();
  for (const anchor of probeAnchors) {
    const offsetAtAnchor = getLocalWallAsUtcMs(anchor, tz) - anchor;
    const candidate = targetWallUtcMs - offsetAtAnchor;
    if (getLocalWallAsUtcMs(candidate, tz) === targetWallUtcMs) {
      matchedUtcMs.add(candidate);
    }
  }

  if (matchedUtcMs.size === 0) {
    return { ok: false, reason: 'NONEXISTENT_DST_TIME' };
  }

  const sortedMs = Array.from(matchedUtcMs).sort((a, b) => a - b);
  const options = sortedMs.map((ms) => ({
    utcIso: new Date(ms).toISOString(),
    offsetLabel: formatOffsetLabel(ms, tz),
  }));

  return {
    ok: true,
    utcIso: options[0].utcIso,
    date: new Date(sortedMs[0]),
    isAmbiguous: options.length > 1,
    options,
  };
}

/**
 * Computes the UTC bounds covering an entire local calendar day [00:00:00, next 00:00:00) in `timeZone`.
 */
export function getLocalDayUtcBounds(
  dateStr: string,
  timeZone?: string | null
): { dayStartISO: string; dayEndISO: string } | null {
  if (!isValidDateStr(dateStr)) return null;
  const tz = normalizeTimezone(timeZone);
  const nextDateStr = addDaysToDateStr(dateStr, 1);

  // Start of day (if midnight is nonexistent due to midnight spring-forward like America/Sao_Paulo, step +1h)
  let startRes = zonedLocalTimeToUtc(dateStr, 0, 0, tz);
  if (!startRes.ok) {
    startRes = zonedLocalTimeToUtc(dateStr, 1, 0, tz);
  }
  let endRes = zonedLocalTimeToUtc(nextDateStr, 0, 0, tz);
  if (!endRes.ok) {
    endRes = zonedLocalTimeToUtc(nextDateStr, 1, 0, tz);
  }

  if (!startRes.ok || !endRes.ok) return null;
  const startIso = startRes.options[0].utcIso;
  const endIso = new Date(new Date(endRes.options[endRes.options.length - 1].utcIso).getTime() - 1).toISOString();
  return { dayStartISO: startIso, dayEndISO: endIso };
}

export function formatUtcToLocalTime(utcIso: string, timeZone?: string | null): string {
  const tz = normalizeTimezone(timeZone);
  const dt = new Date(utcIso);
  if (Number.isNaN(dt.getTime())) return utcIso;
  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: tz,
  }).format(dt);
}

export function formatUtcToLocalDate(utcIso: string, timeZone?: string | null): string {
  const tz = normalizeTimezone(timeZone);
  const dt = new Date(utcIso);
  if (Number.isNaN(dt.getTime())) return utcIso;
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: tz,
  }).format(dt);
}
