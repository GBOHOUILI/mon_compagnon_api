import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../core/prisma/prisma.service.js';
import type {
  OtpChallenge,
  OtpChannel,
} from '../../../generated/prisma/client.js';

@Injectable()
export class OtpRepository {
  constructor(private readonly prisma: PrismaService) {}

  countSince(phone: string, since: Date): Promise<number> {
    return this.prisma.otpChallenge.count({
      where: { phone, createdAt: { gte: since } },
    });
  }

  create(data: {
    phone: string;
    codeHash: string;
    expiresAt: Date;
    createdAt: Date;
    channel: OtpChannel;
    providerMessageId: string | null;
    sentTo?: string | null;
  }): Promise<OtpChallenge> {
    return this.prisma.otpChallenge.create({ data });
  }

  /** Retires every pending code of the phone (a newer one replaces them). */
  async invalidatePending(phone: string, at: Date): Promise<void> {
    await this.prisma.otpChallenge.updateMany({
      where: { phone, consumedAt: null },
      data: { consumedAt: at },
    });
  }

  latestUnconsumed(phone: string): Promise<OtpChallenge | null> {
    return this.prisma.otpChallenge.findFirst({
      where: { phone, consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });
  }

  /** Spends one attempt atomically; false once the budget is used up. */
  async tryAttempt(id: string, max: number): Promise<boolean> {
    const { count } = await this.prisma.otpChallenge.updateMany({
      where: { id, attempts: { lt: max } },
      data: { attempts: { increment: 1 } },
    });
    return count === 1;
  }

  /** undefined: no account; null: an account without verified e-mail. */
  async accountEmail(phone: string): Promise<string | null | undefined> {
    const user = await this.prisma.user.findUnique({
      where: { phone },
      select: { email: true, emailVerifiedAt: true },
    });
    if (!user) return undefined;
    return user.emailVerifiedAt ? user.email : null;
  }

  byMessageId(providerMessageId: string): Promise<OtpChallenge | null> {
    return this.prisma.otpChallenge.findUnique({
      where: { providerMessageId },
    });
  }

  async consume(id: string, at: Date): Promise<void> {
    await this.prisma.otpChallenge.update({
      where: { id },
      data: { consumedAt: at },
    });
  }
}
