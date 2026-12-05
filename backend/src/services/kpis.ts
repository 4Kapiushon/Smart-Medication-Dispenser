import { prisma } from '../db';
import { summarize } from '../lib/stats';
import { apiResponseTimes } from '../middleware/responseTime';
import { computeAdherence } from './adherence';

const DAY_MS = 86_400_000;
export const KPI_DAYS = 7;

/**
 * Numbers for the poster KPIs that the server can measure by itself (see docs/kpi-measurement.md):
 *  - reminder delay: reminderSentAt - scheduledAt for doses due in the last 7 days (seconds).
 *    The scheduler runs once a minute, so values of 0-60 s are expected.
 *  - API response time: rolling in-memory window of /api requests since the last restart (ms).
 *  - adherence per patient over the last 7 local days (same definition as the patient pages).
 */
export async function computeKpis(now = new Date()) {
  const since = new Date(now.getTime() - KPI_DAYS * DAY_MS);

  const reminded = await prisma.doseEvent.findMany({
    where: { scheduledAt: { gte: since, lte: now }, reminderSentAt: { not: null } },
    select: { scheduledAt: true, reminderSentAt: true },
  });
  const delaysSec = reminded.map((d) => (d.reminderSentAt!.getTime() - d.scheduledAt.getTime()) / 1000);

  const patients = await prisma.patient.findMany({
    select: { id: true, fullName: true },
    orderBy: { fullName: 'asc' },
  });
  const adherence = [];
  for (const p of patients) {
    const a = await computeAdherence(p.id, KPI_DAYS, now);
    adherence.push({
      patientId: p.id,
      fullName: p.fullName,
      onTime: a.onTime,
      late: a.late,
      missed: a.missed,
      adherencePercent: a.adherencePercent,
    });
  }

  return {
    generatedAt: now.toISOString(),
    days: KPI_DAYS,
    reminderDelaySec: summarize(delaysSec),
    apiResponseMs: { ...summarize(apiResponseTimes.durations(now.getTime())), windowHours: apiResponseTimes.maxAgeMs / 3_600_000 },
    adherence,
  };
}
