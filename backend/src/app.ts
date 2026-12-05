import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { config } from './config';
import { prisma } from './db';
import { ah } from './lib/errors';
import { requireAuth } from './middleware/auth';
import { requirePasswordUpToDate } from './middleware/passwordChange';
import { errorHandler, notFoundHandler } from './middleware/error';
import { recordResponseTime } from './middleware/responseTime';
import adminRouter from './routes/admin';
import authRouter from './routes/auth';
import deviceApiRouter from './routes/deviceApi';
import devicesRouter from './routes/devices';
import dosesRouter from './routes/doses';
import medicationsRouter from './routes/medications';
import notificationsRouter from './routes/notifications';
import patientsRouter from './routes/patients';
import pushRouter from './routes/push';
import { cspDirectives, serveWebApp } from './webApp';

export function createApp() {
  const app = express();
  if (config.trustProxy > 0) app.set('trust proxy', config.trustProxy);
  app.disable('x-powered-by');

  app.use(helmet({ contentSecurityPolicy: { useDefaults: false, directives: cspDirectives } }));
  // Off when the web app is served from this same origin (production): see config.corsOrigin.
  if (config.corsOrigin) app.use(cors({ origin: config.corsOrigin, credentials: true }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.get(
    '/health',
    ah(async (_req, res) => {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ ok: true, time: new Date().toISOString() });
    }),
  );

  // Dispenser firmware talks to this (device key auth)
  app.use('/device/v1', deviceApiRouter);

  // Response time of every web API request (admin KPIs). The device API is not measured.
  app.use('/api', recordResponseTime());

  // Public: timing rules the web app needs to show the right buttons.
  app.get('/api/config', (_req, res) => {
    res.json({
      confirmEarlyMin: config.confirmEarlyMin,
      onTimeWindowMin: config.onTimeWindowMin,
      missedGraceMin: config.missedGraceMin,
    });
  });

  // Public: the browser needs the VAPID public key to subscribe. null = Web Push is off on this server.
  app.get('/api/push/public-key', (_req, res) => {
    res.json({ publicKey: config.push?.publicKey ?? null });
  });

  // Web app: /api/auth/* is public (login), everything else needs a signed-in user
  app.use('/api/auth', authRouter);
  app.use(
    '/api',
    requireAuth,
    requirePasswordUpToDate,
    patientsRouter,
    medicationsRouter,
    dosesRouter,
    devicesRouter,
    notificationsRouter,
    adminRouter,
    pushRouter,
  );

  // Production: the built web app on the same origin (no CORS, and the SameSite login cookie works).
  if (config.staticDir) serveWebApp(app, config.staticDir);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
