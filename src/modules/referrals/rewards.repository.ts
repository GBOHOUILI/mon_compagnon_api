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
  referred: { select: { phone: true } },
} satisfies Prisma.ReferralInclude;

export type ReferralWithTerms = Prisma.ReferralGetPayload<{
  include: typeof withTerms;
}>;

const forAdmin = {
  program: { select: { code: true } },
  referral: {
    select: {
      createdAt: true,
      referrerId: true,
      referrer: { select: { createdAt: true } },
      referred: {
        select: { id: true, firstName: true, lastName: true, phone: true },
      },
    },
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

  /**
   * A month paid after the referral, in a circle that had never paid before:
   * a family that was already a client was not brought by the sponsor.
   */
  async firstPaidSince(circleId: string, since: Date): Promise<boolean> {
    const paid = { status: 'PAID' as const, subscription: { circleId } };
    const [before, after] = await Promise.all([
      this.prisma.billingCycle.count({
        where: { ...paid, settledAt: { lt: since } },
      }),
      this.prisma.billingCycle.count({
        where: { ...paid, settledAt: { gte: since } },
      }),
    ]);
    return before === 0 && after > 0;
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

  /**
   * The referral whose welcome discount goes to this circle: the holder's,
   * else the senior's. Null when neither was brought with a discount.
   */
  async welcomeTerms(circleId: string) {
    const circle = await this.prisma.careCircle.findUnique({
      where: { id: circleId },
      select: { holderId: true, senior: { select: { userId: true } } },
    });
    const people = [circle?.holderId, circle?.senior.userId].filter(
      (id): id is string => !!id,
    );
    const referrals = await this.prisma.referral.findMany({
      where: {
        referredId: { in: people },
        status: { not: 'REJECTED' },
        program: {
          OR: [
            { referredDiscountXof: { gt: 0 } },
            { referredDiscountPercent: { gt: 0 } },
          ],
        },
      },
      include: { program: true },
    });
    return (
      people
        .map((id) => referrals.find((r) => r.referredId === id))
        .find((r) => r !== undefined) ?? null
    );
  }

  welcomeOf(referralId: string) {
    return this.prisma.referralReward.findFirst({
      where: { referralId, type: 'WELCOME' },
      select: { id: true },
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

  /** Every number a person can be paid on, still encrypted. */
  async payoutNumbers(userIds: string[]): Promise<Map<string, Uint8Array[]>> {
    const [accounts, profiles] = await Promise.all([
      this.prisma.payoutAccount.findMany({
        where: { userId: { in: userIds } },
        select: { userId: true, momoNumberEnc: true },
      }),
      this.prisma.companionProfile.findMany({
        where: { userId: { in: userIds }, momoNumberEnc: { not: null } },
        select: { userId: true, momoNumberEnc: true },
      }),
    ]);
    const numbers = new Map<string, Uint8Array[]>();
    for (const row of [...accounts, ...profiles])
      if (row.momoNumberEnc)
        numbers.set(row.userId, [
          ...(numbers.get(row.userId) ?? []),
          row.momoNumberEnc,
        ]);
    return numbers;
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
