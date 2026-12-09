import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import type {
  CircleMember,
  CircleRole,
  Prisma,
  SeniorProfile,
} from '../../generated/prisma/client.js';

export type Membership = Pick<
  CircleMember,
  'circleId' | 'role' | 'canSeeWellbeing'
>;

@Injectable()
export class SeniorsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Profile, circle and holder membership are created together or not at all. */
  createWithCircle(
    data: Prisma.SeniorProfileUncheckedCreateInput,
    holderId: string,
  ): Promise<SeniorProfile> {
    return this.prisma.seniorProfile.create({
      data: {
        ...data,
        circle: {
          create: {
            holderId,
            members: { create: { userId: holderId, role: 'HOLDER' } },
          },
        },
      },
    });
  }

  findById(id: string): Promise<SeniorProfile | null> {
    return this.prisma.seniorProfile.findFirst({
      where: { id, deletedAt: null },
    });
  }

  async listForUser(
    userId: string,
  ): Promise<{ senior: SeniorProfile; role: CircleRole }[]> {
    const members = await this.prisma.circleMember.findMany({
      where: {
        userId,
        status: 'ACTIVE',
        circle: { senior: { deletedAt: null } },
      },
      include: { circle: { include: { senior: true } } },
      orderBy: { joinedAt: 'asc' },
    });
    return members.map((m) => ({ senior: m.circle.senior, role: m.role }));
  }

  update(
    id: string,
    data: Prisma.SeniorProfileUncheckedUpdateInput,
  ): Promise<SeniorProfile> {
    return this.prisma.$transaction(async (tx) => {
      const senior = await tx.seniorProfile.update({ where: { id }, data });
      // The senior's account carries the same name as their record.
      if (senior.userId && (data.firstName || data.lastName))
        await tx.user.update({
          where: { id: senior.userId },
          data: { firstName: senior.firstName, lastName: senior.lastName },
        });
      return senior;
    });
  }

  membership(seniorId: string, userId: string): Promise<Membership | null> {
    return this.prisma.circleMember.findFirst({
      where: {
        userId,
        status: 'ACTIVE',
        circle: { seniorId, senior: { deletedAt: null } },
      },
      select: { circleId: true, role: true, canSeeWellbeing: true },
    });
  }
}
