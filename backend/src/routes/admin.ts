import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { prisma } from '../db';
import { ADMIN_USER_SELECT, resetAuditLine, temporaryPassword } from '../lib/adminUsers';
import { ah, HttpError } from '../lib/errors';
import { requireRole } from '../middleware/auth';
import { computeKpis } from '../services/kpis';

const router = Router();

router.get(
  '/admin/kpis',
  requireRole('ADMIN'),
  ah(async (_req, res) => {
    res.json(await computeKpis());
  }),
);

// All accounts, newest first. Only the fields in ADMIN_USER_SELECT: never passwordHash.
router.get(
  '/admin/users',
  requireRole('ADMIN'),
  ah(async (_req, res) => {
    const users = await prisma.user.findMany({ select: ADMIN_USER_SELECT, orderBy: { createdAt: 'desc' }, take: 1000 });
    res.json({ users });
  }),
);

// Sets a random temporary password and returns it ONCE; only its hash is stored. The user must
// choose a new password at the next sign-in. Admins change their own password on the Account page.
router.post(
  '/admin/users/:id/reset-password',
  requireRole('ADMIN'),
  ah(async (req, res) => {
    const adminId = req.user!.id;
    const targetId = req.params.id;
    if (targetId === adminId) {
      throw new HttpError(400, 'You cannot reset your own password here. Use Change password on the Account page.');
    }
    const target = await prisma.user.findUnique({ where: { id: targetId }, select: { id: true, emailVerifiedAt: true } });
    if (!target) throw new HttpError(404, 'User not found');

    const password = temporaryPassword();
    const passwordHash = await bcrypt.hash(password, 10);
    const user = await prisma.user.update({
      where: { id: target.id },
      // The admin hands the temporary password over in person, which also vouches for the account:
      // a reset account is never held back by email verification.
      data: { passwordHash, mustChangePassword: true, emailVerifiedAt: target.emailVerifiedAt ?? new Date() },
      select: ADMIN_USER_SELECT,
    });
    console.log(resetAuditLine(adminId, target.id, new Date()));

    res.setHeader('Cache-Control', 'no-store');
    res.json({ user, temporaryPassword: password });
  }),
);

export default router;
