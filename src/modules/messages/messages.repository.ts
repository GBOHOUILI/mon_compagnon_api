import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';

const AUTHOR = {
  select: { id: true, firstName: true, lastName: true, role: true },
} as const;

@Injectable()
export class MessagesRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** A visit accepted by this companion's user, still within the window. */
  async companionHasVisit(seniorId: string, userId: string, since: Date) {
    const visit = await this.prisma.visit.findFirst({
      where: {
        seniorId,
        companion: { userId },
        status: { in: ['CONFIRMED', 'IN_PROGRESS', 'DONE'] },
        scheduledEnd: { gte: since },
        senior: { deletedAt: null },
      },
      select: { id: true },
    });
    return visit !== null;
  }

  /** Seniors whose thread this user may open, as a circle member or a companion. */
  threadSeniors(userId: string, since: Date) {
    return this.prisma.seniorProfile.findMany({
      where: {
        deletedAt: null,
        OR: [
          { circle: { members: { some: { userId, status: 'ACTIVE' } } } },
          {
            visits: {
              some: {
                companion: { userId },
                status: { in: ['CONFIRMED', 'IN_PROGRESS', 'DONE'] },
                scheduledEnd: { gte: since },
              },
            },
          },
        ],
      },
      select: { id: true, firstName: true, lastName: true },
      orderBy: { createdAt: 'asc' },
    });
  }

  /** Newest first; the id breaks ties so paging skips nothing. */
  page(seniorId: string, take: number, before?: string) {
    return this.prisma.message.findMany({
      where: { seniorId },
      include: { author: AUTHOR },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
      ...(before && { cursor: { id: before }, skip: 1 }),
    });
  }

  create(seniorId: string, authorId: string, bodyEnc: Uint8Array<ArrayBuffer>) {
    return this.prisma.message.create({
      data: { seniorId, authorId, bodyEnc },
      include: { author: AUTHOR },
    });
  }

  last(seniorId: string) {
    return this.prisma.message.findFirst({
      where: { seniorId },
      include: { author: AUTHOR },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
  }

  async unread(seniorId: string, userId: string): Promise<number> {
    const read = await this.prisma.messageRead.findUnique({
      where: { seniorId_userId: { seniorId, userId } },
    });
    return this.prisma.message.count({
      where: {
        seniorId,
        authorId: { not: userId },
        ...(read && { createdAt: { gt: read.lastReadAt } }),
      },
    });
  }

  async markRead(seniorId: string, userId: string, at: Date): Promise<void> {
    await this.prisma.messageRead.upsert({
      where: { seniorId_userId: { seniorId, userId } },
      create: { seniorId, userId, lastReadAt: at },
      update: { lastReadAt: at },
    });
  }
}
