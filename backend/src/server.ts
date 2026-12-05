import { createApp } from './app';
import { config } from './config';
import { prisma } from './db';
import { startScheduler, stopScheduler } from './services/scheduler';

const app = createApp();
const server = app.listen(config.port, () => {
  console.log(`[api] listening on http://localhost:${config.port} (${config.nodeEnv})`);
  startScheduler();
});

async function shutdown(signal: string) {
  console.log(`[api] ${signal} received, shutting down`);
  stopScheduler();
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
