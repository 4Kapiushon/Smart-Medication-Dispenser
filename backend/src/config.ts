import 'dotenv/config';

const nodeEnv = process.env.NODE_ENV ?? 'development';

function num(key: string, fallback: number): number {
  const raw = process.env[key];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new Error(`Environment variable ${key} must be a number`);
  return n;
}

const jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret) {
  throw new Error('JWT_SECRET is not set. Copy backend/.env.example to backend/.env first.');
}
if (nodeEnv === 'production' && jwtSecret.length < 32) {
  throw new Error('JWT_SECRET must be at least 32 characters in production.');
}

function str(key: string): string | undefined {
  const raw = process.env[key]?.trim();
  return raw ? raw : undefined;
}

// Web Push is on only when all three VAPID values are set (generate them with `npm run vapid`).
const vapidPublicKey = str('VAPID_PUBLIC_KEY');
const vapidPrivateKey = str('VAPID_PRIVATE_KEY');
const vapidSubject = str('VAPID_SUBJECT');
const vapidSet = [vapidPublicKey, vapidPrivateKey, vapidSubject].filter(Boolean).length;
if (vapidSet > 0 && vapidSet < 3) {
  throw new Error('Set all of VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT, or none of them.');
}

// Email is on only when SMTP_HOST and MAIL_FROM are set.
const smtpHost = str('SMTP_HOST');
const mailFrom = str('MAIL_FROM');

function bool(key: string, fallback: boolean): boolean {
  const raw = str(key);
  if (raw === undefined) return fallback;
  if (['1', 'true', 'yes'].includes(raw.toLowerCase())) return true;
  if (['0', 'false', 'no'].includes(raw.toLowerCase())) return false;
  throw new Error(`Environment variable ${key} must be 1/0 or true/false`);
}

// Tests only: write emails as JSON files to this folder instead of sending them (a mock mailer for the
// API e2e test). Never used in production, where a real SMTP server is needed.
const mailOutboxDir = str('MAIL_OUTBOX_DIR');
if (mailOutboxDir && nodeEnv === 'production') {
  throw new Error('MAIL_OUTBOX_DIR is for tests only and cannot be used with NODE_ENV=production.');
}

export const config = {
  nodeEnv,
  isProd: nodeEnv === 'production',
  port: num('PORT', 4000),
  jwtSecret,
  // CORS is only needed when the web app is served from ANOTHER origin. In production the API
  // serves the app itself (same origin), so CORS is off unless CORS_ORIGIN is set.
  corsOrigin: process.env.CORS_ORIGIN === undefined ? (nodeEnv === 'production' ? undefined : 'http://localhost:5173') : str('CORS_ORIGIN'),
  // Login cookie only over HTTPS. On by default in production (browsers also accept it on http://localhost).
  cookieSecure: bool('COOKIE_SECURE', nodeEnv === 'production'),
  // Built web app (frontend/dist) to serve, with SPA fallback. Unset = API only (development).
  staticDir: str('STATIC_DIR'),
  trustProxy: num('TRUST_PROXY', 0),
  doseHorizonDays: num('DOSE_HORIZON_DAYS', 3),
  missedGraceMin: num('MISSED_GRACE_MIN', 60),
  onTimeWindowMin: num('ON_TIME_WINDOW_MIN', 60),
  confirmEarlyMin: num('CONFIRM_EARLY_MIN', 15),
  shutdownTimeoutMs: num('SHUTDOWN_TIMEOUT_MS', 10_000),
  // Public address of the web app, used for links in emails (e.g. https://dispenser.example.org)
  appUrl: str('APP_URL')?.replace(/\/$/, ''),
  push:
    vapidSet === 3
      ? { publicKey: vapidPublicKey!, privateKey: vapidPrivateKey!, subject: vapidSubject! }
      : null,
  mail:
    smtpHost && mailFrom
      ? {
          host: smtpHost,
          port: num('SMTP_PORT', 587),
          user: str('SMTP_USER'),
          pass: str('SMTP_PASS'),
          from: mailFrom,
        }
      : null,
  mailOutboxDir,
  // Requested by the operator. It only takes effect when email can really be sent and APP_URL is set
  // (see services/emailVerification.ts); otherwise the server warns at startup and leaves it off.
  emailVerificationRequested: bool('EMAIL_VERIFICATION_REQUIRED', false),
};
