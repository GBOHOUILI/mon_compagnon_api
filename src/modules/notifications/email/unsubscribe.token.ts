import { createHmac, timingSafeEqual } from 'node:crypto';
import type { EmailCategory } from '../../../generated/prisma/client.js';

const CATEGORIES = new Set<string>(['MESSAGES', 'REPORTS', 'VISITS']);

/** Signed `userId.category`: works without signing in, cannot be forged. */
export class UnsubscribeToken {
  private readonly key: Buffer;

  constructor(secret: string) {
    // A key of its own, derived so no new secret has to be configured.
    this.key = createHmac('sha256', secret).update('unsubscribe').digest();
  }

  sign(userId: string, category: EmailCategory): string {
    const payload = `${userId}.${category}`;
    return `${Buffer.from(payload).toString('base64url')}.${this.mac(payload)}`;
  }

  read(token: string): { userId: string; category: EmailCategory } | null {
    const [data, mac] = token.split('.');
    if (!data || !mac) return null;
    const payload = Buffer.from(data, 'base64url').toString();
    const expected = Buffer.from(this.mac(payload));
    const given = Buffer.from(mac);
    if (given.length !== expected.length || !timingSafeEqual(given, expected))
      return null;
    const [userId, category] = payload.split('.');
    if (!userId || !CATEGORIES.has(category)) return null;
    return { userId, category: category as EmailCategory };
  }

  private mac(payload: string) {
    return createHmac('sha256', this.key).update(payload).digest('base64url');
  }
}
