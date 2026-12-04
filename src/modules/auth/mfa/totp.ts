import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

// RFC 6238 with the authenticator-app defaults: SHA-1, 6 digits, 30 s.
const PERIOD = 30;
const DIGITS = 6;
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Encode(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(text: string): Buffer {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of text.replace(/=+$/, '').toUpperCase()) {
    const index = BASE32.indexOf(char);
    if (index < 0) throw new Error('Invalid base32 secret');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function codeForStep(key: Buffer, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', key).update(counter).digest();
  const offset = mac[mac.length - 1] & 0x0f;
  const binary = mac.readUInt32BE(offset) & 0x7fffffff;
  return (binary % 10 ** DIGITS).toString().padStart(DIGITS, '0');
}

const stepOf = (time: Date) => Math.floor(time.getTime() / 1000 / PERIOD);

export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

export function totpUri(secret: string, account: string): string {
  const label = encodeURIComponent(`Mon Compagnon:${account}`).replace(
    '%3A',
    ':',
  );
  return `otpauth://totp/${label}?secret=${secret}&issuer=Mon%20Compagnon&algorithm=SHA1&digits=${DIGITS}&period=${PERIOD}`;
}

export function totpCode(secret: string, time: Date): string {
  return codeForStep(base32Decode(secret), stepOf(time));
}

/**
 * Accepts the previous, current and next 30-second step (clock drift on
 * phones) and refuses any step already used, so a code cannot be replayed.
 * Returns the matched step, to be stored as the new `lastStep`.
 */
export function verifyTotp(
  secret: string,
  code: string,
  now: Date,
  lastStep: number | null,
): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const key = base32Decode(secret);
  const current = stepOf(now);
  for (const step of [current - 1, current, current + 1]) {
    if (lastStep !== null && step <= lastStep) continue;
    if (timingSafeEqual(Buffer.from(codeForStep(key, step)), Buffer.from(code)))
      return step;
  }
  return null;
}
