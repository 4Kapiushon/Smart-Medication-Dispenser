// The contract between the dispenser firmware and the server. See docs/device-api-contract.md.
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { DoseStatus, type Device } from '@prisma/client';
import { z } from 'zod';
import { config } from '../config';
import { prisma } from '../db';
import { deviceTransitions } from '../lib/doseState';
import { ah, HttpError } from '../lib/errors';
import { deviceAuth } from '../middleware/deviceAuth';
import { notifyPatientCircle } from '../services/notifier';

const router = Router();

router.use(
  rateLimit({ windowMs: 60 * 1000, limit: 300, standardHeaders: true, legacyHeaders: false }),
  deviceAuth,
);

function pairedPatientId(device: Device): string {
  if (!device.patientId) throw new HttpError(409, 'Device is not paired with a patient yet');
  return device.patientId;
}

// GET /device/v1/schedule?hours=48  -> doses the device should handle, oldest first
router.get(
  '/schedule',
  ah(async (req, res) => {
    const patientId = pairedPatientId(req.device!);
    const { hours } = z.object({ hours: z.coerce.number().int().min(1).max(168).default(48) }).parse(req.query);
    const now = new Date();

    const doses = await prisma.doseEvent.findMany({
      where: {
        patientId,
        status: { in: [DoseStatus.SCHEDULED, DoseStatus.DISPENSED] },
        scheduledAt: {
          gte: new Date(now.getTime() - config.missedGraceMin * 60_000),
          lte: new Date(now.getTime() + hours * 3_600_000),
        },
      },
      orderBy: { scheduledAt: 'asc' },
      select: {
        id: true,
        scheduledAt: true,
        status: true,
        schedule: {
          select: { slot: true, doseAmount: true, medication: { select: { name: true, strength: true } } },
        },
      },
    });

    res.json({
      serverTime: now.toISOString(),
      doses: doses.map((d) => ({
        doseId: d.id,
        scheduledAt: d.scheduledAt.toISOString(),
        status: d.status,
        slot: d.schedule.slot,
        amount: d.schedule.doseAmount,
        medication: d.schedule.medication.name,
        strength: d.schedule.medication.strength,
      })),
    });
  }),
);

const eventSchema = z.object({
  doseId: z.string().min(1),
  type: z.enum(['dispensed', 'taken', 'missed', 'error']),
  ts: z.string().datetime({ offset: true }).optional(),
  errorCode: z.string().trim().max(50).optional(),
});

// POST /device/v1/events -> report what happened. Safe to retry: repeated events change nothing.
router.post(
  '/events',
  ah(async (req, res) => {
    const patientId = pairedPatientId(req.device!);
    const body = eventSchema.parse(req.body);

    const dose = await prisma.doseEvent.findFirst({
      where: { id: body.doseId, patientId },
      select: {
        id: true,
        patient: { select: { fullName: true } },
        schedule: { select: { medication: { select: { name: true } } } },
      },
    });
    if (!dose) throw new HttpError(404, 'Unknown dose');

    // A device clock in the future is not trusted: fall back to server time.
    const now = new Date();
    let ts = body.ts ? new Date(body.ts) : now;
    if (ts.getTime() > now.getTime() + 5 * 60_000) ts = now;

    let applied = false;
    for (const rule of deviceTransitions(body.type, ts, body.errorCode)) {
      const result = await prisma.doseEvent.updateMany({
        where: { id: dose.id, status: { in: rule.from } },
        data: rule.data,
      });
      if (result.count > 0) {
        applied = true;
        break;
      }
    }

    if (applied && (body.type === 'error' || body.type === 'missed')) {
      const medication = dose.schedule.medication.name;
      if (body.type === 'error') {
        await prisma.deviceLog.create({
          data: {
            deviceId: req.device!.id,
            level: 'error',
            message: `Dose ${dose.id}: ${body.errorCode ?? 'UNKNOWN'}`.slice(0, 500),
          },
        });
        await notifyPatientCircle(
          patientId,
          { patient: true, caregivers: true },
          {
            type: 'DEVICE_ERROR',
            doseEventId: dose.id,
            message: `The dispenser reported a problem with ${medication} (${body.errorCode ?? 'UNKNOWN'}).`,
          },
        );
      } else {
        await notifyPatientCircle(
          patientId,
          { patient: false, caregivers: true },
          {
            type: 'MISSED_DOSE',
            doseEventId: dose.id,
            message: `${dose.patient.fullName} missed a dose of ${medication}.`,
          },
        );
      }
    }

    const current = await prisma.doseEvent.findUnique({ where: { id: dose.id }, select: { status: true } });
    res.json({ applied, status: current?.status });
  }),
);

// POST /device/v1/heartbeat -> "I am alive". Also updates lastSeenAt (done in deviceAuth).
router.post(
  '/heartbeat',
  ah(async (req, res) => {
    const body = z
      .object({
        firmwareVersion: z.string().trim().max(50).optional(),
        message: z.string().trim().max(500).optional(),
      })
      .parse(req.body ?? {});
    const device = req.device!;
    if (body.firmwareVersion && body.firmwareVersion !== device.firmwareVersion) {
      await prisma.device.update({ where: { id: device.id }, data: { firmwareVersion: body.firmwareVersion } });
    }
    if (body.message) {
      await prisma.deviceLog.create({ data: { deviceId: device.id, level: 'info', message: body.message } });
    }
    res.json({ serverTime: new Date().toISOString(), paired: !!device.patientId });
  }),
);

export default router;
