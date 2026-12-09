import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import type {
  CircleInvitation,
  CircleRole,
  Prisma,
} from '../../generated/prisma/client.js';

export class InvitationClaimLost extends Error {}
export class SeniorAlreadyLinked extends Error {}

@Injectable()
export class InvitationsRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(
    data: Prisma.CircleInvitationUncheckedCreateInput,
  ): Promise<CircleInvitation> {
    return this.prisma.circleInvitation.create({ data });
  }

  findByHash(tokenHash: string) {
    return this.prisma.circleInvitation.findUnique({
      where: { tokenHash },
      include: { circle: { include: { senior: true } } },
    });
  }

  inviterFirstName(userId: string): Promise<string | null> {
    return this.prisma.user
      .findUnique({ where: { id: userId }, select: { firstName: true } })
      .then((u) => u?.firstName ?? null);
  }

  listPending(circleId: string, now: Date): Promise<CircleInvitation[]> {
    return this.prisma.circleInvitation.findMany({
      where: {
        circleId,
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  countPendingSenior(circleId: string, now: Date): Promise<number> {
    return this.prisma.circleInvitation.count({
      where: {
        circleId,
        role: 'SENIOR',
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: now },
      },
    });
  }

  async revoke(id: string, circleId: string, now: Date): Promise<boolean> {
    const { count } = await this.prisma.circleInvitation.updateMany({
      where: { id, circleId, acceptedAt: null, revokedAt: null },
      data: { revokedAt: now },
    });
    return count === 1;
  }

  /**
   * Claims the invitation and adds the member in one transaction. The
   * conditional update makes concurrent accepts race on the row lock: only
   * one sees the invitation still open.
   */
  accept(
    inv: { id: string; circleId: string; role: CircleRole; seniorId: string },
    userId: string,
    now: Date,
  ): Promise<void> {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.circleInvitation.updateMany({
        where: {
          id: inv.id,
          acceptedAt: null,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        data: { acceptedAt: now, acceptedBy: userId },
      });
      if (count !== 1) throw new InvitationClaimLost();
      await tx.circleMember.upsert({
        where: { circleId_userId: { circleId: inv.circleId, userId } },
        create: { circleId: inv.circleId, userId, role: inv.role },
        update: { role: inv.role, status: 'ACTIVE', joinedAt: now },
      });
      if (inv.role === 'SENIOR') {
        if (await tx.seniorProfile.count({ where: { userId } }))
          throw new SeniorAlreadyLinked();
        const linked = await tx.seniorProfile.updateMany({
          where: { id: inv.seniorId, userId: null },
          data: { userId },
        });
        if (linked.count !== 1) throw new SeniorAlreadyLinked();
      }
    });
  }
}
