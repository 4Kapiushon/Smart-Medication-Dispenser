import { Slot } from '@prisma/client';
import { z } from 'zod';

// Optional text: '' and null both mean "no value" (stored as null), so a field can be cleared.
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => (v === '' ? null : v));

/**
 * POST /patients/:id/medications uses it as is; PUT /medications/:id uses `.partial()`.
 * In a PUT, `null` clears strength, instructions or compartmentSlot; a missing key leaves it unchanged.
 */
export const medicationSchema = z.object({
  name: z.string().trim().min(1).max(100),
  strength: optionalText(50),
  instructions: optionalText(500),
  compartmentSlot: z.nativeEnum(Slot).nullable().optional(),
});
