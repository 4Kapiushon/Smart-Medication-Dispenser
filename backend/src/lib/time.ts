// Timezone helpers built on Intl only (no extra dependency).
// Rule of the project: store UTC, convert with the PATIENT's timezone at the edges.

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function isValidHHmm(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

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

/** Offset of `tz` from UTC at the instant `utcMs`, in milliseconds (Istanbul = +3h). */
export function tzOffsetMs(utcMs: number, tz: string): number {
  const p = parts(utcMs, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/** Local calendar date 'YYYY-MM-DD' of an instant in the given timezone. */
export function localDateStr(date: Date, tz: string): string {
  const p = parts(date.getTime(), tz);
  const mm = String(p.month).padStart(2, '0');
  const dd = String(p.day).padStart(2, '0');
  return `${p.year}-${mm}-${dd}`;
}

/** Local wall-clock time 'HH:mm' of an instant in the given timezone. */
export function localHHmm(date: Date, tz: string): string {
  const p = parts(date.getTime(), tz);
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}

/** Convert a local date + 'HH:mm' in `tz` to the matching UTC instant. */
export function localToUtc(dateStr: string, hhmm: string, tz: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [h, mi] = hhmm.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  const firstOffset = tzOffsetMs(guess, tz);
  let result = guess - firstOffset;
  const secondOffset = tzOffsetMs(result, tz);
  if (secondOffset !== firstOffset) result = guess - secondOffset; // crossed a DST change
  return new Date(result);
}

/** Add whole days to a 'YYYY-MM-DD' calendar date. */
export function addDays(dateStr: string, n: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + n * 86_400_000).toISOString().slice(0, 10);
}

/** Day of week of a calendar date: 0 = Sunday ... 6 = Saturday. */
export function weekdayOf(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
