import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import type { NotificationKind, Role } from '../../generated/prisma/client.js';

export type Recipient = { id: string; role: Role };
export type NewNotification = {
  userId: string;
  kind: NotificationKind;
  title: string;
  link: string;
  seniorId?: string;
  emailStatus?: 'PENDING';
  emailDueAt?: Date;
};

const PERSON = { select: { id: true, role: true, firstName: true } } as const;

@Injectable()
export class NotificationsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async insert(rows: NewNotification[]): Promise<void> {
    if (rows.length) await this.prisma.notification.createMany({ data: rows });
  }

  /** The senior's first name and the active members of their circle. */
  circle(seniorId: string) {
    return this.prisma.seniorProfile.findUniqueOrThrow({
      where: { id: seniorId },
      select: {
        firstName: true,
        circle: {
          select: {
            holderId: true,
            members: {
              where: { status: 'ACTIVE', user: { deletedAt: null } },
              select: { role: true, canSeeWellbeing: true, user: PERSON },
            },
          },
        },
      },
    });
  }

  /** Companions who may still open the thread (a visit in the window). */
  threadCompanions(seniorId: string, since: Date): Promise<Recipient[]> {
    return this.prisma.user.findMany({
      where: {
        deletedAt: null,
        companionProfile: {
          visits: {
            some: {
              seniorId,
              status: { in: ['CONFIRMED', 'IN_PROGRESS', 'DONE'] },
              scheduledEnd: { gte: since },
            },
          },
        },
      },
      select: { id: true, role: true },
    });
  }

  async withUnreadMessage(seniorId: string, userIds: string[]) {
    const rows = await this.prisma.notification.findMany({
      where: {
        kind: 'MESSAGE',
        seniorId,
        readAt: null,
        userId: { in: userIds },
      },
      select: { userId: true },
    });
    return new Set(rows.map((r) => r.userId));
  }

  user(id: string) {
    return this.prisma.user.findUniqueOrThrow({
      where: { id },
      select: { id: true, role: true, firstName: true, lastName: true },
    });
  }

  visit(id: string) {
    return this.prisma.visit.findUniqueOrThrow({
      where: { id },
      select: {
        seniorId: true,
        scheduledStart: true,
        requestedBy: true,
        senior: {
          select: { firstName: true, circle: { select: { holderId: true } } },
        },
        companion: { select: { user: PERSON } },
      },
    });
  }

  companionOwner(profileId: string) {
    return this.prisma.companionProfile.findUniqueOrThrow({
      where: { id: profileId },
      select: { user: { select: { firstName: true, lastName: true } } },
    });
  }

  /** Team members who review companion files: OPS, and super admins. */
  verifiers(): Promise<Recipient[]> {
    return this.prisma.user.findMany({
      where: {
        status: 'ACTIVE',
        deletedAt: null,
        OR: [
          { role: 'SUPER_ADMIN' },
          { role: 'ADMIN', adminGrants: { some: { permission: 'OPS' } } },
        ],
      },
      select: { id: true, role: true },
    });
  }

  feed(userId: string, take: number) {
    return this.prisma.notification.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
    });
  }

  unread(userId: string): Promise<number> {
    return this.prisma.notification.count({ where: { userId, readAt: null } });
  }

  async markRead(
    userId: string,
    filter: { id?: string; seniorId?: string; kind?: NotificationKind },
  ): Promise<number> {
    const { count } = await this.prisma.notification.updateMany({
      where: { userId, ...filter, ...(filter.id ? {} : { readAt: null }) },
      data: { readAt: new Date() },
    });
    return count;
  }

  async purge(before: Date): Promise<number> {
    const { count } = await this.prisma.notification.deleteMany({
      where: { createdAt: { lt: before } },
    });
    return count;
  }
}
