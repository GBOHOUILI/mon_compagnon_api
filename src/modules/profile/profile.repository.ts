import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';

const VISIT_OPENS_THREAD = ['CONFIRMED', 'IN_PROGRESS', 'DONE'] as const;

@Injectable()
export class ProfileRepository {
  constructor(private readonly prisma: PrismaService) {}

  user(id: string) {
    return this.prisma.user.findFirst({
      where: { id, deletedAt: null },
      select: {
        id: true,
        role: true,
        photoKey: true,
        companionProfile: { select: { verificationStatus: true } },
      },
    });
  }

  /** A senior's record carries the same name as their account. */
  rename(id: string, data: { firstName?: string; lastName?: string }) {
    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.update({ where: { id }, data });
      if (user.role === 'SENIOR')
        await tx.seniorProfile.updateMany({
          where: { userId: id },
          data: { firstName: user.firstName, lastName: user.lastName },
        });
      return user;
    });
  }

  senior(id: string) {
    return this.prisma.seniorProfile.findFirst({
      where: { id, deletedAt: null },
      select: { id: true, photoKey: true },
    });
  }

  /** Sets the photo and returns the key it replaces, to delete that file. */
  swapUserPhoto(id: string, photoKey: string | null, at: Date | null) {
    return this.prisma.$transaction(async (tx) => {
      const { photoKey: previous } = await tx.user.findUniqueOrThrow({
        where: { id },
        select: { photoKey: true },
      });
      await tx.user.update({
        where: { id },
        data: { photoKey, photoUpdatedAt: at },
      });
      return previous;
    });
  }

  swapSeniorPhoto(id: string, photoKey: string | null, at: Date | null) {
    return this.prisma.$transaction(async (tx) => {
      const { photoKey: previous } = await tx.seniorProfile.findUniqueOrThrow({
        where: { id },
        select: { photoKey: true },
      });
      await tx.seniorProfile.update({
        where: { id },
        data: { photoKey, photoUpdatedAt: at },
      });
      return previous;
    });
  }

  /** Both are active members of the circle of a senior still on file. */
  async sharesCircle(a: string, b: string): Promise<boolean> {
    const found = await this.prisma.circleMember.findFirst({
      where: {
        userId: a,
        status: 'ACTIVE',
        circle: {
          senior: { deletedAt: null },
          members: { some: { userId: b, status: 'ACTIVE' } },
        },
      },
      select: { userId: true },
    });
    return found !== null;
  }

  /** The companion has an accepted visit, since `since`, with a senior whose circle has the member. */
  async sharesThread(
    companionUserId: string,
    memberId: string,
    since: Date,
  ): Promise<boolean> {
    const where: Prisma.SeniorProfileWhereInput = {
      deletedAt: null,
      circle: { members: { some: { userId: memberId, status: 'ACTIVE' } } },
      visits: {
        some: {
          companion: { userId: companionUserId },
          status: { in: [...VISIT_OPENS_THREAD] },
          scheduledEnd: { gte: since },
        },
      },
    };
    return (
      (await this.prisma.seniorProfile.findFirst({
        where,
        select: { id: true },
      })) !== null
    );
  }
}
