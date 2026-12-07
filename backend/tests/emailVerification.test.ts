import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { config } from '../src/config';
import {
  EMAIL_VERIFICATION_TTL_HOURS,
  RESEND_COOLDOWN_SEC,
  hashVerificationToken,
  isTokenUsable,
  newVerificationToken,
  resendAllowed,
  verificationEmail,
  verificationLink,
} from '../src/lib/emailVerification';
import { emailVerificationProblem, emailVerificationRequired } from '../src/services/emailVerification';
import { setMailSender } from '../src/services/mail';

const now = new Date('2026-12-07T12:00:00.000Z');

describe('email verification link', () => {
  it('stores only a hash, and the link expires after 24 hours', () => {
    const t = newVerificationToken(now);
    assert.equal(t.token.length, 64);
    assert.equal(t.tokenHash, hashVerificationToken(t.token));
    assert.notEqual(t.tokenHash, t.token);
    assert.equal(t.expiresAt.getTime() - now.getTime(), EMAIL_VERIFICATION_TTL_HOURS * 3_600_000);
    assert.notEqual(newVerificationToken(now).token, t.token);
  });

  it('works until its expiry moment, not after', () => {
    const { expiresAt } = newVerificationToken(now);
    assert.equal(isTokenUsable(expiresAt, new Date(expiresAt.getTime() - 1)), true);
    assert.equal(isTokenUsable(expiresAt, expiresAt), true);
    assert.equal(isTokenUsable(expiresAt, new Date(expiresAt.getTime() + 1)), false);
    assert.equal(isTokenUsable(null, now), false);
  });

  it('allows a new link only after the cooldown', () => {
    const { expiresAt } = newVerificationToken(now);
    assert.equal(resendAllowed(expiresAt, new Date(now.getTime() + (RESEND_COOLDOWN_SEC - 1) * 1000)), false);
    assert.equal(resendAllowed(expiresAt, new Date(now.getTime() + RESEND_COOLDOWN_SEC * 1000)), true);
    assert.equal(resendAllowed(null, now), true);
  });

  it('builds the link and an email that contains it', () => {
    const link = verificationLink('https://app.example', 'abc123');
    assert.equal(link, 'https://app.example/verify-email?token=abc123');
    const mail = verificationEmail('Ayse', link);
    assert.match(mail.text, /https:\/\/app\.example\/verify-email\?token=abc123/);
    assert.match(mail.text, /24 hours/);
  });
});

describe('EMAIL_VERIFICATION_REQUIRED', () => {
  const saved = { requested: config.emailVerificationRequested, appUrl: config.appUrl, mail: config.mail };
  afterEach(() => {
    config.emailVerificationRequested = saved.requested;
    config.appUrl = saved.appUrl;
    config.mail = saved.mail;
    setMailSender();
  });

  it('is off by default', () => {
    config.emailVerificationRequested = false;
    assert.equal(emailVerificationRequired(), false);
    assert.equal(emailVerificationProblem(), null);
  });

  it('stays off without a mail server, so nobody is locked out', () => {
    config.emailVerificationRequested = true;
    config.mail = null;
    config.appUrl = 'https://app.example';
    setMailSender();
    if (config.mailOutboxDir) return; // a test outbox counts as a mail server
    assert.equal(emailVerificationRequired(), false);
    assert.match(emailVerificationProblem() ?? '', /SMTP_HOST/);
  });

  it('stays off without APP_URL', () => {
    config.emailVerificationRequested = true;
    config.appUrl = undefined;
    setMailSender(async () => undefined);
    assert.equal(emailVerificationRequired(), false);
    assert.match(emailVerificationProblem() ?? '', /APP_URL/);
  });

  it('is on with a mail sender and APP_URL', () => {
    config.emailVerificationRequested = true;
    config.appUrl = 'https://app.example';
    setMailSender(async () => undefined);
    assert.equal(emailVerificationRequired(), true);
  });
});
