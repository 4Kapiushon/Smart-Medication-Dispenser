import type { Schedule } from '../api/types';
import { t } from '../i18n';
import { formatCalendarDate } from './time';

export const ALL_DAYS = [1, 2, 3, 4, 5, 6, 0]; // shown Monday first

export function daysLabel(days: number[]) {
  if (days.length === 7) return t('weekday.everyDay');
  return ALL_DAYS.filter((d) => days.includes(d))
    .map((d) => t(`weekday.${d}` as `weekday.${0 | 1 | 2 | 3 | 4 | 5 | 6}`))
    .join(', ');
}

export function scheduleSummary(s: Pick<Schedule, 'doseAmount' | 'slot' | 'daysOfWeek' | 'startDate' | 'endDate'>) {
  const parts = [t('sched.summary', { amount: s.doseAmount, slot: t(`slot.${s.slot}`), days: daysLabel(s.daysOfWeek) })];
  parts.push(t('sched.from', { date: formatCalendarDate(s.startDate) }));
  if (s.endDate) parts.push(t('sched.until', { date: formatCalendarDate(s.endDate) }));
  return parts.join(' · ');
}
