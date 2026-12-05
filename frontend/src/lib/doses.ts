import type { Dose } from '../api/types';
import { localDateStr } from './time';

/**
 * The backend accepts "I took it" from ON_TIME_WINDOW_MIN (default 60) minutes before the
 * scheduled time. Earlier taps are rejected with "This dose is not due yet", which is shown.
 */
const CONFIRM_EARLY_MIN = 60;
const OPEN: Dose['status'][] = ['SCHEDULED', 'DISPENSED'];
const CONFIRMABLE: Dose['status'][] = ['SCHEDULED', 'DISPENSED', 'MISSED', 'ERROR'];

export function isOpen(d: Dose) {
  return OPEN.includes(d.status);
}

export function canConfirm(d: Dose, now = Date.now()) {
  return CONFIRMABLE.includes(d.status) && new Date(d.scheduledAt).getTime() - CONFIRM_EARLY_MIN * 60_000 <= now;
}

/** Doses whose scheduled time falls on the patient's local "today". */
export function todaysDoses(doses: Dose[], tz: string, now = new Date()) {
  const today = localDateStr(now, tz);
  return doses.filter((d) => localDateStr(d.scheduledAt, tz) === today);
}
