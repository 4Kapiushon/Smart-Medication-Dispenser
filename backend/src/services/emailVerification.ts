import { config } from '../config';
import { prisma } from '../db';
import { verificationEmail, verificationLink, newVerificationToken } from '../lib/emailVerification';
import { isMailConfigured, sendMail } from './mail';

/**
 * Why EMAIL_VERIFICATION_REQUIRED=true cannot take effect, or null when it can (or is not requested).
 * Without a working mail server or APP_URL nobody could receive a link, so new accounts would be locked
 * out: the requirement then stays off and the server logs this reason at startup.
 */
export function emailVerificationProblem(): string | null {
  if (!config.emailVerificationRequested) return null;
  if (!isMailConfigured()) return 'email is not configured (set SMTP_HOST and MAIL_FROM)';
  if (!config.appUrl) return 'APP_URL is not set (needed for the link in the email)';
  return null;
}

/** True only when the requirement is requested AND emails with a working link can be sent. */
export function emailVerificationRequired(): boolean {
  return config.emailVerificationRequested && emailVerificationProblem() === null;
}

/** Startup log line. */
export function logEmailVerificationState(): void {
  const problem = emailVerificationProblem();
  if (problem) {
    console.warn(
      `[auth] WARNING: EMAIL_VERIFICATION_REQUIRED is set, but ${problem}. ` +
        'Email verification stays OFF so nobody is locked out. Fix the setting and restart.',
    );
  } else if (emailVerificationRequired()) {
    console.log('[auth] email verification is required for new accounts');
  }
}

/**
 * Stores a new link token (hash only) for the user, replacing any earlier link, and emails the link.
 * The email is sent in the background: the caller's response time must not depend on the mail server
 * (that would also tell an attacker whether an address has an account).
 */
export async function sendVerificationLink(user: { id: string; email: string; name: string }): Promise<void> {
  const { token, tokenHash, expiresAt } = newVerificationToken();
  await prisma.user.update({
    where: { id: user.id },
    data: { emailVerifyTokenHash: tokenHash, emailVerifyExpiresAt: expiresAt },
  });
  const { subject, text } = verificationEmail(user.name, verificationLink(config.appUrl!, token));
  void sendMail({ to: user.email, subject, text });
}
