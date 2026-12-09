import type { OtpChallenge } from '../../../generated/prisma/client.js';
import type { OtpRepository } from './otp.repository.js';
import { MemoryMailSender } from '../../notifications/email/mail.sender.js';
import { EmailOtpChannel, SmsOtpChannel } from './otp.channels.js';
import { OtpService } from './otp.service.js';
import { MemorySmsSender } from './sms.sender.js';
import { MemoryWhatsAppChannel } from './whatsapp.channel.js';

const PHONE = '+2290197000000';
const TEXT =
  /^Mon Compagnon : votre code est \d{6}\. Il expire dans 5 minutes\. Ne le communiquez à personne\.$/;

function fakeRepository() {
  const rows: OtpChallenge[] = [];
  /** phone -> verified e-mail of the account (null: account without one). */
  const accounts = new Map<string, string | null>();
  const repo: OtpRepository = {
    countSince: async (phone, since) =>
      rows.filter((r) => r.phone === phone && r.createdAt >= since).length,
    create: async (data) => {
      const row: OtpChallenge = {
        id: `otp-${rows.length}`,
        attempts: 0,
        consumedAt: null,
        sentTo: null,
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
    accountEmail: async (phone) => accounts.get(phone),
    byMessageId: async (id) =>
      rows.find((r) => r.providerMessageId === id) ?? null,
  } as OtpRepository;
  return { rows, repo, accounts };
}

function setup(order: ('whatsapp' | 'sms' | 'email')[] = ['sms']) {
  let now = new Date('2026-12-04T10:00:00Z').getTime();
  const { rows, repo, accounts } = fakeRepository();
  const sms = new MemorySmsSender();
  const whatsapp = new MemoryWhatsAppChannel();
  const mail = new MemoryMailSender();
  const channels = order.map((c) =>
    c === 'sms'
      ? new SmsOtpChannel(sms)
      : c === 'email'
        ? new EmailOtpChannel(mail)
        : whatsapp,
  );
  const otp = new OtpService(
    repo,
    channels,
    'p'.repeat(32),
    () => new Date(now),
  );
  return {
    rows,
    sms,
    whatsapp,
    mail,
    accounts,
    otp,
    advance: (ms: number) => (now += ms),
  };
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

  describe('channels', () => {
    it('sends by WhatsApp first and remembers the message', async () => {
      const { otp, whatsapp, sms, rows } = setup(['whatsapp', 'sms']);
      expect(await otp.request(PHONE)).toBe('WHATSAPP');
      expect(sms.sent).toHaveLength(0);
      expect(rows[0]).toMatchObject({
        channel: 'WHATSAPP',
        providerMessageId: whatsapp.sent[0].id,
      });
      expect(await otp.verify(PHONE, whatsapp.lastCodeFor(PHONE)!)).toBe(true);
    });

    it('falls back to SMS when WhatsApp refuses at once', async () => {
      const { otp, whatsapp, sms, rows } = setup(['whatsapp', 'sms']);
      whatsapp.failing = true;
      expect(await otp.request(PHONE)).toBe('SMS');
      expect(rows).toHaveLength(1);
      expect(rows[0].channel).toBe('SMS');
      expect(await otp.verify(PHONE, sms.lastCodeFor(PHONE)!)).toBe(true);
    });

    it('fails loudly when no channel could send, storing nothing', async () => {
      const { otp, whatsapp, rows } = setup(['whatsapp']);
      whatsapp.failing = true;
      await expect(otp.request(PHONE)).rejects.toThrow('Code not sent');
      expect(rows).toHaveLength(0);
    });

    it('sends by SMS when asked, and nothing when SMS is off', async () => {
      const both = setup(['whatsapp', 'sms']);
      expect(await both.otp.request(PHONE, 'SMS')).toBe('SMS');
      expect(both.whatsapp.sent).toHaveLength(0);
      const only = setup(['whatsapp']);
      expect(await only.otp.request(PHONE, 'SMS')).toBeNull();
      expect(only.whatsapp.sent).toHaveLength(0);
    });

    it('shares the hourly limit between channels', async () => {
      const { otp, whatsapp, sms } = setup(['whatsapp', 'sms']);
      await otp.request(PHONE);
      await otp.request(PHONE, 'SMS');
      await otp.request(PHONE);
      expect(await otp.request(PHONE, 'SMS')).toBeNull();
      expect(whatsapp.sent.length + sms.sent.length).toBe(3);
    });

    it('sends a new code by SMS when WhatsApp reports a failure later', async () => {
      const { otp, whatsapp, sms } = setup(['whatsapp', 'sms']);
      await otp.request(PHONE);
      const lost = whatsapp.lastCodeFor(PHONE)!;
      await otp.deliveryFailed(whatsapp.sent[0].id);
      const fresh = sms.lastCodeFor(PHONE)!;
      expect(fresh).toBeDefined();
      if (lost !== fresh) expect(await otp.verify(PHONE, lost)).toBe(false);
      expect(await otp.verify(PHONE, fresh)).toBe(true);
    });

    it('ignores a failure report for a used, expired or unknown code', async () => {
      const { otp, whatsapp, sms, advance } = setup(['whatsapp', 'sms']);
      await otp.request(PHONE);
      await otp.verify(PHONE, whatsapp.lastCodeFor(PHONE)!);
      await otp.deliveryFailed(whatsapp.sent[0].id);
      await otp.deliveryFailed('wamid.unknown');
      await otp.request(PHONE);
      advance(5 * 60_000 + 1);
      await otp.deliveryFailed(whatsapp.sent[1].id);
      expect(sms.sent).toHaveLength(0);
    });

    it('does nothing on a failure report when SMS is off', async () => {
      const { otp, whatsapp, rows } = setup(['whatsapp']);
      await otp.request(PHONE);
      await otp.deliveryFailed(whatsapp.sent[0].id);
      expect(whatsapp.sent).toHaveLength(1);
      expect(rows[0].consumedAt).toBeNull();
    });
  });

  describe('by e-mail', () => {
    const codeIn = (text: string) => text.match(/\b\d{6}\b/)?.[0];

    it('sends the code to the verified e-mail of the account', async () => {
      const { otp, mail, accounts, rows } = setup(['email']);
      accounts.set(PHONE, 'nadege@example.bj');
      expect(await otp.request(PHONE)).toBe('EMAIL');
      expect(mail.sent.map((m) => m.to)).toEqual(['nadege@example.bj']);
      expect(rows[0]).toMatchObject({
        channel: 'EMAIL',
        sentTo: 'nadege@example.bj',
      });
      const code = codeIn(mail.sent[0].text)!;
      expect(mail.sent[0].subject).toContain(code);
      expect(await otp.check(PHONE, code)).toEqual({
        channel: 'EMAIL',
        sentTo: 'nadege@example.bj',
      });
    });

    it('never sends an existing account’s code to a typed address', async () => {
      const { otp, mail, accounts } = setup(['email']);
      accounts.set(PHONE, 'nadege@example.bj');
      await otp.request(PHONE, undefined, 'intrus@example.com');
      expect(mail.sent.map((m) => m.to)).toEqual(['nadege@example.bj']);
    });

    it('sends to the typed address for a phone without account', async () => {
      const { otp, mail, rows } = setup(['email']);
      await otp.request(PHONE, undefined, ' Nouveau@Example.bj ');
      expect(mail.sent.map((m) => m.to)).toEqual(['nouveau@example.bj']);
      expect(rows[0].sentTo).toBe('nouveau@example.bj');
    });

    it('answers the same and sends nothing without an address', async () => {
      const { otp, mail, accounts, rows } = setup(['email']);
      accounts.set(PHONE, null);
      expect(await otp.request(PHONE, undefined, 'x@example.com')).toBe(
        'EMAIL',
      );
      expect(await otp.request('+2290197000009')).toBe('EMAIL');
      expect(mail.sent).toHaveLength(0);
      expect(rows).toHaveLength(0);
    });

    it('tries the next channel when there is no address', async () => {
      const { otp, mail, sms } = setup(['email', 'sms']);
      expect(await otp.request(PHONE)).toBe('SMS');
      expect(mail.sent).toHaveLength(0);
      expect(sms.sent).toHaveLength(1);
    });
  });
});
