import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config';
import { prisma } from '../db';
import { ah } from '../lib/errors';
import { isMailConfigured } from '../services/mail';

const router = Router();

// The browser's PushSubscription.toJSON(). Endpoints are https URLs of the browser's push service.
const subscriptionSchema = z.object({
  endpoint: z.string().url().max(2000).startsWith('https://'),
  keys: z.object({
    p256dh: z.string().min(1).max(200),
    auth: z.string().min(1).max(100),
  }),
});

// Subscribe this browser for the signed-in user. If the browser was subscribed for another account
// before (shared phone), it now belongs to the account that is signed in.
router.post(
  '/push/subscribe',
  ah(async (req, res) => {
    const body = subscriptionSchema.parse(req.body);
    const data = { userId: req.user!.id, p256dh: body.keys.p256dh, auth: body.keys.auth };
    await prisma.pushSubscription.upsert({
      where: { endpoint: body.endpoint },
      create: { endpoint: body.endpoint, ...data },
      update: data,
    });
    res.status(201).json({ subscribed: true });
  }),
);

router.delete(
  '/push/subscribe',
  ah(async (req, res) => {
    const { endpoint } = z.object({ endpoint: z.string().min(1).max(2000) }).parse(req.body);
    await prisma.pushSubscription.deleteMany({ where: { endpoint, userId: req.user!.id } });
    res.status(204).end();
  }),
);

async function settingsOf(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { pushEnabled: true, emailEnabled: true, role: true, _count: { select: { pushSubscriptions: true } } },
  });
  return {
    pushEnabled: user.pushEnabled,
    emailEnabled: user.emailEnabled,
    pushAvailable: config.push !== null, // the server has VAPID keys
    emailAvailable: isMailConfigured(), // the server has SMTP settings
    emailApplies: user.role === 'CAREGIVER', // emails go to caregivers only
    subscriptions: user._count.pushSubscriptions,
  };
}

router.get(
  '/notification-settings',
  ah(async (req, res) => {
    res.json(await settingsOf(req.user!.id));
  }),
);

router.put(
  '/notification-settings',
  ah(async (req, res) => {
    const body = z
      .object({ pushEnabled: z.boolean().optional(), emailEnabled: z.boolean().optional() })
      .strict()
      .parse(req.body);
    await prisma.user.update({ where: { id: req.user!.id }, data: body });
    res.json(await settingsOf(req.user!.id));
  }),
);

export default router;
