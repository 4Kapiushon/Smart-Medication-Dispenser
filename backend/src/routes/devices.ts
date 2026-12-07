import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../db';
import { randomCode, randomToken, safeEqual, sha256Hex } from '../lib/crypto';
import { DEVICE_ONLINE_WINDOW_SEC, deviceStatus } from '../lib/deviceStatus';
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
    // Already paired with this patient (e.g. the app retried after a network error): nothing to do.
    if (device && device.patientId === body.patientId) {
      res.json({ paired: true, serial: device.serial });
      return;
    }
    // same message for "unknown serial" and "wrong code" so serials cannot be enumerated
    if (!device || !device.pairingCode || !safeEqual(device.pairingCode, body.pairingCode)) {
      throw new HttpError(400, 'Wrong serial or pairing code');
    }
    if (device.patientId) {
      throw new HttpError(409, 'Device is already paired with another patient');
    }

    // Patient safety: one dispenser per patient, otherwise two devices would release the same dose.
    // The patient row is locked so two pairing requests at the same moment cannot both succeed.
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Patient" WHERE id = ${body.patientId} FOR UPDATE`;
      const other = await tx.device.findFirst({
        where: { patientId: body.patientId, id: { not: device.id } },
        select: { id: true },
      });
      if (other) throw new HttpError(409, 'This patient already has a paired device. Unpair it first.');
      const updated = await tx.device.updateMany({
        where: { id: device.id, patientId: null, pairingCode: device.pairingCode },
        data: { patientId: body.patientId, pairingCode: null },
      });
      if (updated.count === 0) throw new HttpError(409, 'Device is already paired with another patient');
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
      res.json({ paired: false, status: 'unpaired', online: false, onlineWindowSec: DEVICE_ONLINE_WINDOW_SEC });
      return;
    }
    // online/offline is decided here, not in the browser (see lib/deviceStatus.ts)
    res.json({ paired: true, ...deviceStatus(device.lastSeenAt), onlineWindowSec: DEVICE_ONLINE_WINDOW_SEC, ...device });
  }),
);

// Unpair: the dispenser stops receiving this patient's schedule (it gets 409 from /device/v1/schedule).
// A NEW pairing code is issued and shown once, so the device can be paired again (same or other patient).
// Normally there is one device; older data may have several, so every paired device is released.
router.delete(
  '/patients/:id/device',
  ah(async (req, res) => {
    await requireAccess(req.user!, req.params.id, 'edit');
    const unpaired = await prisma.$transaction(async (tx) => {
      const devices = await tx.device.findMany({ where: { patientId: req.params.id }, select: { id: true, serial: true } });
      const out: { serial: string; pairingCode: string }[] = [];
      for (const d of devices) {
        const pairingCode = randomCode(8);
        await tx.device.update({ where: { id: d.id }, data: { patientId: null, pairingCode } });
        out.push({ serial: d.serial, pairingCode });
      }
      return out;
    });
    if (unpaired.length === 0) throw new HttpError(404, 'No paired device');
    res.json({ unpaired });
  }),
);

export default router;
