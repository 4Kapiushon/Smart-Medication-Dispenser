import { z } from 'zod';

const schema = z.object({
  ADMIN_EMAIL: z
    .string({ required_error: 'ADMIN_EMAIL is not set' })
    .trim()
    .toLowerCase()
    .pipe(z.string().email('ADMIN_EMAIL is not a valid email address')),
  // bcrypt reads at most 72 bytes; a production admin password should be long
  ADMIN_PASSWORD: z
    .string({ required_error: 'ADMIN_PASSWORD is not set' })
    .min(12, 'ADMIN_PASSWORD must have at least 12 characters')
    .max(72, 'ADMIN_PASSWORD must have at most 72 characters'),
  ADMIN_NAME: z.string().trim().min(1).max(100).default('Administrator'),
});

export type AdminInput = { email: string; password: string; name: string };

/** Reads ADMIN_EMAIL, ADMIN_PASSWORD and (optional) ADMIN_NAME. Throws a readable message. */
export function adminInputFromEnv(env: Record<string, string | undefined>): AdminInput {
  const parsed = schema.safeParse({
    ADMIN_EMAIL: env.ADMIN_EMAIL || undefined,
    ADMIN_PASSWORD: env.ADMIN_PASSWORD || undefined,
    ADMIN_NAME: env.ADMIN_NAME || undefined,
  });
  if (!parsed.success) throw new Error(parsed.error.issues.map((i) => i.message).join('; '));
  return { email: parsed.data.ADMIN_EMAIL, password: parsed.data.ADMIN_PASSWORD, name: parsed.data.ADMIN_NAME };
}
