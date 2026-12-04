import { ConflictException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import { Prisma, type Visit } from '../../generated/prisma/client.js';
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
  now: Date;
}

const companionPublic = {
  companion: {
    select: {
      id: true,
      user: { select: { firstName: true, lastName: true, phone: true } },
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
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Picks the visit's kind and creates it under a per-senior lock, so two
   * requests cannot both take the last included visit or the same credit.
   * Returns null when neither an included visit nor a credit is left.
   */
  async book(input: BookingInput): Promise<Visit | null> {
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
        if (!credit) return null;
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

  findById(id: string): Promise<Visit | null> {
    return this.prisma.visit.findUnique({ where: { id } });
  }

  /**
   * Late cancellation of a confirmed visit: the fee is recorded (charged by
   * billing) and the visit's value becomes a credit for the circle. A credit
   * the visit had used stays consumed: the new credit replaces it.
   */
  async cancelLate(
    id: string,
    data: {
      cancelledBy: string;
      cancelReason: string;
      lateCancelFeeXof: number;
      lateCancelCompanionShareXof: number;
    },
    credit: { circleId: string; expiresAt: Date } | null,
  ): Promise<Visit | null> {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.visit.updateMany({
        where: { id, status: 'CONFIRMED' },
        data: { ...data, status: 'CANCELLED' },
      });
      if (!count) return null;
      if (credit)
        await tx.visitCredit.create({ data: { ...credit, sourceVisitId: id } });
      return tx.visit.findUnique({ where: { id } });
    });
  }
}
