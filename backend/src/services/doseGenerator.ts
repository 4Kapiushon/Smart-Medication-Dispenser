import { DoseStatus } from '@prisma/client';
import { config } from '../config';
import { prisma } from '../db';
import { computeDoseTimes, DEFAULT_SLOT_TIMES, type SlotName } from '../lib/doseTimes';

/**
 * Makes the upcoming DoseEvent rows of a patient match their current schedules and slot times.
 * - creates missing future doses (unique on scheduleId + scheduledAt, so it is safe to repeat)
 * - removes future SCHEDULED doses that no longer match (schedule edited / deactivated)
 * - never touches doses that already happened, so history is preserved
 */
export async function regenerateForPatient(patientId: string, now = new Date()): Promise<void> {
  const patient = await prisma.patient.findUnique({
    where: { id: patientId },
    select: { timezone: true, slotTimes: true },
  });
  if (!patient) return;

  const slotTimes: Record<SlotName, string> = { ...DEFAULT_SLOT_TIMES };
  for (const s of patient.slotTimes) slotTimes[s.slot] = s.localTime;

  const schedules = await prisma.schedule.findMany({
    where: { active: true, medication: { patientId, active: true } },
  });

  const desired = new Map<string, { scheduleId: string; scheduledAt: Date }>();
  for (const schedule of schedules) {
    const times = computeDoseTimes(schedule, slotTimes, patient.timezone, now, config.doseHorizonDays);
    for (const scheduledAt of times) {
      desired.set(`${schedule.id}|${scheduledAt.getTime()}`, { scheduleId: schedule.id, scheduledAt });
    }
  }

  const existing = await prisma.doseEvent.findMany({
    where: { patientId, status: DoseStatus.SCHEDULED, scheduledAt: { gt: now } },
    select: { id: true, scheduleId: true, scheduledAt: true },
  });
  const staleIds = existing
    .filter((e) => !desired.has(`${e.scheduleId}|${e.scheduledAt.getTime()}`))
    .map((e) => e.id);

  if (staleIds.length > 0) {
    await prisma.doseEvent.deleteMany({
      where: { id: { in: staleIds }, status: DoseStatus.SCHEDULED },
    });
  }
  if (desired.size > 0) {
    await prisma.doseEvent.createMany({
      data: [...desired.values()].map((d) => ({ patientId, ...d })),
      skipDuplicates: true,
    });
  }
}

export async function regenerateAll(): Promise<void> {
  const patients = await prisma.patient.findMany({
    where: { medications: { some: { active: true } } },
    select: { id: true },
  });
  for (const p of patients) {
    try {
      await regenerateForPatient(p.id);
    } catch (err) {
      console.error(`[scheduler] regenerate failed for patient ${p.id}`, err);
    }
  }
}
