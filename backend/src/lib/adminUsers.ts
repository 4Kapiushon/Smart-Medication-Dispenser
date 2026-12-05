import { randomCode } from './crypto';

/** Fields of a user that an admin may see. Never add passwordHash here. */
export const ADMIN_USER_SELECT = {
  id: true,
  name: true,
  email: true,
  role: true,
  createdAt: true,
  mustChangePassword: true,
} as const;

export const TEMP_PASSWORD_LENGTH = 20;

/**
 * Temporary password for an admin reset: 20 characters from a 32-letter alphabet without 0/O/1/I
 * (about 100 bits), easy to read aloud. It also meets the change-password rules (12-72 characters).
 */
export function temporaryPassword(): string {
  return randomCode(TEMP_PASSWORD_LENGTH);
}

/** One server-log line for an admin password reset. Takes no password, so it cannot log one. */
export function resetAuditLine(adminId: string, targetUserId: string, at: Date): string {
  return `[audit] ${JSON.stringify({ event: 'admin.reset-password', adminId, targetUserId, at: at.toISOString() })}`;
}
