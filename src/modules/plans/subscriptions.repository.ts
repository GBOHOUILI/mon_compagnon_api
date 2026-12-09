import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import type {
  Plan,
  Prisma,
  Subscription,
  SubscriptionStatus,
  VisitCredit,
} from '../../generated/prisma/client.js';

/**
 * Visits that consume the plan in a period: included, not paid by a credit,
 * and not cancelled — except late cancellations, which stay consumed.
 */
export function consumedIncluded(
  seniorId: string,
  start: Date,
  end: Date,
): Prisma.VisitWhereInput {
  return {
    seniorId,
    kind: 'INCLUDED',
    scheduledStart: { gte: start, lt: end },
    creditUsed: null,
    OR: [{ status: { not: 'CANCELLED' } }, { lateCancelFeeXof: { not: null } }],
  };
}

export type SubscriptionWithPlan = Subscription & { plan: Plan };

@Injectable()
export class SubscriptionsRepository {
  constructor(private readonly prisma: PrismaService) {}

  findBySenior(seniorId: string): Promise<SubscriptionWithPlan | null> {
    return this.prisma.subscription.findUnique({
      where: { seniorId },
      include: { plan: true },
    });
  }

  listByStatus(status: SubscriptionStatus) {
    return this.prisma.subscription.findMany({
      where: { status },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        status: true,
        currentPeriodStart: true,
        currentPeriodEnd: true,
        createdAt: true,
        plan: { select: { code: true, name: true, priceXof: true } },
        senior: {
          select: { id: true, firstName: true, lastName: true, city: true },
        },
      },
    });
  }

  findBySeniorIn(tx: Prisma.TransactionClient, seniorId: string) {
    return tx.subscription.findUnique({ where: { seniorId } });
  }

  upsertPendingIn(
    tx: Prisma.TransactionClient,
    seniorId: string,
    circleId: string,
    planId: string,
  ): Promise<SubscriptionWithPlan> {
    return tx.subscription.upsert({
      where: { seniorId },
      create: { seniorId, circleId, planId },
      // A suspended plan starts again from PENDING, like a new one.
      update: { planId, status: 'PENDING' },
      include: { plan: true },
    });
  }

  /** Included visits of the period; late-cancelled ones stay consumed. */
  countIncluded(seniorId: string, start: Date, end: Date): Promise<number> {
    return this.prisma.visit.count({
      where: consumedIncluded(seniorId, start, end),
    });
  }

  unusedCredits(circleId: string, now: Date): Promise<VisitCredit[]> {
    return this.prisma.visitCredit.findMany({
      where: { circleId, usedByVisitId: null, expiresAt: { gt: now } },
      orderBy: { expiresAt: 'asc' },
    });
  }
}
