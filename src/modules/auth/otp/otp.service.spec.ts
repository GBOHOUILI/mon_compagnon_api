import type { OtpChallenge } from '../../../generated/prisma/client.js';
import type { OtpRepository } from './otp.repository.js';
import { OtpService } from './otp.service.js';
import { MemorySmsSender } from './sms.sender.js';

const PHONE = '+2290197000000';
const TEXT =
  /^Mon Compagnon : votre code est \d{6}\. Il expire dans 5 minutes\. Ne le communiquez à personne\.$/;

function fakeRepository() {
  const rows: OtpChallenge[] = [];
  const repo: OtpRepository = {
    countSince: async (phone, since) =>
      rows.filter((r) => r.phone === phone && r.createdAt >= since).length,
    create: async (data) => {
      const row: OtpChallenge = {
        id: `otp-${rows.length}`,
        attempts: 0,
        consumedAt: null,
        ...data,
      };
      rows.push(row);
      return row;
    },
    invalidatePending: async (phone, at) => {
      for (const r of rows)
        if (r.phone === phone && !r.consumedAt) r.consumedAt = at;
    },
    latestUnconsumed: async (phone) =>
      rows
        .filter((r) => r.phone === phone && !r.consumedAt)
        .sort((a, b) => +b.createdAt - +a.createdAt)[0] ?? null,
    tryAttempt: async (id, max) => {
      const row = rows.find((r) => r.id === id)!;
      if (row.attempts >= max) return false;
      row.attempts += 1;
      return true;
    },
    consume: async (id, at) => {
      rows.find((r) => r.id === id)!.consumedAt = at;
    },
  } as OtpRepository;
  return { rows, repo };
}

function setup() {
  let now = new Date('2026-12-04T10:00:00Z').getTime();
  const { rows, repo } = fakeRepository();
  const sms = new MemorySmsSender();
  const otp = new OtpService(repo, sms, 'p'.repeat(32), () => new Date(now));
  return { rows, sms, otp, advance: (ms: number) => (now += ms) };
}

describe('OtpService', () => {
  it('sends a 6-digit code with the exact text', async () => {
    const { otp, sms } = setup();
    await otp.request(PHONE);
    expect(sms.sent).toEqual([
      { to: PHONE, text: expect.stringMatching(TEXT) },
    ]);
  });

  it('stores only a hash of the code', async () => {
    const { otp, sms, rows } = setup();
    await otp.request(PHONE);
    expect(rows[0].codeHash).not.toContain(sms.lastCodeFor(PHONE));
    expect(rows[0].codeHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('accepts the right code once', async () => {
    const { otp, sms } = setup();
    await otp.request(PHONE);
    const code = sms.lastCodeFor(PHONE)!;
    expect(await otp.verify(PHONE, code)).toBe(true);
    expect(await otp.verify(PHONE, code)).toBe(false);
  });

  it('refuses a code sent to another phone', async () => {
    const { otp, sms } = setup();
    await otp.request(PHONE);
    expect(await otp.verify('+2290197000001', sms.lastCodeFor(PHONE)!)).toBe(
      false,
    );
  });

  it('expires after 5 minutes', async () => {
    const { otp, sms, advance } = setup();
    await otp.request(PHONE);
    advance(5 * 60_000 + 1);
    expect(await otp.verify(PHONE, sms.lastCodeFor(PHONE)!)).toBe(false);
  });

  it('refuses the right code after 5 wrong attempts', async () => {
    const { otp, sms } = setup();
    await otp.request(PHONE);
    const code = sms.lastCodeFor(PHONE)!;
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++)
      expect(await otp.verify(PHONE, wrong)).toBe(false);
    expect(await otp.verify(PHONE, code)).toBe(false);
  });

  it('sends at most 3 codes per hour', async () => {
    const { otp, sms, advance } = setup();
    for (let i = 0; i < 4; i++) await otp.request(PHONE);
    expect(sms.sent).toHaveLength(3);
    advance(60 * 60_000 + 1);
    await otp.request(PHONE);
    expect(sms.sent).toHaveLength(4);
  });

  it('ignores an older code once a new one is sent', async () => {
    const { otp, sms } = setup();
    await otp.request(PHONE);
    const old = sms.lastCodeFor(PHONE)!;
    await otp.request(PHONE);
    const fresh = sms.lastCodeFor(PHONE)!;
    if (old !== fresh) expect(await otp.verify(PHONE, old)).toBe(false);
    expect(await otp.verify(PHONE, fresh)).toBe(true);
  });

  it('rejects input that is not 6 digits without spending an attempt', async () => {
    const { otp, rows } = setup();
    await otp.request(PHONE);
    expect(await otp.verify(PHONE, '12 34')).toBe(false);
    expect(rows[0].attempts).toBe(0);
  });
});
