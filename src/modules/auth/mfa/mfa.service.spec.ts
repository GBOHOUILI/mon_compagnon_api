import { HttpStatus, UnauthorizedException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { FieldCipher } from '../../../core/crypto/field-cipher.js';
import type { User } from '../../../generated/prisma/client.js';
import type { UsersService } from '../../users/users.service.js';
import { MfaService } from './mfa.service.js';
import { generateTotpSecret, totpCode } from './totp.js';

const MINUTE = 60_000;

function setup() {
  let now = new Date('2026-12-04T10:00:00Z').getTime();
  const cipher = new FieldCipher(randomBytes(32).toString('base64'));
  const secret = generateTotpSecret();
  const user = {
    id: 'a1',
    role: 'ADMIN',
    status: 'ACTIVE',
    totpSecretEnc: cipher.encrypt(secret),
    totpEnabledAt: new Date(0),
    totpLastStep: null,
    totpFailedCount: 0,
    totpLockedUntil: null,
  } as unknown as User;
  const users = {
    findById: async () => ({ ...user }),
    recordTotpStep: async (_: string, step: number) => {
      user.totpLastStep = step;
      user.totpFailedCount = 0;
      return true;
    },
    recordTotpFailure: async (_: string, at: Date) => {
      user.totpFailedCount += 1;
      if (user.totpFailedCount >= 5) {
        user.totpLockedUntil = new Date(at.getTime() + 15 * MINUTE);
        user.totpFailedCount = 0;
      }
    },
  };
  const mfa = new MfaService(
    users as unknown as UsersService,
    cipher,
    () => new Date(now),
  );
  return {
    mfa,
    user,
    good: () => totpCode(secret, new Date(now)),
    advance: (ms: number) => (now += ms),
  };
}

const status = (p: Promise<unknown>) =>
  p.then(
    () => 200,
    (e: { getStatus?: () => number }) => e.getStatus?.(),
  );

describe('MfaService lockout', () => {
  it('locks the account for 15 minutes after 5 wrong codes', async () => {
    const { mfa, good } = setup();
    for (let i = 0; i < 5; i++)
      await expect(mfa.verify('a1', '000000')).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    expect(await status(mfa.verify('a1', good()))).toBe(
      HttpStatus.TOO_MANY_REQUESTS,
    );
  });

  it('unlocks after 15 minutes', async () => {
    const { mfa, good, advance } = setup();
    for (let i = 0; i < 5; i++) await status(mfa.verify('a1', '000000'));
    advance(15 * MINUTE + 1);
    expect(await status(mfa.verify('a1', good()))).toBe(200);
  });

  it('a success resets the failure count', async () => {
    const { mfa, good, advance, user } = setup();
    for (let i = 0; i < 4; i++) await status(mfa.verify('a1', '000000'));
    expect(await status(mfa.verify('a1', good()))).toBe(200);
    expect(user.totpFailedCount).toBe(0);
    advance(30_000);
    for (let i = 0; i < 4; i++) await status(mfa.verify('a1', '000000'));
    advance(30_000);
    expect(await status(mfa.verify('a1', good()))).toBe(200);
  });

  it('a locked account does not spend attempts while locked', async () => {
    const { mfa, user } = setup();
    for (let i = 0; i < 5; i++) await status(mfa.verify('a1', '000000'));
    await status(mfa.verify('a1', '000000'));
    expect(user.totpFailedCount).toBe(0);
  });
});
