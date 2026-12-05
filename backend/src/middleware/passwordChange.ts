import { prisma } from '../db';
import { ah, HttpError } from '../lib/errors';

/**
 * After an admin reset, the account may only use /api/auth/* (me, change-password, logout) until
 * it has a new password. Read from the database on each request, so sessions that were opened
 * before the reset are held back too. Runs after requireAuth.
 */
export const requirePasswordUpToDate = ah(async (req, _res, next) => {
  const user = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { mustChangePassword: true } });
  if (user?.mustChangePassword) throw new HttpError(403, 'Password change required');
  next();
});
