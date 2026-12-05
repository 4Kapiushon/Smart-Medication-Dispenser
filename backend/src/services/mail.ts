import nodemailer, { type Transporter } from 'nodemailer';
import { config } from '../config';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

export type MailSender = (msg: MailMessage) => Promise<unknown>;

let transport: Transporter | null = null;

const smtpSender: MailSender = (msg) => {
  const mail = config.mail;
  if (!mail) return Promise.resolve();
  transport ??= nodemailer.createTransport({
    host: mail.host,
    port: mail.port,
    secure: mail.port === 465,
    auth: mail.user ? { user: mail.user, pass: mail.pass } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
  return transport.sendMail({ from: mail.from, ...msg });
};

let sender: MailSender = smtpSender;

/** Tests replace the real sender with a mock. Pass nothing to restore the real one. */
export function setMailSender(s?: MailSender): void {
  sender = s ?? smtpSender;
}

/** Email is sent only when SMTP is configured, or when a test installed a mock sender. */
export function isMailConfigured(): boolean {
  return config.mail !== null || sender !== smtpSender;
}

/** Never throws: a broken mail server must not break the scheduler. Returns true when sent. */
export async function sendMail(msg: MailMessage): Promise<boolean> {
  if (!isMailConfigured()) return false;
  try {
    await sender(msg);
    return true;
  } catch (err) {
    console.error(`[mail] sending failed: ${String((err as Error)?.message ?? err)}`);
    return false;
  }
}
