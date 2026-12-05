import webpush from 'web-push';
import { config } from '../config';

export interface PushTarget {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushPayload {
  title: string;
  body: string;
  url: string; // opened when the notification is tapped (same origin, e.g. /app)
  tag?: string; // a newer notification with the same tag replaces the older one
}

/** Sends one message to one subscription. Rejects with an error carrying `statusCode` on HTTP errors. */
export type PushSender = (target: PushTarget, payload: string) => Promise<unknown>;

const webPushSender: PushSender = (target, payload) =>
  webpush.sendNotification({ endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } }, payload, {
    TTL: 60 * 60, // a reminder older than an hour is no use
    timeout: 10_000,
    vapidDetails: config.push
      ? { subject: config.push.subject, publicKey: config.push.publicKey, privateKey: config.push.privateKey }
      : undefined,
  });

let sender: PushSender = webPushSender;

/** Tests replace the real sender with a mock. Pass nothing to restore the real one. */
export function setPushSender(s?: PushSender): void {
  sender = s ?? webPushSender;
}

/** Web Push is sent only when VAPID keys are configured, or when a test installed a mock sender. */
export function isPushConfigured(): boolean {
  return config.push !== null || sender !== webPushSender;
}

/**
 * Sends `payload` to every target. Never throws.
 * Returns the ids of subscriptions the push service reported as gone (404/410): delete those.
 */
export async function pushToTargets(
  targets: PushTarget[],
  payload: PushPayload,
): Promise<{ sent: number; failed: number; gone: string[] }> {
  const body = JSON.stringify(payload);
  const results = await Promise.allSettled(targets.map(async (t) => sender(t, body)));
  const gone: string[] = [];
  let sent = 0;
  let failed = 0;
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') {
      sent++;
      return;
    }
    const status = (r.reason as { statusCode?: number } | null)?.statusCode;
    if (status === 404 || status === 410) {
      gone.push(targets[i].id);
    } else {
      failed++;
      console.error(`[push] sending failed (${status ? `HTTP ${status}` : 'no HTTP response'}): ${String((r.reason as Error)?.message ?? r.reason)}`);
    }
  });
  return { sent, failed, gone };
}
