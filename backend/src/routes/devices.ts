import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../config';
import { prisma } from '../db';
import { randomCode, randomToken, safeEqual, sha256Hex } from '../lib/crypto';
import { ah, HttpError } from '../lib/errors';
import { requireAccess } from '../lib/permissions';
import { requireRole } from '../middleware/auth';

const router = Router();

// Admin registers a dispenser at the factory/lab bench. The API key is shown ONCE: flash it
// into the firmware config. Only its hash is stored.
router.post(
  '/devices',
  requireRole('ADMIN'),
  ah(async (req, res) => {
    const { serial } = z.object({ serial: z.string().trim().min(3).max(64) }).parse(req.body);
    const apiKey = `dev_${randomToken(24)}`;
    const pairingCode = randomCode(8);
    const device = await prisma.device.create({
      data: { serial, apiKeyHash: sha256Hex(apiKey), pairingCode },
      select: { id: true, serial: true },
    });
    res.status(201).json({ device, apiKey, pairingCode });
  }),
);

const pairLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false });

// The patient/caregiver links a dispenser to a patient using serial + pairing code (printed on the box).
router.post(
  '/devices/pair',
  pairLimiter,
  ah(async (req, res) => {
    const body = z
      .object({
        serial: z.string().trim().min(3).max(64),
        pairingCode: z.string().trim().toUpperCase().min(4).max(20),
        patientId: z.string().min(1),
      })
      .parse(req.body);
    await requireAccess(req.user!, body.patientId, 'edit');

    const device = await prisma.device.findUnique({ where: { serial: body.serial } });
    // same message for "unknown serial" and "wrong code" so serials cannot be enumerated
    if (!device || !device.pairingCode || !safeEqual(device.pairingCode, body.pairingCode)) {
      throw new HttpError(400, 'Wrong serial or pairing code');
    }
    if (device.patientId && device.patientId !== body.patientId) {
      throw new HttpError(409, 'Device is already paired with another patient');
    }
    await prisma.device.update({
      where: { id: device.id },
      data: { patientId: body.patientId, pairingCode: null },
    });
    res.json({ paired: true, serial: device.serial });
  }),
);

router.get(
  '/patients/:id/device',
  ah(async (req, res) => {
    await requireAccess(req.user!, req.params.id, 'view');
    const device = await prisma.device.findFirst({
      where: { patientId: req.params.id },
      // a patient can have more than one paired device (e.g. a replacement): show the most recently seen
      orderBy: [{ lastSeenAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
      select: { serial: true, lastSeenAt: true, firmwareVersion: true },
    });
    if (!device) {
      res.json({ paired: false });
      return;
    }
    const online =
      !!device.lastSeenAt && Date.now() - device.lastSeenAt.getTime() < config.deviceOnlineSec * 1000;
    res.json({ paired: true, online, ...device });
  }),
);

export default router;
