import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import type {
  Prisma,
  ReferralReward,
  RewardStatus,
} from '../../generated/prisma/client.js';

const withTerms = {
  program: true,
  referrer: { select: { role: true } },
} satisfies Prisma.ReferralInclude;

export type ReferralWithTerms = Prisma.ReferralGetPayload<{
  include: typeof withTerms;
}>;

const forAdmin = {
  program: { select: { code: true } },
  referral: {
    select: { referred: { select: { firstName: true, lastName: true } } },
  },
} satisfies Prisma.ReferralRewardInclude;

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

  /** Only what happened after the referral counts: the sponsor brought it. */
  async paidAndVisited(circle: { id: string; seniorId: string }, since: Date) {
    const [paid, visited] = await Promise.all([
      this.prisma.billingCycle.count({
        where: {
          status: 'PAID',
          settledAt: { gte: since },
          subscription: { circleId: circle.id },
        },
      }),
      this.prisma.visit.count({
        where: {
          status: 'DONE',
          checkOutAt: { gte: since },
          seniorId: circle.seniorId,
        },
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

  /** The first `count` cycles of a circle billed after `since`, in order. */
  firstCycles(circleId: string, count: number, since: Date) {
    return this.prisma.billingCycle.findMany({
      where: { subscription: { circleId }, createdAt: { gte: since } },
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

  /** Held rewards whose hold is over. */
  due(now: Date) {
    return this.prisma.referralReward.findMany({
      where: { status: 'HELD', availableAt: { lte: now } },
      orderBy: { createdAt: 'asc' },
    });
  }

  async lockRewardIn(
    tx: Prisma.TransactionClient,
    id: string,
  ): Promise<ReferralReward> {
    await tx.$queryRaw`SELECT id FROM "growth"."referral_rewards" WHERE id = ${id}::uuid FOR UPDATE`;
    return tx.referralReward.findUniqueOrThrow({ where: { id } });
  }

  beneficiary(userId: string) {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true, companionProfile: { select: { id: true } } },
    });
  }

  /** The circle the person holds, else the first one they joined. */
  async creditCircle(userId: string): Promise<string | null> {
    const held = await this.prisma.careCircle.findFirst({
      where: { holderId: userId },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    if (held) return held.id;
    const member = await this.prisma.circleMember.findFirst({
      where: { userId, status: 'ACTIVE' },
      orderBy: { joinedAt: 'asc' },
      select: { circleId: true },
    });
    return member?.circleId ?? null;
  }

  updateIn(
    tx: Prisma.TransactionClient,
    id: string,
    data: Prisma.ReferralRewardUncheckedUpdateInput,
  ) {
    return tx.referralReward.update({ where: { id }, data });
  }

  async rewardedIn(tx: Prisma.TransactionClient, referralId: string) {
    await tx.referral.updateMany({
      where: { id: referralId, status: 'QUALIFIED' },
      data: { status: 'REWARDED' },
    });
  }

  /** Cash already owed to the payee rides on the draft being written. */
  async attachToPayoutIn(
    tx: Prisma.TransactionClient,
    beneficiaryId: string,
    payoutId: string,
  ) {
    await tx.referralReward.updateMany({
      where: { beneficiaryId, kind: 'CASH', status: 'AVAILABLE' },
      data: { payoutId },
    });
  }

  async paidWithPayoutIn(tx: Prisma.TransactionClient, payoutId: string) {
    await tx.referralReward.updateMany({
      where: { payoutId, status: 'AVAILABLE' },
      data: { status: 'PAID' },
    });
  }

  /** The referral that brought this person, when its program has a welcome discount. */
  welcomeTerms(referredId: string) {
    return this.prisma.referral.findFirst({
      where: {
        referredId,
        status: { not: 'REJECTED' },
        program: { referredDiscountXof: { gt: 0 } },
      },
      include: { program: true },
    });
  }

  /** False when the welcome reward already existed. */
  async createWelcomeIn(
    tx: Prisma.TransactionClient,
    data: Prisma.ReferralRewardCreateManyInput,
  ): Promise<boolean> {
    const { count } = await tx.referralReward.createMany({
      data: [data],
      skipDuplicates: true,
    });
    return count === 1;
  }

  find(id: string) {
    return this.prisma.referralReward.findUnique({ where: { id } });
  }

  list(status?: RewardStatus) {
    return this.prisma.referralReward.findMany({
      where: { status },
      include: forAdmin,
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  people(ids: string[]) {
    return this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, firstName: true, lastName: true, role: true },
    });
  }

  async approveHeld(id: string, approvedBy: string): Promise<boolean> {
    const { count } = await this.prisma.referralReward.updateMany({
      where: { id, status: 'HELD' },
      data: { approvedBy },
    });
    return count === 1;
  }

  async cancelHeld(id: string, cancelReason: string): Promise<boolean> {
    const { count } = await this.prisma.referralReward.updateMany({
      where: { id, status: 'HELD' },
      data: { status: 'CANCELLED', cancelReason },
    });
    return count === 1;
  }
}
