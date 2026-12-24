import { createHmac, randomBytes, randomInt, scrypt, timingSafeEqual } from 'crypto';
import { promisify } from 'util';

const scryptAsync = promisify(scrypt) as (password: Buffer, salt: Buffer, keylen: number, options: { N: number; r: number; p: number }) => Promise<Buffer>;

export const PIN_LENGTH = 4;
export const PIN_MAX_ATTEMPTS = 5;
export const PIN_LOCK_MINUTES = 15;
const N = 16384;

/** Why a PIN is refused, or null if it is acceptable: 4 digits, not all the same, not a straight run. */
export function weakPinReason(pin: string): string | null {
  if (!new RegExp(`^\\d{${PIN_LENGTH}}$`).test(pin)) return `The PIN must be ${PIN_LENGTH} digits`;
  if (/^(\d)\1+$/.test(pin)) return 'Choose a PIN that is not one digit repeated';
  const digits = [...pin].map(Number);
  const steps = digits.slice(1).map((d, i) => d - digits[i]);
  if (steps.every((s) => s === 1) || steps.every((s) => s === -1)) return 'Choose a PIN that is not a sequence like 1234';
  return null;
}

/**
 * scrypt over an HMAC of the PIN with the server pepper: a stolen database alone is not enough to try the
 * 10,000 possible PINs offline. Stored as "scrypt$N$salt$hash".
 */
export async function hashPin(pin: string, pepper: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(createHmac('sha256', pepper).update(pin).digest(), salt, 32, { N, r: 8, p: 1 });
  return `scrypt$${N}$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

export async function verifyPin(pin: string, stored: string | null, pepper: string): Promise<boolean> {
  // Without a stored hash, still do the work so the response time does not reveal it.
  const [, n, saltText, hashText] = (stored ?? `scrypt$${N}$${'A'.repeat(22)}$${'A'.repeat(43)}`).split('$');
  const expected = Buffer.from(hashText ?? '', 'base64url');
  const actual = await scryptAsync(createHmac('sha256', pepper).update(pin).digest(), Buffer.from(saltText ?? '', 'base64url'), 32, { N: Number(n) || N, r: 8, p: 1 });
  return !!stored && expected.length === actual.length && timingSafeEqual(expected, actual);
}

export const RESET_CODE_TTL_HOURS = 24;
export const RESET_CODE_MAX_ATTEMPTS = 5;

/** A 6-digit one-time PIN reset code, and its stored form (HMAC bound to the user, so a code fits one account). */
export function newResetCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export function hashResetCode(userId: string, code: string, pepper: string): string {
  return createHmac('sha256', pepper).update(`pin-reset:${userId}:${code}`).digest('hex');
}
