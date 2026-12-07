// Times are stored in UTC and always shown in the PATIENT's timezone (not the viewer's),
// so a caregiver in another country sees the same clock times as the patient.
import { locale, t } from '../i18n';

function parts(utcMs: number, tz: string) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const p: Record<string, number> = {};
  for (const part of dtf.formatToParts(new Date(utcMs))) {
    if (part.type !== 'literal') p[part.type] = Number(part.value);
  }
  return p;
}

function tzOffsetMs(utcMs: number, tz: string): number {
  const p = parts(utcMs, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/** Local calendar date 'YYYY-MM-DD' of an instant in `tz`. */
export function localDateStr(date: Date | string, tz: string): string {
  const p = parts(new Date(date).getTime(), tz);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/** UTC instant of a local date + 'HH:mm' in `tz` (same algorithm as the backend). */
export function localToUtc(dateStr: string, hhmm: string, tz: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [h, mi] = hhmm.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  const firstOffset = tzOffsetMs(guess, tz);
  let result = guess - firstOffset;
  const secondOffset = tzOffsetMs(result, tz);
  if (secondOffset !== firstOffset) result = guess - secondOffset;
  return new Date(result);
}

/** Add whole days to a 'YYYY-MM-DD' date. */
export function addDays(dateStr: string, n: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + n * 86_400_000).toISOString().slice(0, 10);
}

/** "5 min ago", "3 h ago", "2 days ago" (rounded down). */
export function formatAgo(seconds: number): string {
  const min = Math.floor(seconds / 60);
  if (min < 60) return t('ago.minutes', { n: Math.max(1, min) });
  const h = Math.floor(min / 60);
  if (h < 48) return t('ago.hours', { n: h });
  return t('ago.days', { n: Math.floor(h / 24) });
}

/** 14:05 */
export function formatTime(iso: string, tz: string): string {
  return new Intl.DateTimeFormat(locale, { timeZone: tz, hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
}

/** Fri 5 Dec 2026 */
export function formatDate(iso: string, tz: string): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: tz,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(iso));
}

/** Fri 5 Dec, 14:05 */
export function formatDateTime(iso: string, tz: string): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: tz,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

/** A calendar date 'YYYY-MM-DD' (no time zone involved), e.g. 5 Dec 2026. */
export function formatCalendarDate(dateStr: string): string {
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
  return new Intl.DateTimeFormat(locale, { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(
    new Date(Date.UTC(y, m - 1, d)),
  );
}

/** Short day label for charts: 5 Dec */
export function formatShortDay(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Intl.DateTimeFormat(locale, { timeZone: 'UTC', day: 'numeric', month: 'short' }).format(
    new Date(Date.UTC(y, m - 1, d)),
  );
}

/** The browser's time zone, used as a default when registering. */
export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Istanbul';
  } catch {
    return 'Europe/Istanbul';
  }
}

export function allTimeZones(): string[] {
  const intl = Intl as unknown as { supportedValuesOf?: (k: string) => string[] };
  return intl.supportedValuesOf?.('timeZone') ?? ['Europe/Istanbul', 'UTC'];
}
