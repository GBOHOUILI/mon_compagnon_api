import { Inject, Injectable } from '@nestjs/common';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { CLOCK, type Clock } from '../../../core/common/clock.js';
import { OtpRepository } from './otp.repository.js';
import { SMS_SENDER, type SmsSender } from './sms.sender.js';

export const OTP_PEPPER = Symbol('OTP_PEPPER');

const TTL_MS = 5 * 60_000;
const MAX_ATTEMPTS = 5;
const MAX_SENDS_PER_HOUR = 3;
const CODE = /^\d{6}$/;

@Injectable()
export class OtpService {
  constructor(
    private readonly challenges: OtpRepository,
    @Inject(SMS_SENDER) private readonly sms: SmsSender,
    @Inject(OTP_PEPPER) private readonly pepper: string,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Sends a code, or silently nothing past the hourly limit (callers answer the same either way). */
  async request(phone: string): Promise<void> {
    const now = this.clock();
    const hourAgo = new Date(now.getTime() - 60 * 60_000);
    if (
      (await this.challenges.countSince(phone, hourAgo)) >= MAX_SENDS_PER_HOUR
    )
      return;
    await this.challenges.invalidatePending(phone, now);
    const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
    await this.challenges.create({
      phone,
      codeHash: this.hash(phone, code),
      expiresAt: new Date(now.getTime() + TTL_MS),
      createdAt: now,
    });
    await this.sms.send(
      phone,
      `Mon Compagnon : votre code est ${code}. Il expire dans 5 minutes. Ne le communiquez à personne.`,
    );
  }

  /** Only the latest code counts: requesting a new one retires the older ones. */
  async verify(phone: string, code: string): Promise<boolean> {
    if (!CODE.test(code)) return false;
    const now = this.clock();
    const challenge = await this.challenges.latestUnconsumed(phone);
    if (!challenge || challenge.expiresAt <= now) return false;
    if (!(await this.challenges.tryAttempt(challenge.id, MAX_ATTEMPTS)))
      return false;
    const valid = timingSafeEqual(
      Buffer.from(challenge.codeHash, 'hex'),
      Buffer.from(this.hash(phone, code), 'hex'),
    );
    if (valid) await this.challenges.consume(challenge.id, now);
    return valid;
  }

  private hash(phone: string, code: string): string {
    return createHmac('sha256', this.pepper)
      .update(`${phone}:${code}`)
      .digest('hex');
  }
}
