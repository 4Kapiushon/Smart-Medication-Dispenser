import { z } from 'zod';

// bcrypt only looks at the first 72 bytes of a password.
export const NEW_PASSWORD_MIN = 12;
export const NEW_PASSWORD_MAX = 72;

/** Body of POST /api/auth/change-password. Messages never contain the passwords themselves. */
export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password').max(72),
    newPassword: z
      .string()
      .min(NEW_PASSWORD_MIN, `New password must have at least ${NEW_PASSWORD_MIN} characters`)
      .max(NEW_PASSWORD_MAX, `New password must have at most ${NEW_PASSWORD_MAX} characters`),
  })
  .refine((b) => b.newPassword !== b.currentPassword, {
    message: 'New password must be different from the current one',
    path: ['newPassword'],
  });
