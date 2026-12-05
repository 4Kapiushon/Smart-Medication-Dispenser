// How a dose reacts to an event reported by the dispenser.
// Each rule says: "from these statuses, apply this update". The route applies a rule with a
// conditional updateMany, so retries and races are harmless (idempotent).

export type DoseStatusName = 'SCHEDULED' | 'DISPENSED' | 'TAKEN' | 'MISSED' | 'SKIPPED' | 'ERROR';
export type DeviceEventType = 'dispensed' | 'taken' | 'missed' | 'error';

export interface DoseUpdate {
  status?: DoseStatusName;
  dispensedAt?: Date;
  takenAt?: Date;
  confirmedVia?: 'DEVICE';
  errorCode?: string;
}

export interface TransitionRule {
  from: DoseStatusName[];
  data: DoseUpdate;
}

/**
 * Was a TAKEN dose taken on time? Within +/- `onTimeWindowMin` of the scheduled time, and not after
 * the moment it would have become MISSED (`missedGraceMin`). The second condition matters when the
 * grace period is shorter than the window: a dose already reported as missed and confirmed later
 * counts as late (see docs/device-api-contract.md).
 */
export function isTakenOnTime(
  scheduledAt: Date,
  takenAt: Date | null,
  onTimeWindowMin: number,
  missedGraceMin: number,
): boolean {
  if (!takenAt) return false;
  const diff = takenAt.getTime() - scheduledAt.getTime();
  const lateLimitMin = Math.min(onTimeWindowMin, missedGraceMin);
  return diff >= -onTimeWindowMin * 60_000 && diff <= lateLimitMin * 60_000;
}

/**
 * Manual "I took it" from the web app is accepted from `confirmEarlyMin` minutes before the scheduled
 * time onwards (and any time later, as a late confirmation). Earlier taps are refused.
 */
export function isTooEarlyToConfirm(scheduledAt: Date, now: Date, confirmEarlyMin: number): boolean {
  return now.getTime() < scheduledAt.getTime() - confirmEarlyMin * 60_000;
}

export function deviceTransitions(type: DeviceEventType, ts: Date, errorCode?: string): TransitionRule[] {
  switch (type) {
    case 'dispensed':
      return [
        { from: ['SCHEDULED'], data: { status: 'DISPENSED', dispensedAt: ts } },
        // Reported late, after the server already gave up: keep MISSED, just record the time.
        { from: ['MISSED'], data: { dispensedAt: ts } },
      ];
    case 'taken':
      return [
        {
          from: ['SCHEDULED', 'DISPENSED', 'MISSED', 'ERROR'],
          data: { status: 'TAKEN', takenAt: ts, confirmedVia: 'DEVICE' },
        },
      ];
    case 'missed':
      return [{ from: ['SCHEDULED', 'DISPENSED'], data: { status: 'MISSED' } }];
    case 'error':
      return [
        {
          from: ['SCHEDULED', 'DISPENSED'],
          data: { status: 'ERROR', errorCode: errorCode ?? 'UNKNOWN' },
        },
      ];
  }
}
