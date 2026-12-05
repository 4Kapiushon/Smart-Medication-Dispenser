import cron, { type ScheduledTask } from 'node-cron';
import { DoseStatus } from '@prisma/client';
import { config } from '../config';
import { prisma } from '../db';
import { notifyPatientCircle } from './notifier';
import { regenerateAll } from './doseGenerator';

/** Sends a reminder for every dose that has just become due and has not been reminded yet. */
export async function sendDueReminders(now = new Date()): Promise<void> {
  const oldest = new Date(now.getTime() - config.missedGraceMin * 60_000);
  const due = await prisma.doseEvent.findMany({
    where: {
      status: DoseStatus.SCHEDULED,
      reminderSentAt: null,
      scheduledAt: { lte: now, gt: oldest },
    },
    select: {
      id: true,
      patientId: true,
      schedule: { select: { doseAmount: true, medication: { select: { name: true } } } },
    },
    take: 500,
  });

  for (const dose of due) {
    // claim first so two scheduler runs can never remind twice
    const claimed = await prisma.doseEvent.updateMany({
      where: { id: dose.id, reminderSentAt: null },
      data: { reminderSentAt: new Date() },
    });
    if (claimed.count === 0) continue;
    const { name } = dose.schedule.medication;
    await notifyPatientCircle(
      dose.patientId,
      { patient: true, caregivers: false },
      {
        type: 'REMINDER',
        doseEventId: dose.id,
        message: `Time to take ${name} (${dose.schedule.doseAmount}).`,
      },
    );
  }
}

/** Doses nobody confirmed within the grace period become MISSED and the caregivers are told. */
export async function markMissedDoses(now = new Date()): Promise<void> {
  const cutoff = new Date(now.getTime() - config.missedGraceMin * 60_000);
  const open: DoseStatus[] = [DoseStatus.SCHEDULED, DoseStatus.DISPENSED];
  const overdue = await prisma.doseEvent.findMany({
    where: { status: { in: open }, scheduledAt: { lt: cutoff } },
    select: {
      id: true,
      patientId: true,
      patient: { select: { fullName: true } },
      schedule: { select: { medication: { select: { name: true } } } },
    },
    take: 500,
  });

  for (const dose of overdue) {
    const updated = await prisma.doseEvent.updateMany({
      where: { id: dose.id, status: { in: open } },
      data: { status: DoseStatus.MISSED },
    });
    if (updated.count === 0) continue;
    await notifyPatientCircle(
      dose.patientId,
      { patient: false, caregivers: true },
      {
        type: 'MISSED_DOSE',
        doseEventId: dose.id,
        message: `${dose.patient.fullName} missed a dose of ${dose.schedule.medication.name}.`,
      },
    );
  }
}

async function minuteTick(): Promise<void> {
  await sendDueReminders();
  await markMissedDoses();
}

let tasks: ScheduledTask[] = [];
// Runs in progress, so a shutdown can wait for them before the database connection closes.
const running = new Set<Promise<void>>();

function track(name: string, fn: () => Promise<void>): Promise<void> {
  const run = fn().catch((err) => console.error(`[scheduler] ${name} failed`, err));
  running.add(run);
  void run.finally(() => running.delete(run));
  return run;
}

export function startScheduler(): void {
  // Guards stop a slow run from overlapping with the next one.
  let minuteRunning = false;
  let regenRunning = false;

  tasks.push(
    cron.schedule('* * * * *', async () => {
      if (minuteRunning) return;
      minuteRunning = true;
      try {
        await track('minute tick', minuteTick);
      } finally {
        minuteRunning = false;
      }
    }),
  );

  tasks.push(
    cron.schedule('*/10 * * * *', async () => {
      if (regenRunning) return;
      regenRunning = true;
      try {
        await track('regenerate tick', regenerateAll);
      } finally {
        regenRunning = false;
      }
    }),
  );

  // Fill the horizon right away at startup.
  void track('initial regenerate', regenerateAll);
  console.log('[scheduler] started');
}

/** Stops the timers and waits until runs that already started have finished. */
export async function stopScheduler(): Promise<void> {
  for (const t of tasks) t.stop();
  tasks = [];
  while (running.size > 0) await Promise.allSettled([...running]);
}
