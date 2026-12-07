import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';

const withTerms = {
  program: true,
  referrer: { select: { role: true } },
} satisfies Prisma.ReferralInclude;

export type ReferralWithTerms = Prisma.ReferralGetPayload<{
  include: typeof withTerms;
}>;

@Injectable()
export class RewardsRepository {
  constructor(private readonly prisma: PrismaService) {}

  transaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(fn);
  }

  /** One qualification at a time per referral, whoever runs the tick. */
  async lockReferralIn(
    tx: Prisma.TransactionClient,
    id: string,
  ): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`referral:${id}`}))`;
  }

  pending(): Promise<ReferralWithTerms[]> {
    return this.prisma.referral.findMany({
      where: { status: 'PENDING', programId: { not: null } },
      include: withTerms,
    });
  }

  /** Qualified referrals whose program pays a share of each paid month. */
  earningCommission(): Promise<ReferralWithTerms[]> {
    return this.prisma.referral.findMany({
      where: {
        status: { in: ['QUALIFIED', 'REWARDED'] },
        referrerId: { not: null },
        program: { commissionPercent: { gt: 0 } },
      },
      include: withTerms,
    });
  }

  statusIn(tx: Prisma.TransactionClient, id: string) {
    return tx.referral.findUniqueOrThrow({
      where: { id },
      select: { status: true },
    });
  }

  /** The circle the person holds, or the one they are the senior of. */
  circleOf(userId: string) {
    return this.prisma.careCircle.findFirst({
      where: { OR: [{ holderId: userId }, { senior: { userId } }] },
      orderBy: { createdAt: 'asc' },
      select: { id: true, seniorId: true },
    });
  }

  async paidAndVisited(circle: { id: string; seniorId: string }) {
    const [paid, visited] = await Promise.all([
      this.prisma.billingCycle.count({
        where: { status: 'PAID', subscription: { circleId: circle.id } },
      }),
      this.prisma.visit.count({
        where: { status: 'DONE', seniorId: circle.seniorId },
      }),
    ]);
    return paid > 0 && visited > 0;
  }

  /** Finished visits of a verified companion; 0 for anyone else. */
  async companionVisits(userId: string): Promise<number> {
    const profile = await this.prisma.companionProfile.findUnique({
      where: { userId },
      select: { id: true, verificationStatus: true },
    });
    if (profile?.verificationStatus !== 'VERIFIED') return 0;
    return this.prisma.visit.count({
      where: { status: 'DONE', companionId: profile.id },
    });
  }

  async shareCircle(a: string, b: string): Promise<boolean> {
    const shared = await this.prisma.circleMember.count({
      where: {
        userId: a,
        status: 'ACTIVE',
        circle: { members: { some: { userId: b, status: 'ACTIVE' } } },
      },
    });
    return shared > 0;
  }

  qualifiedSince(referrerId: string, since: Date): Promise<number> {
    return this.prisma.referral.count({
      where: {
        referrerId,
        status: { in: ['QUALIFIED', 'REWARDED'] },
        qualifiedAt: { gte: since },
      },
    });
  }

  rejectIn(tx: Prisma.TransactionClient, id: string, rejectReason: string) {
    return tx.referral.update({
      where: { id },
      data: { status: 'REJECTED', rejectReason },
    });
  }

  qualifyIn(tx: Prisma.TransactionClient, id: string, qualifiedAt: Date) {
    return tx.referral.update({
      where: { id },
      data: { status: 'QUALIFIED', qualifiedAt },
    });
  }

  createIn(
    tx: Prisma.TransactionClient,
    data: Prisma.ReferralRewardUncheckedCreateInput,
  ) {
    return tx.referralReward.create({ data });
  }

  /** The first `count` cycles of a circle, in the order they were billed. */
  firstCycles(circleId: string, count: number) {
    return this.prisma.billingCycle.findMany({
      where: { subscription: { circleId } },
      orderBy: { createdAt: 'asc' },
      take: count,
    });
  }

  /** The unique key (referral, type, source) drops what already exists. */
  async createMissing(
    data: Prisma.ReferralRewardCreateManyInput[],
  ): Promise<void> {
    if (data.length)
      await this.prisma.referralReward.createMany({
        data,
        skipDuplicates: true,
      });
  }
}
