import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CLOCK, type Clock } from '../../core/common/clock.js';
import type {
  SubscriptionStatus,
  VisitCredit,
} from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { CircleAccess } from '../seniors/circle-access.service.js';
import { PlansRepository } from './plans.repository.js';
import {
  type SubscriptionWithPlan,
  SubscriptionsRepository,
} from './subscriptions.repository.js';

export interface Usage {
  subscription: SubscriptionWithPlan;
  used: number;
  left: number;
  credits: VisitCredit[];
}

function addMonth(date: Date): Date {
  const next = new Date(date);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return next;
}

@Injectable()
export class SubscriptionsService {
  constructor(
    private readonly subscriptions: SubscriptionsRepository,
    private readonly plans: PlansRepository,
    private readonly access: CircleAccess,
    private readonly audit: AuditService,
    @Inject(CLOCK) private readonly now: Clock,
  ) {}

  async choose(seniorId: string, userId: string, planCode: string) {
    const { circleId } = await this.access.require(seniorId, userId, {
      holder: true,
    });
    const current = await this.subscriptions.findBySenior(seniorId);
    if (current && current.status !== 'PENDING')
      throw new ConflictException('Change of plan comes with billing');
    const plan = await this.plans.findActiveByCode(planCode);
    if (!plan) throw new NotFoundException('Plan not found');
    return this.subscriptions.upsertPending(seniorId, circleId, plan.id);
  }

  async view(seniorId: string, userId: string) {
    await this.access.require(seniorId, userId);
    const usage = await this.usage(seniorId);
    if (!usage) return null;
    const { subscription, used, left, credits } = usage;
    return {
      ...subscription,
      visitsUsed: used,
      visitsLeft: left,
      credits: credits.map((c) => ({ id: c.id, expiresAt: c.expiresAt })),
    };
  }

  listByStatus(status: SubscriptionStatus) {
    return this.subscriptions.listByStatus(status);
  }

  async activate(id: string, actorId: string) {
    if (!(await this.subscriptions.exists(id)))
      throw new NotFoundException('Subscription not found');
    const start = this.now();
    const sub = await this.subscriptions.activate(
      id,
      start,
      addMonth(start),
      actorId,
    );
    if (!sub) throw new ConflictException('Subscription is not pending');
    await this.audit.record({
      actorId,
      action: 'subscription.activated',
      entity: 'subscription',
      entityId: id,
    });
    return sub;
  }

  /** Premium-like plans show the history and the trend alerts. */
  async hasWellbeingHistory(seniorId: string): Promise<boolean> {
    const sub = await this.subscriptions.findBySenior(seniorId);
    return sub?.status === 'ACTIVE' && sub.plan.wellbeingHistory;
  }

  /** Visits left in the current period of an active subscription, and credits. */
  async usage(seniorId: string): Promise<Usage | null> {
    const subscription = await this.subscriptions.findBySenior(seniorId);
    if (!subscription) return null;
    const credits = await this.subscriptions.unusedCredits(
      subscription.circleId,
      this.now(),
    );
    const { currentPeriodStart: start, currentPeriodEnd: end } = subscription;
    const used =
      subscription.status === 'ACTIVE' && start && end
        ? await this.subscriptions.countIncluded(seniorId, start, end)
        : 0;
    const left =
      subscription.status === 'ACTIVE'
        ? Math.max(0, subscription.plan.visitsIncluded - used)
        : 0;
    return { subscription, used, left, credits };
  }
}
