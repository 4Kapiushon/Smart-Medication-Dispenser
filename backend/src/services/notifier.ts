import { LinkStatus, type NotificationType } from '@prisma/client';
import { prisma } from '../db';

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

/**
 * Stores an in-app notification for each recipient.
 * NEXT STEP (not implemented yet): also send a Web Push / email here, so the phone is alerted.
 * Keep that call inside this function so the rest of the code does not change.
 */
export async function notifyPatientCircle(
  patientId: string,
  audience: Audience,
  input: { type: NotificationType; message: string; doseEventId?: string },
): Promise<void> {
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
}
