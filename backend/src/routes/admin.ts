import { Router } from 'express';
import { ah } from '../lib/errors';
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

export default router;
