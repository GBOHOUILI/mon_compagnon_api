import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import type {
  CircleMember,
  Prisma,
  ShareMode,
} from '../../generated/prisma/client.js';

const withUser = {
  user: { select: { firstName: true, lastName: true, phone: true } },
} as const;

export type MemberWithUser = Prisma.CircleMemberGetPayload<{
  include: typeof withUser;
}>;

@Injectable()
export class CircleRepository {
  constructor(private readonly prisma: PrismaService) {}

  findWithActiveMembers(circleId: string) {
    return this.prisma.careCircle.findUniqueOrThrow({
      where: { id: circleId },
      include: {
        members: {
          where: { status: 'ACTIVE' },
          include: withUser,
          orderBy: { joinedAt: 'asc' },
        },
      },
    });
  }

  setShareMode(circleId: string, shareMode: ShareMode) {
    return this.prisma.careCircle.update({
      where: { id: circleId },
      data: { shareMode },
    });
  }

  findActiveMember(
    circleId: string,
    userId: string,
  ): Promise<CircleMember | null> {
    return this.prisma.circleMember.findFirst({
      where: { circleId, userId, status: 'ACTIVE' },
    });
  }

  updateMember(
    id: string,
    data: Prisma.CircleMemberUpdateInput,
  ): Promise<MemberWithUser> {
    return this.prisma.circleMember.update({
      where: { id },
      data,
      include: withUser,
    });
  }

  /** The senior's own account leaving also unlinks it from the profile. */
  async markLeft(member: CircleMember, seniorId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.circleMember.update({
        where: { id: member.id },
        data: { status: 'LEFT' },
      });
      if (member.role === 'SENIOR')
        await tx.seniorProfile.updateMany({
          where: { id: seniorId, userId: member.userId },
          data: { userId: null },
        });
    });
  }
}
