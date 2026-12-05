/**
 * Prints a new VAPID key pair for Web Push. Paste the lines into backend/.env (development) or the
 * host's environment variables (production). Keep the private key secret and never commit it.
 * Changing the keys later invalidates every existing push subscription (users must turn
 * notifications on again).
 *   npm run vapid
 */
import webpush from 'web-push';

const { publicKey, privateKey } = webpush.generateVAPIDKeys();
console.log(`VAPID_PUBLIC_KEY=${publicKey}
VAPID_PRIVATE_KEY=${privateKey}
VAPID_SUBJECT=mailto:change-me@example.org`);
