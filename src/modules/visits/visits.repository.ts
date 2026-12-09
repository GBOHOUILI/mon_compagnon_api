import { ConflictException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import { Prisma, type Visit } from '../../generated/prisma/client.js';
import { LedgerService } from '../ledger/ledger.service.js';
import { consumedIncluded } from '../plans/subscriptions.repository.js';

export interface BookingInput {
  seniorId: string;
  circleId: string;
  companionId: string;
  subscriptionId: string;
  requestedBy: string;
  start: Date;
  end: Date;
  activity?: string;
  period: { start: Date; end: Date; included: number };
  /** Price of a visit beyond the plan, paid from the pot. */
  extraPriceXof: number;
  now: Date;
}

const companionPublic = {
  companion: {
    select: {
      id: true,
      user: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          phone: true,
          photoUpdatedAt: true,
        },
      },
    },
  },
} satisfies Prisma.VisitInclude;

export type VisitWithCompanion = Prisma.VisitGetPayload<{
  include: typeof companionPublic;
}>;

/** Postgres exclusion constraint (overlapping visit) → 409. */
export function isOverlap(e: unknown): boolean {
  return String((e as Error)?.message ?? '').includes('_no_overlap');
}

@Injectable()
export class VisitsRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
  ) {}

  /**
   * Picks the visit's kind and creates it under a per-senior lock, so two
   * requests cannot both take the last included visit or the same credit.
   * Beyond the plan and the credits, the pot pays an extra visit.
   */
  async book(input: BookingInput): Promise<Visit> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${input.seniorId}))`;
        const base = {
          seniorId: input.seniorId,
          companionId: input.companionId,
          subscriptionId: input.subscriptionId,
          requestedBy: input.requestedBy,
          scheduledStart: input.start,
          scheduledEnd: input.end,
          activity: input.activity,
          kind: 'INCLUDED' as const,
        };
        const { period } = input;
        const inPeriod =
          input.start >= period.start && input.start < period.end;
        const used = inPeriod
          ? await tx.visit.count({
              where: consumedIncluded(input.seniorId, period.start, period.end),
            })
          : period.included;
        if (used < period.included) return tx.visit.create({ data: base });
        const credit = await tx.visitCredit.findFirst({
          where: {
            circleId: input.circleId,
            usedByVisitId: null,
            expiresAt: { gt: input.now },
          },
          orderBy: { expiresAt: 'asc' },
        });
        if (!credit) {
          if (!inPeriod)
            throw new ConflictException('Visit after the paid period');
          return this.bookExtraIn(tx, input, base);
        }
        const visit = await tx.visit.create({ data: base });
        await tx.visitCredit.update({
          where: { id: credit.id },
          data: { usedByVisitId: visit.id },
        });
        return visit;
      });
    } catch (e) {
      if (isOverlap(e)) throw new ConflictException('Slot already taken');
      throw e;
    }
  }

  private async bookExtraIn(
    tx: Prisma.TransactionClient,
    input: BookingInput,
    base: Prisma.VisitUncheckedCreateInput,
  ): Promise<Visit> {
    await this.ledger.lockPotIn(tx, input.circleId);
    const balance = await this.ledger.potBalance(input.circleId, tx);
    if (balance < input.extraPriceXof)
      throw new ConflictException('Pot balance too low');
    const visit = await tx.visit.create({ data: { ...base, kind: 'EXTRA' } });
    await this.ledger.postIn(tx, {
      kind: 'EXTRA_VISIT',
      referenceId: visit.id,
      createdBy: input.requestedBy,
      entries: [
        {
          account: { type: 'CIRCLE_POT', ownerId: input.circleId },
          amountXof: -input.extraPriceXof,
        },
        {
          account: { type: 'PLATFORM_REVENUE' },
          amountXof: input.extraPriceXof,
        },
      ],
    });
    return visit;
  }

  listForSenior(
    seniorId: string,
    range: { from?: Date; to?: Date },
  ): Promise<VisitWithCompanion[]> {
    return this.prisma.visit.findMany({
      where: {
        seniorId,
        scheduledStart: { gte: range.from, lt: range.to },
      },
      include: companionPublic,
      orderBy: { scheduledStart: 'asc' },
    });
  }

  futureIds(seniorId: string, now: Date): Promise<{ id: string }[]> {
    return this.prisma.visit.findMany({
      where: {
        seniorId,
        status: { in: ['PLANNED', 'CONFIRMED'] },
        scheduledStart: { gt: now },
      },
      select: { id: true },
    });
  }

  findById(id: string): Promise<Visit | null> {
    return this.prisma.visit.findUnique({ where: { id } });
  }

  /**
   * Late cancellation of a confirmed visit: the pot pays the fee (it may go
   * below zero) and an included visit's value becomes a credit for the
   * circle. A credit the visit had used stays consumed: the new one replaces it.
   */
  async cancelLate(
    id: string,
    data: {
      cancelledBy: string;
      cancelReason: string;
      lateCancelFeeXof: number;
      lateCancelCompanionShareXof: number;
    },
    circleId: string,
    creditExpiresAt: Date | null,
  ): Promise<Visit | null> {
    return this.prisma.$transaction(async (tx) => {
      // The fee leaves the pot: same lock as every other pot movement.
      await this.ledger.lockPotIn(tx, circleId);
      const { count } = await tx.visit.updateMany({
        where: { id, status: 'CONFIRMED' },
        data: { ...data, status: 'CANCELLED' },
      });
      if (!count) return null;
      if (creditExpiresAt)
        await tx.visitCredit.create({
          data: { circleId, expiresAt: creditExpiresAt, sourceVisitId: id },
        });
      const visit = await tx.visit.findUniqueOrThrow({ where: { id } });
      if (visit.kind === 'EXTRA')
        await this.ledger.reverseIn(
          tx,
          'EXTRA_VISIT',
          id,
          'EXTRA_VISIT_REFUND',
        );
      const fee = data.lateCancelFeeXof;
      const share = Math.min(data.lateCancelCompanionShareXof, fee);
      if (fee > 0)
        await this.ledger.postIn(tx, {
          kind: 'LATE_CANCEL_FEE',
          referenceId: id,
          createdBy: data.cancelledBy,
          entries: [
            {
              account: { type: 'CIRCLE_POT' as const, ownerId: circleId },
              amountXof: -fee,
            },
            ...(share > 0
              ? [
                  {
                    account: {
                      type: 'COMPANION_PAYABLE' as const,
                      ownerId: visit.companionId,
                    },
                    amountXof: share,
                  },
                ]
              : []),
            ...(fee - share > 0
              ? [
                  {
                    account: { type: 'PLATFORM_REVENUE' as const },
                    amountXof: fee - share,
                  },
                ]
              : []),
          ],
        });
      return visit;
    });
  }
}
