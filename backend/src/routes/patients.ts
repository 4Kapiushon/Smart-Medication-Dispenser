import { Router } from 'express';
import { LinkStatus, Prisma, type Slot } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../db';
import { randomCode } from '../lib/crypto';
import { DEFAULT_SLOT_TIMES, SLOTS } from '../lib/doseTimes';
import { ah, HttpError } from '../lib/errors';
import { requireAccess } from '../lib/permissions';
import { isValidHHmm, isValidTimeZone } from '../lib/time';
import { requireRole } from '../middleware/auth';
import { regenerateForPatient } from '../services/doseGenerator';

const router = Router();
const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// ---- list / create / read patients -------------------------------------------------------

router.get(
  '/patients',
  ah(async (req, res) => {
    const user = req.user!;
    const where: Prisma.PatientWhereInput =
      user.role === 'ADMIN'
        ? {}
        : {
            OR: [
              { userId: user.id },
              { careLinks: { some: { memberUserId: user.id, status: LinkStatus.ACTIVE } } },
            ],
          };
    const patients = await prisma.patient.findMany({
      where,
      select: {
        id: true,
        fullName: true,
        timezone: true,
        devices: { select: { lastSeenAt: true }, take: 1 },
      },
      orderBy: { fullName: 'asc' },
    });
    res.json({ patients });
  }),
);

const createPatientSchema = z.object({
  fullName: z.string().trim().min(1).max(100),
  timezone: z.string().refine(isValidTimeZone, 'Invalid timezone').default('Europe/Istanbul'),
});

// A caregiver registers an elderly relative who has no login of their own.
router.post(
  '/patients',
  requireRole('CAREGIVER', 'ADMIN'),
  ah(async (req, res) => {
    const body = createPatientSchema.parse(req.body);
    const user = req.user!;
    const patient = await prisma.patient.create({
      data: {
        fullName: body.fullName,
        timezone: body.timezone,
        createdById: user.id,
        slotTimes: { create: SLOTS.map((slot) => ({ slot, localTime: DEFAULT_SLOT_TIMES[slot] })) },
        ...(user.role === 'CAREGIVER'
          ? {
              careLinks: {
                create: { memberUserId: user.id, canEdit: true, status: LinkStatus.ACTIVE, relation: 'caregiver' },
              },
            }
          : {}),
      },
      select: { id: true, fullName: true, timezone: true },
    });
    res.status(201).json({ patient });
  }),
);

router.get(
  '/patients/:id',
  ah(async (req, res) => {
    const access = await requireAccess(req.user!, req.params.id, 'view');
    const patient = await prisma.patient.findUnique({
      where: { id: req.params.id },
      select: { id: true, fullName: true, timezone: true, createdAt: true },
    });
    res.json({ patient, access });
  }),
);

// ---- slot times (Morning / Noon / Evening / Night -> clock time) -------------------------

const hhmm = z.string().refine(isValidHHmm, 'Use HH:mm, 24-hour');
const slotTimesSchema = z
  .object({ MORNING: hhmm, NOON: hhmm, EVENING: hhmm, NIGHT: hhmm })
  .partial()
  .strict();

async function readSlotTimes(patientId: string) {
  const rows = await prisma.slotTime.findMany({ where: { patientId } });
  const out: Record<string, string> = { ...DEFAULT_SLOT_TIMES };
  for (const r of rows) out[r.slot] = r.localTime;
  return out;
}

router.get(
  '/patients/:id/slot-times',
  ah(async (req, res) => {
    await requireAccess(req.user!, req.params.id, 'view');
    res.json({ slotTimes: await readSlotTimes(req.params.id) });
  }),
);

router.put(
  '/patients/:id/slot-times',
  ah(async (req, res) => {
    await requireAccess(req.user!, req.params.id, 'edit');
    const body = slotTimesSchema.parse(req.body);
    const patientId = req.params.id;
    for (const [slot, localTime] of Object.entries(body) as [Slot, string][]) {
      await prisma.slotTime.upsert({
        where: { patientId_slot: { patientId, slot } },
        update: { localTime },
        create: { patientId, slot, localTime },
      });
    }
    await regenerateForPatient(patientId);
    res.json({ slotTimes: await readSlotTimes(patientId) });
  }),
);

// ---- care links: invite a caregiver / doctor ---------------------------------------------

const inviteSchema = z.object({
  relation: z.string().trim().min(1).max(50).default('caregiver'),
  canEdit: z.boolean().default(false),
});

router.post(
  '/patients/:id/invite',
  ah(async (req, res) => {
    await requireAccess(req.user!, req.params.id, 'edit');
    const body = inviteSchema.parse(req.body ?? {});
    const link = await prisma.careLink.create({
      data: {
        patientId: req.params.id,
        relation: body.relation,
        canEdit: body.canEdit,
        status: LinkStatus.PENDING,
        inviteCode: randomCode(8),
        inviteExpiresAt: new Date(Date.now() + INVITE_TTL_MS),
      },
      select: { id: true, inviteCode: true, inviteExpiresAt: true, canEdit: true },
    });
    res.status(201).json({ invite: link });
  }),
);

router.post(
  '/care-links/accept',
  requireRole('CAREGIVER', 'DOCTOR'),
  ah(async (req, res) => {
    const { code } = z.object({ code: z.string().trim().toUpperCase().min(4).max(20) }).parse(req.body);
    const user = req.user!;

    const link = await prisma.careLink.findUnique({
      where: { inviteCode: code },
      include: { patient: { select: { userId: true } } },
    });
    if (!link || link.status !== LinkStatus.PENDING || !link.inviteExpiresAt || link.inviteExpiresAt < new Date()) {
      throw new HttpError(400, 'Invalid or expired invite code');
    }
    if (link.patient.userId === user.id) throw new HttpError(400, 'You cannot link to yourself');

    const already = await prisma.careLink.findUnique({
      where: { patientId_memberUserId: { patientId: link.patientId, memberUserId: user.id } },
    });
    if (already) throw new HttpError(409, 'You are already linked to this patient');

    const updated = await prisma.careLink.update({
      where: { id: link.id },
      data: { memberUserId: user.id, status: LinkStatus.ACTIVE, inviteCode: null, inviteExpiresAt: null },
      select: { id: true, patientId: true, canEdit: true },
    });
    res.json({ careLink: updated });
  }),
);

router.get(
  '/patients/:id/care-links',
  ah(async (req, res) => {
    const access = await requireAccess(req.user!, req.params.id, 'view');
    if (access === 'viewer') throw new HttpError(403, 'Not allowed');
    const links = await prisma.careLink.findMany({
      where: { patientId: req.params.id },
      select: {
        id: true,
        relation: true,
        canEdit: true,
        status: true,
        member: { select: { id: true, name: true, role: true } },
      },
    });
    res.json({ careLinks: links });
  }),
);

// The patient/editors can remove anyone; a member can remove themselves.
router.delete(
  '/care-links/:id',
  ah(async (req, res) => {
    const link = await prisma.careLink.findUnique({ where: { id: req.params.id } });
    if (!link) throw new HttpError(404, 'Care link not found');
    if (link.memberUserId !== req.user!.id) {
      await requireAccess(req.user!, link.patientId, 'edit');
    }
    await prisma.careLink.delete({ where: { id: link.id } });
    res.status(204).end();
  }),
);

export default router;
