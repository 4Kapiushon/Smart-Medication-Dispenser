import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../db';
import { ah, HttpError } from '../lib/errors';
import { DEFAULT_SLOT_TIMES, SLOTS } from '../lib/doseTimes';
import { changePasswordSchema } from '../lib/passwordChange';
import { isValidTimeZone } from '../lib/time';
import { COOKIE_NAME, cookieOptions, requireAuth, signToken } from '../middleware/auth';

const router = Router();

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
});

// bcrypt only looks at the first 72 bytes of a password.
const registerSchema = z.object({
  email: z
    .string()
    .email()
    .max(254)
    .transform((s) => s.trim().toLowerCase()),
  password: z.string().min(8).max(72),
  name: z.string().trim().min(1).max(100),
  role: z.enum(['PATIENT', 'CAREGIVER', 'DOCTOR']), // ADMIN is never self-registered
  timezone: z.string().refine(isValidTimeZone, 'Invalid timezone').optional(),
});

const loginSchema = z.object({
  email: z.string().email().transform((s) => s.trim().toLowerCase()),
  password: z.string().min(1).max(72),
});

// Compared when the email is unknown, so response time does not reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

// Explicit fields only: never spread a User row into a response (it holds passwordHash).
function publicUser(u: { id: string; email: string; name: string; role: string; mustChangePassword: boolean }) {
  return { id: u.id, email: u.email, name: u.name, role: u.role, mustChangePassword: u.mustChangePassword };
}

router.post(
  '/register',
  limiter,
  ah(async (req, res) => {
    const body = registerSchema.parse(req.body);
    const passwordHash = await bcrypt.hash(body.password, 10);

    const { user, patientId } = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { email: body.email, passwordHash, name: body.name, role: body.role },
      });
      let patientId: string | null = null;
      if (body.role === 'PATIENT') {
        const patient = await tx.patient.create({
          data: {
            userId: user.id,
            fullName: body.name,
            timezone: body.timezone ?? 'Europe/Istanbul',
            createdById: user.id,
            slotTimes: { create: SLOTS.map((slot) => ({ slot, localTime: DEFAULT_SLOT_TIMES[slot] })) },
          },
        });
        patientId = patient.id;
      }
      return { user, patientId };
    });

    const token = signToken({ id: user.id, role: user.role });
    res.cookie(COOKIE_NAME, token, cookieOptions);
    // `token` in the body is for API tools and tests; the web app should rely on the httpOnly cookie.
    res.status(201).json({ user: publicUser(user), patientId, token });
  }),
);

router.post(
  '/login',
  limiter,
  ah(async (req, res) => {
    const body = loginSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { email: body.email } });
    const ok = await bcrypt.compare(body.password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok) throw new HttpError(401, 'Wrong email or password');

    const token = signToken({ id: user.id, role: user.role });
    res.cookie(COOKIE_NAME, token, cookieOptions);
    res.json({ user: publicUser(user), token });
  }),
);

router.post('/logout', (_req, res) => {
  res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: undefined });
  res.status(204).end();
});

// Same limits as login: the current password could otherwise be guessed with a stolen session.
const changePasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
});

router.post(
  '/change-password',
  changePasswordLimiter,
  requireAuth,
  ah(async (req, res) => {
    const body = changePasswordSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user) throw new HttpError(401, 'Account no longer exists');
    // 400, not 401: a 401 means "not signed in" and would sign the user out of the web app.
    if (!(await bcrypt.compare(body.currentPassword, user.passwordHash))) {
      throw new HttpError(400, 'Current password is wrong');
    }
    const passwordHash = await bcrypt.hash(body.newPassword, 10);
    // also ends a forced change after an admin reset
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash, mustChangePassword: false } });
    res.status(204).end();
  }),
);

router.get(
  '/me',
  requireAuth,
  ah(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      include: { patientProfile: { select: { id: true } } },
    });
    if (!user) throw new HttpError(401, 'Account no longer exists');
    res.json({ user: publicUser(user), patientId: user.patientProfile?.id ?? null });
  }),
);

export default router;
