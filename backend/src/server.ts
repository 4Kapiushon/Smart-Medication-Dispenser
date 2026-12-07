import { createApp } from './app';
import { config } from './config';
import { prisma } from './db';
import { logEmailVerificationState } from './services/emailVerification';
import { flushDeliveries } from './services/notifier';
import { startScheduler, stopScheduler } from './services/scheduler';

const app = createApp();
const server = app.listen(config.port, () => {
  console.log(`[api] listening on http://localhost:${config.port} (${config.nodeEnv})`);
  if (config.staticDir) console.log(`[api] serving the web app from ${config.staticDir}`);
  if (config.mailOutboxDir) console.warn(`[mail] TEST MODE: emails are written to ${config.mailOutboxDir}, not sent`);
  logEmailVerificationState();
  startScheduler();
});

/**
 * Graceful shutdown (SIGTERM from Docker / Railway / Fly on a new deploy, Ctrl+C locally):
 * stop accepting requests and finish open ones, let a running scheduler tick and background
 * push/email deliveries finish, then close the database. Forced exit after SHUTDOWN_TIMEOUT_MS.
 */
let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[api] ${signal} received, shutting down`);
  setTimeout(() => {
    console.error('[api] shutdown took too long, exiting');
    process.exit(1);
  }, config.shutdownTimeoutMs).unref();

  const closed = new Promise<void>((resolve) => server.close(() => resolve()));
  server.closeIdleConnections();
  await Promise.all([closed, stopScheduler()]);
  await flushDeliveries();
  await prisma.$disconnect();
  console.log('[api] shutdown complete');
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
