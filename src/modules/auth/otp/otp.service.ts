import {
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { CLOCK, type Clock } from '../../../core/common/clock.js';
import { OtpRepository } from './otp.repository.js';
import {
  OTP_CHANNELS,
  type OtpChannel,
  type OtpChannelKind,
} from './otp.channels.js';

export const OTP_PEPPER = Symbol('OTP_PEPPER');

const TTL_MS = 5 * 60_000;
const MAX_ATTEMPTS = 5;
const MAX_SENDS_PER_HOUR = 3;
const CODE = /^\d{6}$/;

@Injectable()
export class OtpService {
  private readonly logger = new Logger('Otp');

  constructor(
    private readonly challenges: OtpRepository,
    @Inject(OTP_CHANNELS) private readonly channels: OtpChannel[],
    @Inject(OTP_PEPPER) private readonly pepper: string,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** The channel tried first, what the person is told to watch. */
  get firstChannel(): OtpChannelKind {
    return this.channels[0].kind;
  }

  get smsAvailable(): boolean {
    return this.channels.some((c) => c.kind === 'SMS');
  }

  /**
   * Sends a code through the first channel that takes it, or only through
   * `only`. Null past the hourly limit (shared by all channels) or when
   * `only` is off: callers answer the same either way.
   */
  async request(
    phone: string,
    only?: OtpChannelKind,
  ): Promise<OtpChannelKind | null> {
    const route = only
      ? this.channels.filter((c) => c.kind === only)
      : this.channels;
    if (route.length === 0) return null;
    const now = this.clock();
    const hourAgo = new Date(now.getTime() - 60 * 60_000);
    if (
      (await this.challenges.countSince(phone, hourAgo)) >= MAX_SENDS_PER_HOUR
    )
      return null;
    await this.challenges.invalidatePending(phone, now);
    const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
    for (const channel of route) {
      let providerMessageId: string | null;
      try {
        providerMessageId = await channel.send(phone, code);
      } catch (e) {
        this.logger.warn(`${channel.kind} refused: ${(e as Error).message}`);
        continue;
      }
      await this.challenges.create({
        phone,
        codeHash: this.hash(phone, code),
        expiresAt: new Date(now.getTime() + TTL_MS),
        createdAt: now,
        channel: channel.kind,
        providerMessageId,
      });
      return channel.kind;
    }
    throw new ServiceUnavailableException('Code not sent');
  }

  /** WhatsApp could not deliver a code still waiting: a new one goes by SMS. */
  async deliveryFailed(providerMessageId: string): Promise<void> {
    const challenge = await this.challenges.byMessageId(providerMessageId);
    if (
      !challenge ||
      challenge.consumedAt ||
      challenge.expiresAt <= this.clock() ||
      !this.smsAvailable
    )
      return;
    await this.request(challenge.phone, 'SMS');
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
