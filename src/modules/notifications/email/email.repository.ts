import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../core/prisma/prisma.service.js';
import type {
  EmailCategory,
  NotificationKind,
} from '../../../generated/prisma/client.js';

const MAIL_STATE = {
  id: true,
  email: true,
  emailVerifiedAt: true,
  mutedEmail: true,
  firstName: true,
  role: true,
  deletedAt: true,
} as const;

@Injectable()
export class EmailRepository {
  constructor(private readonly prisma: PrismaService) {}

  user(id: string) {
    return this.prisma.user.findUniqueOrThrow({
      where: { id },
      select: MAIL_STATE,
    });
  }

  users(ids: string[]) {
    return this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: MAIL_STATE,
    });
  }

  async takenByOther(email: string, userId: string): Promise<boolean> {
    const other = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });
    return other !== null && other.id !== userId;
  }

  /** New address, unverified; links sent for an older one stop working. */
  setEmail(
    userId: string,
    email: string,
    link: { tokenHash: string; expiresAt: Date },
  ) {
    return this.prisma.$transaction([
      this.prisma.emailVerification.deleteMany({
        where: { userId, usedAt: null },
      }),
      this.prisma.user.update({
        where: { id: userId },
        data: { email, emailVerifiedAt: null },
      }),
      this.prisma.emailVerification.create({
        data: { userId, email, ...link },
      }),
    ]);
  }

  newLink(
    userId: string,
    email: string,
    link: { tokenHash: string; expiresAt: Date },
  ) {
    return this.prisma.$transaction([
      this.prisma.emailVerification.deleteMany({
        where: { userId, usedAt: null },
      }),
      this.prisma.emailVerification.create({
        data: { userId, email, ...link },
      }),
    ]);
  }

  /** True when the link was valid and the address it names is still the user's. */
  useLink(tokenHash: string, now: Date): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const link = await tx.emailVerification.findUnique({
        where: { tokenHash },
        include: { user: { select: { email: true } } },
      });
      if (!link || link.usedAt || link.expiresAt <= now) return false;
      if (link.user.email !== link.email) return false;
      const { count } = await tx.emailVerification.updateMany({
        where: { id: link.id, usedAt: null },
        data: { usedAt: now },
      });
      if (count === 0) return false;
      await tx.user.update({
        where: { id: link.userId },
        data: { emailVerifiedAt: now },
      });
      return true;
    });
  }

  async setMuted(userId: string, muted: EmailCategory[]): Promise<void> {
    await this.prisma.user.update({
      where: { id: userId },
      data: { mutedEmail: muted },
    });
  }

  // ---------- outbox ----------

  sentSince(since: Date): Promise<number> {
    return this.prisma.notification.count({
      where: { emailSentAt: { gte: since } },
    });
  }

  due(
    now: Date,
    kinds: { in?: NotificationKind[]; notIn?: NotificationKind[] },
    take: number,
  ) {
    if (take <= 0) return Promise.resolve([]);
    return this.prisma.notification.findMany({
      where: { emailStatus: 'PENDING', emailDueAt: { lte: now }, kind: kinds },
      orderBy: [{ emailDueAt: 'asc' }, { id: 'asc' }],
      take,
    });
  }

  async messageMailedSince(
    userId: string,
    seniorId: string | null,
    since: Date,
  ): Promise<boolean> {
    const row = await this.prisma.notification.findFirst({
      where: {
        userId,
        seniorId,
        kind: 'MESSAGE',
        emailStatus: 'SENT',
        emailSentAt: { gte: since },
      },
      select: { id: true },
    });
    return row !== null;
  }

  async settle(
    id: string,
    data: {
      emailStatus: 'PENDING' | 'SENT' | 'FAILED' | 'SKIPPED';
      emailSentAt?: Date;
      emailAttempts?: number;
      emailDueAt?: Date;
    },
  ): Promise<void> {
    await this.prisma.notification.update({ where: { id }, data });
  }
}
