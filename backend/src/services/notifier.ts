import { LinkStatus, type NotificationType, type Role } from '@prisma/client';
import { config } from '../config';
import { prisma } from '../db';
import { sendMail } from './mail';
import { isPushConfigured, pushToTargets, type PushPayload } from './push';

interface Audience {
  patient?: boolean; // the patient's own login, if they have one
  caregivers?: boolean; // ACTIVE linked members with role CAREGIVER
}

export async function recipientsFor(patientId: string, audience: Audience): Promise<string[]> {
  const patient = await prisma.patient.findUnique({
    where: { id: patientId },
    select: {
      userId: true,
      careLinks: {
        where: { status: LinkStatus.ACTIVE, memberUserId: { not: null } },
        select: { memberUserId: true, member: { select: { role: true } } },
      },
    },
  });
  if (!patient) return [];

  const ids = new Set<string>();
  if (audience.patient && patient.userId) ids.add(patient.userId);
  if (audience.caregivers) {
    for (const link of patient.careLinks) {
      if (link.memberUserId && link.member?.role === 'CAREGIVER') ids.add(link.memberUserId);
    }
  }
  return [...ids];
}

export interface NotificationInput {
  type: NotificationType;
  message: string;
  doseEventId?: string;
}

/** Only these types are emailed, and only to caregivers. */
export const EMAIL_TYPES: NotificationType[] = ['MISSED_DOSE', 'DEVICE_ERROR'];

const TITLES: Record<NotificationType, string> = {
  REMINDER: 'Time for your medication',
  MISSED_DOSE: 'Missed dose',
  DEVICE_ERROR: 'Dispenser problem',
};

/** Page opened when a push notification is tapped. */
export function pushUrl(role: Role, patientId: string): string {
  if (role === 'PATIENT') return '/app';
  if (role === 'CAREGIVER' || role === 'DOCTOR') return `/care/patients/${patientId}`;
  return '/notifications';
}

export function shouldEmail(type: NotificationType, user: { role: Role; emailEnabled: boolean }): boolean {
  return EMAIL_TYPES.includes(type) && user.role === 'CAREGIVER' && user.emailEnabled;
}

/**
 * Push and email for notifications that were just stored. Never throws: a broken push service or
 * mail server must not break the scheduler or the device API. Subscriptions the push service
 * reports as gone (404/410) are deleted.
 */
export async function deliverExternally(userIds: string[], patientId: string, input: NotificationInput): Promise<void> {
  try {
    const wantPush = isPushConfigured();
    const users = await prisma.user.findMany({
      where: { id: { in: userIds } },
      select: {
        id: true,
        email: true,
        role: true,
        pushEnabled: true,
        emailEnabled: true,
        pushSubscriptions: wantPush ? { select: { id: true, endpoint: true, p256dh: true, auth: true } } : false,
      },
    });

    const jobs: Promise<unknown>[] = [];
    for (const user of users) {
      const subs = user.pushSubscriptions ?? [];
      if (wantPush && user.pushEnabled && subs.length > 0) {
        const payload: PushPayload = {
          title: TITLES[input.type],
          body: input.message,
          url: pushUrl(user.role, patientId),
          tag: input.doseEventId ? `${input.type}-${input.doseEventId}` : input.type,
        };
        jobs.push(
          pushToTargets(subs, payload).then(async ({ gone }) => {
            if (gone.length > 0) {
              await prisma.pushSubscription.deleteMany({ where: { id: { in: gone } } });
              console.log(`[push] removed ${gone.length} expired subscription(s)`);
            }
          }),
        );
      }
      if (shouldEmail(input.type, user)) {
        const link = config.appUrl ? `\n\nOpen the app: ${config.appUrl}${pushUrl(user.role, patientId)}` : '';
        jobs.push(
          sendMail({
            to: user.email,
            subject: `${TITLES[input.type]}: ${input.message}`,
            text: `${input.message}${link}\n\nYou receive this email because you follow this patient in the Smart Medication Dispenser app. You can turn emails off under Notifications > Settings.`,
          }),
        );
      }
    }
    const results = await Promise.allSettled(jobs);
    for (const r of results) {
      if (r.status === 'rejected') console.error('[notify] delivery failed', r.reason);
    }
  } catch (err) {
    console.error('[notify] delivery failed', err);
  }
}

// Deliveries run in the background so a slow push service never delays the scheduler or the
// dispenser's request. They are tracked so tests and a graceful shutdown can wait for them.
const pending = new Set<Promise<void>>();

/** Waits until every background push/email started so far has finished. */
export async function flushDeliveries(): Promise<void> {
  while (pending.size > 0) await Promise.allSettled([...pending]);
}

/**
 * Stores an in-app notification for each recipient, then sends Web Push to their subscribed
 * browsers/phones and (MISSED_DOSE / DEVICE_ERROR, caregivers only) an email, in the background.
 */
export async function notifyPatientCircle(patientId: string, audience: Audience, input: NotificationInput): Promise<void> {
  const userIds = await recipientsFor(patientId, audience);
  if (userIds.length === 0) return;
  await prisma.notification.createMany({
    data: userIds.map((userId) => ({
      userId,
      type: input.type,
      message: input.message,
      doseEventId: input.doseEventId,
    })),
  });
  console.log(`[notify] ${input.type} -> ${userIds.length} recipient(s): ${input.message}`);

  const job = deliverExternally(userIds, patientId, input);
  pending.add(job);
  void job.finally(() => pending.delete(job));
}
