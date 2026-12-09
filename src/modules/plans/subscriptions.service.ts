import { RewardsService } from '../referrals/rewards.service.js';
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
import { BillingService } from '../billing/billing.service.js';
import { SettingsService } from '../settings/settings.service.js';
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

/** What the companion earns is the margin: a family never receives it. */
function withoutMargin<T extends { plan?: { companionFeeXof: number } }>(
  subscription: T,
) {
  if (!subscription.plan) return subscription;
  const { companionFeeXof: _fee, ...plan } = subscription.plan;
  return { ...subscription, plan };
}

@Injectable()
export class SubscriptionsService {
  constructor(
    private readonly subscriptions: SubscriptionsRepository,
    private readonly plans: PlansRepository,
    private readonly access: CircleAccess,
    private readonly billing: BillingService,
    private readonly settings: SettingsService,
    private readonly rewards: RewardsService,
    @Inject(CLOCK) private readonly now: Clock,
  ) {}

  async choose(seniorId: string, userId: string, planCode: string) {
    const { circleId } = await this.access.require(seniorId, userId, {
      holder: true,
    });
    const current = await this.subscriptions.findBySenior(seniorId);
    if (
      current &&
      current.status !== 'PENDING' &&
      current.status !== 'SUSPENDED'
    )
      throw new ConflictException('Change of plan comes with billing');
    const plan = await this.plans.findActiveByCode(planCode);
    if (!plan) throw new NotFoundException('Plan not found');
    // First plan ever: a referred client gets their welcome discount in the pot.
    if (!current) await this.rewards.grantWelcome(circleId, plan.priceXof);
    else if (current.status === 'PENDING')
      await this.rewards.adjustWelcome(circleId, plan.priceXof);
    await this.billing.startPlan(circleId, async (tx) => {
      // Read again under the lock: a payment may have started the plan.
      const now = await this.subscriptions.findBySeniorIn(tx, seniorId);
      if (now && now.status !== 'PENDING' && now.status !== 'SUSPENDED')
        throw new ConflictException('Change of plan comes with billing');
      const sub = await this.subscriptions.upsertPendingIn(
        tx,
        seniorId,
        circleId,
        plan.id,
      );
      return { subscriptionId: sub.id, amountDueXof: plan.priceXof };
    });
    const chosen = await this.subscriptions.findBySenior(seniorId);
    if (!chosen) throw new NotFoundException('Plan not found');
    return withoutMargin(chosen);
  }

  async view(seniorId: string, userId: string) {
    await this.access.require(seniorId, userId);
    const usage = await this.usage(seniorId);
    if (!usage) return null;
    const { subscription, used, left, credits } = usage;
    const fee = await this.settings.get('extraVisitPlatformFeeXof');
    return {
      ...withoutMargin(subscription),
      extraVisitPriceXof: subscription.plan.companionFeeXof + fee,
      visitsUsed: used,
      visitsLeft: left,
      credits: credits.map((c) => ({ id: c.id, expiresAt: c.expiresAt })),
    };
  }

  listByStatus(status: SubscriptionStatus) {
    return this.subscriptions.listByStatus(status);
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
    const running =
      subscription.status === 'ACTIVE' ||
      subscription.status === 'HOLDER_CALLED';
    const used =
      running && start && end
        ? await this.subscriptions.countIncluded(seniorId, start, end)
        : 0;
    const left = running
      ? Math.max(0, subscription.plan.visitsIncluded - used)
      : 0;
    return { subscription, used, left, credits };
  }
}
