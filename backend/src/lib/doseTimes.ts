import { addDays, localDateStr, localToUtc, weekdayOf } from './time';

export type SlotName = 'MORNING' | 'NOON' | 'EVENING' | 'NIGHT';

export const SLOTS: SlotName[] = ['MORNING', 'NOON', 'EVENING', 'NIGHT'];

// Defaults only. Patients can change them (slot times). Assumption: not specified on the poster.
export const DEFAULT_SLOT_TIMES: Record<SlotName, string> = {
  MORNING: '08:00',
  NOON: '13:00',
  EVENING: '19:00',
  NIGHT: '22:00',
};

export interface ScheduleLike {
  slot: SlotName;
  daysOfWeek: number[];
  startDate: Date; // calendar date stored at UTC midnight
  endDate: Date | null;
}

/**
 * UTC instants at which `schedule` is due, from now until `horizonDays` days ahead.
 * Only future instants are returned (a schedule created at 10:00 does not create an 08:00 dose).
 */
export function computeDoseTimes(
  schedule: ScheduleLike,
  slotTimes: Record<SlotName, string>,
  tz: string,
  now: Date,
  horizonDays: number,
): Date[] {
  const out: Date[] = [];
  const today = localDateStr(now, tz);
  const start = schedule.startDate.toISOString().slice(0, 10);
  const end = schedule.endDate ? schedule.endDate.toISOString().slice(0, 10) : null;

  for (let i = 0; i <= horizonDays; i++) {
    const day = addDays(today, i);
    if (day < start) continue;
    if (end && day > end) break;
    if (!schedule.daysOfWeek.includes(weekdayOf(day))) continue;
    const at = localToUtc(day, slotTimes[schedule.slot], tz);
    if (at.getTime() > now.getTime()) out.push(at);
  }
  return out;
}
