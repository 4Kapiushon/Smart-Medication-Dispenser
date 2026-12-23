import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../db';
import { ah, HttpError } from '../lib/errors';
import { DEFAULT_SLOT_TIMES, SLOTS } from '../lib/doseTimes';
import { hashVerificationToken, isTokenUsable, resendAllowed } from '../lib/emailVerification';
import { changePasswordSchema } from '../lib/passwordChange';
import { isValidTimeZone } from '../lib/time';
import { COOKIE_NAME, cookieOptions, requireAuth, signToken } from '../middleware/auth';
import { emailVerificationRequired, sendVerificationLink } from '../services/emailVerification';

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
    const mustVerify = emailVerificationRequired();

    const { user, patientId } = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        // While verification is not required, a new account counts as verified, so switching the
        // requirement on later never locks out people who signed up before.
        data: {
          email: body.email,
          passwordHash,
          name: body.name,
          role: body.role,
          emailVerifiedAt: mustVerify ? null : new Date(),
        },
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

    if (mustVerify) {
      // No session yet: the user signs in after opening the link in the email.
      await sendVerificationLink(user);
      res.status(201).json({ verificationRequired: true, email: user.email });
      return;
    }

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
    // Checked only after a correct password, so this answer reveals nothing to someone guessing emails.
    if (!user.emailVerifiedAt && emailVerificationRequired()) {
      throw new HttpError(403, 'Please confirm your email address first. Check your inbox for the link.', 'EMAIL_NOT_VERIFIED');
    }

    const token = signToken({ id: user.id, role: user.role });
    res.cookie(COOKIE_NAME, token, cookieOptions);
    res.json({ user: publicUser(user), token });
  }),
);

// ---- email verification (only does something when EMAIL_VERIFICATION_REQUIRED is in effect) ----

const verifyLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false });

// The web page /verify-email?token=... sends the token here when the user presses "Confirm my email"
// (a button, not on page load, so mail scanners that open links cannot use up the single-use link).
router.post(
  '/verify-email',
  verifyLimiter,
  ah(async (req, res) => {
    const { token } = z.object({ token: z.string().trim().min(16).max(200) }).parse(req.body);
    const tokenHash = hashVerificationToken(token);
    const now = new Date();
    const user = await prisma.user.findUnique({
      where: { emailVerifyTokenHash: tokenHash },
      select: { id: true, emailVerifyExpiresAt: true },
    });
    if (!user || !isTokenUsable(user.emailVerifyExpiresAt, now)) {
      throw new HttpError(400, 'This link is not valid or has expired. Request a new one.', 'INVALID_TOKEN');
    }
    // Single use: only the request that clears the hash wins, even if two arrive at the same moment.
    const used = await prisma.user.updateMany({
      where: { id: user.id, emailVerifyTokenHash: tokenHash },
      data: { emailVerifiedAt: now, emailVerifyTokenHash: null, emailVerifyExpiresAt: null },
    });
    if (used.count === 0) {
      throw new HttpError(400, 'This link is not valid or has expired. Request a new one.', 'INVALID_TOKEN');
    }
    res.json({ verified: true });
  }),
);

// Strict per IP; on top of that one email per account per RESEND_COOLDOWN_SEC.
const resendLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false });

// Always the same answer, whether or not the email has an account or is already verified.
router.post(
  '/resend-verification',
  resendLimiter,
  ah(async (req, res) => {
    const { email } = z
      .object({ email: z.string().email().max(254).transform((s) => s.trim().toLowerCase()) })
      .parse(req.body);
    if (emailVerificationRequired()) {
      const user = await prisma.user.findUnique({
        where: { email },
        select: { id: true, email: true, name: true, emailVerifiedAt: true, emailVerifyExpiresAt: true },
      });
      if (user && !user.emailVerifiedAt && resendAllowed(user.emailVerifyExpiresAt)) {
        await sendVerificationLink(user);
      }
    }
    res.status(202).json({
      message:
        'If this address has an account that still needs confirming, a link is on its way. A new one is sent at most once a minute.',
    });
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
