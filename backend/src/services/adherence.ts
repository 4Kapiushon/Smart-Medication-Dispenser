import { DoseStatus } from '@prisma/client';
import { config } from '../config';
import { prisma } from '../db';
import { isTakenOnTime } from '../lib/doseState';
import { HttpError } from '../lib/errors';
import { addDays, localDateStr, localToUtc } from '../lib/time';

interface DayStats {
  date: string;
  onTime: number;
  late: number;
  missed: number;
  error: number;
  pending: number;
}

/**
 * Adherence over the last `days` local days (today included).
 *   resolved       = onTime + late + missed
 *   adherence %    = onTime / resolved
 * "onTime" = confirmed taken within +/- ON_TIME_WINDOW_MIN of the scheduled time, and not after the
 * dose would have become MISSED (MISSED_GRACE_MIN).
 * Device ERROR doses and still-open doses (inside the grace period) are NOT held against the
 * patient. Exact definitions are an assumption: agree on them with Biomedical.
 */
export async function computeAdherence(patientId: string, days: number, now = new Date()) {
  const patient = await prisma.patient.findUnique({
    where: { id: patientId },
    select: { timezone: true },
  });
  if (!patient) throw new HttpError(404, 'Patient not found');
  const tz = patient.timezone;

  const today = localDateStr(now, tz);
  const firstDay = addDays(today, -(days - 1));
  const from = localToUtc(firstDay, '00:00', tz);

  const doses = await prisma.doseEvent.findMany({
    where: { patientId, scheduledAt: { gte: from, lte: now }, status: { not: DoseStatus.SKIPPED } },
    select: { scheduledAt: true, status: true, takenAt: true },
  });

  const byDay = new Map<string, DayStats>();
  for (let i = 0; i < days; i++) {
    const date = addDays(firstDay, i);
    byDay.set(date, { date, onTime: 0, late: 0, missed: 0, error: 0, pending: 0 });
  }

  for (const dose of doses) {
    const day = byDay.get(localDateStr(dose.scheduledAt, tz));
    if (!day) continue;
    switch (dose.status) {
      case DoseStatus.TAKEN:
        if (isTakenOnTime(dose.scheduledAt, dose.takenAt, config.onTimeWindowMin, config.missedGraceMin)) day.onTime++;
        else day.late++;
        break;
      case DoseStatus.MISSED:
        day.missed++;
        break;
      case DoseStatus.ERROR:
        day.error++;
        break;
      default:
        day.pending++;
    }
  }

  const list = [...byDay.values()];
  const sum = (k: keyof Omit<DayStats, 'date'>) => list.reduce((a, d) => a + d[k], 0);
  const onTime = sum('onTime');
  const late = sum('late');
  const missed = sum('missed');
  const resolved = onTime + late + missed;

  return {
    days,
    from: from.toISOString(),
    to: now.toISOString(),
    timezone: tz,
    onTime,
    late,
    missed,
    error: sum('error'),
    pending: sum('pending'),
    adherencePercent: resolved > 0 ? Math.round((onTime / resolved) * 1000) / 10 : null,
    byDay: list,
  };
}
