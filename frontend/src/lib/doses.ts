import type { Dose } from '../api/types';
import { localDateStr } from './time';

const OPEN: Dose['status'][] = ['SCHEDULED', 'DISPENSED'];
const CONFIRMABLE: Dose['status'][] = ['SCHEDULED', 'DISPENSED', 'MISSED', 'ERROR'];

export function isOpen(d: Dose) {
  return OPEN.includes(d.status);
}

/**
 * "I took it" is shown from `confirmEarlyMin` minutes before the scheduled time (server setting
 * CONFIRM_EARLY_MIN, from GET /api/config), and for late confirmations afterwards. The server
 * refuses earlier taps with "This dose is not due yet".
 */
export function canConfirm(d: Dose, confirmEarlyMin: number, now = Date.now()) {
  return CONFIRMABLE.includes(d.status) && new Date(d.scheduledAt).getTime() - confirmEarlyMin * 60_000 <= now;
}

/** Doses whose scheduled time falls on the patient's local "today". */
export function todaysDoses(doses: Dose[], tz: string, now = new Date()) {
  const today = localDateStr(now, tz);
  return doses.filter((d) => localDateStr(d.scheduledAt, tz) === today);
}
