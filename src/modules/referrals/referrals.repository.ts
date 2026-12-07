import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import type {
  Prisma,
  ReferralCode,
  ReferralProgram,
} from '../../generated/prisma/client.js';

@Injectable()
export class ReferralsRepository {
  constructor(private readonly prisma: PrismaService) {}

  codeOf(ownerId: string): Promise<ReferralCode | null> {
    return this.prisma.referralCode.findUnique({ where: { ownerId } });
  }

  createCode(
    data: Prisma.ReferralCodeUncheckedCreateInput,
  ): Promise<ReferralCode> {
    return this.prisma.referralCode.create({ data });
  }

  activeCode(code: string): Promise<ReferralCode | null> {
    return this.prisma.referralCode.findFirst({
      where: { code, active: true },
    });
  }

  /**
   * The first sponsor wins: a second attach for the same person is ignored.
   * The program active for the pair right now is kept on the referral, so
   * its terms apply even if marketing switches programs later. A campaign
   * code has no owner: it counts as an affiliate's.
   */
  async attach(data: Prisma.ReferralCreateManyInput): Promise<void> {
    const [referrer, referred] = await Promise.all([
      data.referrerId
        ? this.prisma.user.findUnique({
            where: { id: data.referrerId },
            select: { role: true },
          })
        : null,
      this.prisma.user.findUnique({
        where: { id: data.referredId },
        select: { role: true },
      }),
    ]);
    const program = referred
      ? await this.prisma.referralProgram.findFirst({
          where: {
            active: true,
            referrerRole: referrer?.role ?? 'AFFILIATE',
            referredRole: referred.role,
          },
          select: { id: true },
        })
      : null;
    await this.prisma.referral.createMany({
      data: [{ ...data, programId: program?.id ?? null }],
      skipDuplicates: true,
    });
  }

  referralsOf(referrerId: string) {
    return this.prisma.referral.findMany({
      where: { referrerId },
      include: {
        referred: { select: { firstName: true, lastName: true, role: true } },
        rewards: {
          where: { type: 'REFERRER' },
          select: { status: true, amountXof: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  /** Commission amounts of a beneficiary, by reward status. */
  async commissionTotals(beneficiaryId: string) {
    const rows = await this.prisma.referralReward.groupBy({
      by: ['status'],
      where: { beneficiaryId, type: 'COMMISSION' },
      _sum: { amountXof: true },
    });
    return new Map(rows.map((r) => [r.status, r._sum.amountXof ?? 0]));
  }

  campaignCodes() {
    return this.prisma.referralCode.findMany({
      where: { kind: 'CAMPAIGN' },
      include: { _count: { select: { referrals: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async setCodeActive(
    id: string,
    active: boolean,
  ): Promise<ReferralCode | null> {
    const { count } = await this.prisma.referralCode.updateMany({
      where: { id, kind: 'CAMPAIGN' },
      data: { active },
    });
    return count
      ? this.prisma.referralCode.findUnique({ where: { id } })
      : null;
  }

  /** A new program starts active and replaces the active one for its pair. */
  createProgram(
    data: Prisma.ReferralProgramCreateInput,
  ): Promise<ReferralProgram> {
    return this.prisma.$transaction(async (tx) => {
      await tx.referralProgram.updateMany({
        where: {
          referrerRole: data.referrerRole,
          referredRole: data.referredRole,
          active: true,
        },
        data: { active: false },
      });
      return tx.referralProgram.create({ data });
    });
  }

  programs(): Promise<ReferralProgram[]> {
    return this.prisma.referralProgram.findMany({
      orderBy: { createdAt: 'desc' },
    });
  }

  /** Turning a program on turns off the other active one for the same pair. */
  setProgramActive(
    id: string,
    active: boolean,
  ): Promise<ReferralProgram | null> {
    return this.prisma.$transaction(async (tx) => {
      const program = await tx.referralProgram.findUnique({ where: { id } });
      if (!program) return null;
      if (active)
        await tx.referralProgram.updateMany({
          where: {
            referrerRole: program.referrerRole,
            referredRole: program.referredRole,
            active: true,
            id: { not: id },
          },
          data: { active: false },
        });
      return tx.referralProgram.update({ where: { id }, data: { active } });
    });
  }
}
