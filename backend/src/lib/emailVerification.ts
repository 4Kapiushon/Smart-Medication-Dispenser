import { randomToken, sha256Hex } from './crypto';

/** A verification link works for this long, and only once. */
export const EMAIL_VERIFICATION_TTL_HOURS = 24;
/** A new link for the same account can be requested at most this often (on top of the per-IP limit). */
export const RESEND_COOLDOWN_SEC = 60;

const TTL_MS = EMAIL_VERIFICATION_TTL_HOURS * 3_600_000;

/** A new link token. Only `tokenHash` is stored; `token` goes into the email and nowhere else. */
export function newVerificationToken(now: Date = new Date()): { token: string; tokenHash: string; expiresAt: Date } {
  const token = randomToken(32);
  return { token, tokenHash: hashVerificationToken(token), expiresAt: new Date(now.getTime() + TTL_MS) };
}

export function hashVerificationToken(token: string): string {
  return sha256Hex(token);
}

/** The link still works until (and including) its expiry moment. */
export function isTokenUsable(expiresAt: Date | null, now: Date = new Date()): boolean {
  return !!expiresAt && now.getTime() <= expiresAt.getTime();
}

/** Last link sent less than RESEND_COOLDOWN_SEC ago? Its sending time is expiresAt minus the lifetime. */
export function resendAllowed(expiresAt: Date | null, now: Date = new Date()): boolean {
  if (!expiresAt) return true;
  const sentAt = expiresAt.getTime() - TTL_MS;
  return now.getTime() - sentAt >= RESEND_COOLDOWN_SEC * 1000;
}

export function verificationLink(appUrl: string, token: string): string {
  return `${appUrl}/verify-email?token=${encodeURIComponent(token)}`;
}

export function verificationEmail(name: string, link: string): { subject: string; text: string } {
  return {
    subject: 'Confirm your email address (Smart Medication Dispenser)',
    text:
      `Hello ${name},\n\n` +
      'Please confirm your email address to finish creating your account. Open this link and press ' +
      `"Confirm my email":\n\n${link}\n\n` +
      `The link works once and expires in ${EMAIL_VERIFICATION_TTL_HOURS} hours. If you did not create an account, ` +
      'you can ignore this email.',
  };
}
