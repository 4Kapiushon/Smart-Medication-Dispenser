import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** High-entropy random token (hex). Used for device API keys. */
export function randomToken(bytes = 24): string {
  return randomBytes(bytes).toString('hex');
}

// No 0/O/1/I to avoid typos when a human reads a code aloud.
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Short human-friendly code (invites, device pairing). */
export function randomCode(length = 8): string {
  let out = '';
  for (let i = 0; i < length; i++) out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return out;
}

export function safeEqual(a: string, b: string): boolean {
  return timingSafeEqual(
    Buffer.from(sha256Hex(a), 'hex'),
    Buffer.from(sha256Hex(b), 'hex'),
  );
}
