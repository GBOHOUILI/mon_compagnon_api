import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import type {
  Plan,
  Subscription,
  VisitCredit,
} from '../../generated/prisma/client.js';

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

  upsertPending(
    seniorId: string,
    circleId: string,
    planId: string,
  ): Promise<SubscriptionWithPlan> {
    return this.prisma.subscription.upsert({
      where: { seniorId },
      create: { seniorId, circleId, planId },
      update: { planId },
      include: { plan: true },
    });
  }

  /** PENDING → ACTIVE only; null when the subscription is not pending. */
  async activate(
    id: string,
    start: Date,
    end: Date,
    actorId: string,
  ): Promise<Subscription | null> {
    const { count } = await this.prisma.subscription.updateMany({
      where: { id, status: 'PENDING' },
      data: {
        status: 'ACTIVE',
        currentPeriodStart: start,
        currentPeriodEnd: end,
        activatedBy: actorId,
      },
    });
    return count
      ? this.prisma.subscription.findUnique({ where: { id } })
      : null;
  }

  exists(id: string): Promise<boolean> {
    return this.prisma.subscription.count({ where: { id } }).then((n) => n > 0);
  }

  /** Included visits of the period; late-cancelled ones stay consumed. */
  countIncluded(seniorId: string, start: Date, end: Date): Promise<number> {
    return this.prisma.visit.count({
      where: {
        seniorId,
        kind: 'INCLUDED',
        scheduledStart: { gte: start, lt: end },
        creditUsed: null,
        OR: [
          { status: { not: 'CANCELLED' } },
          { lateCancelFeeXof: { not: null } },
        ],
      },
    });
  }

  unusedCredits(circleId: string, now: Date): Promise<VisitCredit[]> {
    return this.prisma.visitCredit.findMany({
      where: { circleId, usedByVisitId: null, expiresAt: { gt: now } },
      orderBy: { expiresAt: 'asc' },
    });
  }
}
