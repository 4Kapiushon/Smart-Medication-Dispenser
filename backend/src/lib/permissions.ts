import type { Role } from '@prisma/client';
import { prisma } from '../db';
import { HttpError } from './errors';

export type Access = 'owner' | 'editor' | 'viewer';

/**
 * What may this user do with this patient?
 *  - owner:  the patient themself
 *  - editor: admin, or an ACTIVE care link with canEdit
 *  - viewer: an ACTIVE care link without canEdit (typical doctor / read-only family member)
 */
export async function getAccess(
  user: { id: string; role: Role },
  patientId: string,
): Promise<Access | null> {
  if (user.role === 'ADMIN') return 'editor';

  const patient = await prisma.patient.findUnique({
    where: { id: patientId },
    select: {
      userId: true,
      careLinks: {
        where: { memberUserId: user.id, status: 'ACTIVE' },
        select: { canEdit: true },
      },
    },
  });
  if (!patient) return null;
  if (patient.userId === user.id) return 'owner';
  const link = patient.careLinks[0];
  if (!link) return null;
  return link.canEdit ? 'editor' : 'viewer';
}

/** Throws 404 (not 403) when there is no access, so patient ids cannot be probed. */
export async function requireAccess(
  user: { id: string; role: Role },
  patientId: string,
  need: 'view' | 'edit',
): Promise<Access> {
  const access = await getAccess(user, patientId);
  if (!access) throw new HttpError(404, 'Patient not found');
  if (need === 'edit' && access === 'viewer') throw new HttpError(403, 'Read-only access');
  return access;
}
