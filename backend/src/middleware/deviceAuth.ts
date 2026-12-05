import type { Device } from '@prisma/client';
import { prisma } from '../db';
import { sha256Hex } from '../lib/crypto';
import { ah, HttpError } from '../lib/errors';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      device?: Device;
    }
  }
}

/**
 * Authenticates the dispenser by header `X-Device-Key`. Only a SHA-256 hash of the key is stored.
 * (SHA-256 is fine here because the key is a long random token, not a human password.)
 */
export const deviceAuth = ah(async (req, _res, next) => {
  const key = req.header('x-device-key');
  if (!key) throw new HttpError(401, 'Missing X-Device-Key header');

  const device = await prisma.device.findUnique({ where: { apiKeyHash: sha256Hex(key) } });
  if (!device) throw new HttpError(401, 'Invalid device key');

  await prisma.device.update({ where: { id: device.id }, data: { lastSeenAt: new Date() } });
  req.device = device;
  next();
});
