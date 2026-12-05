import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db';
import { ah, HttpError } from '../lib/errors';

const router = Router();

router.get(
  '/notifications',
  ah(async (req, res) => {
    const { unread } = z.object({ unread: z.enum(['0', '1']).default('0') }).parse(req.query);
    const notifications = await prisma.notification.findMany({
      where: { userId: req.user!.id, ...(unread === '1' ? { readAt: null } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    res.json({ notifications });
  }),
);

router.post(
  '/notifications/:id/read',
  ah(async (req, res) => {
    const result = await prisma.notification.updateMany({
      where: { id: req.params.id, userId: req.user!.id, readAt: null },
      data: { readAt: new Date() },
    });
    if (result.count === 0) {
      const exists = await prisma.notification.findFirst({ where: { id: req.params.id, userId: req.user!.id } });
      if (!exists) throw new HttpError(404, 'Notification not found');
    }
    res.status(204).end();
  }),
);

export default router;
