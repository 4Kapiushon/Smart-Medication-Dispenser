import { addDays, localDateStr, localToUtc } from './time';

/** UTC ISO range [start of local today, start of local today + `days`) in `tz`. */
export function localDaysRange(tz: string, days: number, startOffsetDays = 0, now = new Date()) {
  const today = localDateStr(now, tz);
  const first = addDays(today, startOffsetDays);
  const from = localToUtc(first, '00:00', tz);
  const to = new Date(localToUtc(addDays(first, days), '00:00', tz).getTime() - 1);
  return { today, from: from.toISOString(), to: to.toISOString() };
}
