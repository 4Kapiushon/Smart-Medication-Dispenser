import { Router } from 'express';
import { DoseStatus } from '@prisma/client';
import { z } from 'zod';
import { config } from '../config';
import { prisma } from '../db';
import { isTooEarlyToConfirm } from '../lib/doseState';
import { ah, HttpError } from '../lib/errors';
import { requireAccess } from '../lib/permissions';
import { computeAdherence } from '../services/adherence';

const router = Router();
const DAY_MS = 86_400_000;

const rangeSchema = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

router.get(
  '/patients/:id/doses',
  ah(async (req, res) => {
    await requireAccess(req.user!, req.params.id, 'view');
    const q = rangeSchema.parse(req.query);
    const now = Date.now();
    const from = q.from ?? new Date(now - 7 * DAY_MS);
    const to = q.to ?? new Date(now + 2 * DAY_MS);

    const doses = await prisma.doseEvent.findMany({
      where: { patientId: req.params.id, scheduledAt: { gte: from, lte: to } },
      orderBy: { scheduledAt: 'asc' },
      take: 500,
      select: {
        id: true,
        scheduledAt: true,
        status: true,
        dispensedAt: true,
        takenAt: true,
        confirmedVia: true,
        errorCode: true,
        schedule: {
          select: {
            slot: true,
            doseAmount: true,
            medication: { select: { id: true, name: true, strength: true } },
          },
        },
      },
    });
    res.json({
      doses: doses.map(({ schedule, ...d }) => ({
        ...d,
        slot: schedule.slot,
        doseAmount: schedule.doseAmount,
        medication: schedule.medication,
      })),
    });
  }),
);

// Manual "I took it" from the web app (the dispenser has its own path: POST /device/v1/events).
router.post(
  '/doses/:id/confirm',
  ah(async (req, res) => {
    const dose = await prisma.doseEvent.findUnique({ where: { id: req.params.id } });
    if (!dose) throw new HttpError(404, 'Dose not found');
    await requireAccess(req.user!, dose.patientId, 'edit');

    if (isTooEarlyToConfirm(dose.scheduledAt, new Date(), config.confirmEarlyMin)) {
      throw new HttpError(400, 'This dose is not due yet');
    }

    const updated = await prisma.doseEvent.updateMany({
      where: {
        id: dose.id,
        status: { in: [DoseStatus.SCHEDULED, DoseStatus.DISPENSED, DoseStatus.MISSED, DoseStatus.ERROR] },
      },
      data: { status: DoseStatus.TAKEN, takenAt: new Date(), confirmedVia: 'APP' },
    });
    const current = await prisma.doseEvent.findUnique({
      where: { id: dose.id },
      select: { id: true, status: true, takenAt: true, confirmedVia: true },
    });
    res.json({ applied: updated.count > 0, dose: current });
  }),
);

router.get(
  '/patients/:id/adherence',
  ah(async (req, res) => {
    await requireAccess(req.user!, req.params.id, 'view');
    const { days } = z.object({ days: z.coerce.number().int().min(1).max(90).default(7) }).parse(req.query);
    res.json(await computeAdherence(req.params.id, days));
  }),
);

export default router;
