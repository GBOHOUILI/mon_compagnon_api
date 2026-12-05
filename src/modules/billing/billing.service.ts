import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../core/common/clock.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { LedgerService } from '../ledger/ledger.service.js';
import { PaymentsService } from '../payments/payments.service.js';
import { CyclesRepository } from './cycles.repository.js';

export function addMonth(date: Date): Date {
  const next = new Date(date);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return next;
}

@Injectable()
export class BillingService {
  constructor(
    private readonly cycles: CyclesRepository,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
    payments: PaymentsService,
    @Inject(CLOCK) private readonly now: Clock,
  ) {
    // Money that arrives settles a cycle already due, in the same transaction.
    payments.onSucceeded(async (payment, tx) => {
      const due = await this.cycles.dueWaitingIn(
        tx,
        payment.circleId,
        this.now(),
      );
      if (due && (await this.settleIn(tx, due.id, this.now())) === 'PAID')
        await this.settled(due.id);
    });
  }

  /** First cycle of a pending subscription, due now; paid at once if the pot can. */
  async openFirstCycle(subscriptionId: string, amountDueXof: number) {
    const now = this.now();
    const cycle = await this.cycles.upsertWaiting(
      subscriptionId,
      amountDueXof,
      now,
    );
    await this.settle(cycle.id, now);
  }

  async settle(cycleId: string, now: Date): Promise<'PAID' | 'SHORT'> {
    const result = await this.cycles.transaction((tx) =>
      this.settleIn(tx, cycleId, now),
    );
    if (result === 'PAID') await this.settled(cycleId);
    return result;
  }

  /**
   * Under the pot lock: pays the cycle from the pot if the balance covers it.
   * A cycle already settled answers PAID without posting again.
   */
  async settleIn(
    tx: Prisma.TransactionClient,
    cycleId: string,
    now: Date,
  ): Promise<'PAID' | 'SHORT'> {
    const first = await this.cycles.findIn(tx, cycleId);
    if (!first) return 'SHORT';
    await this.ledger.lockPotIn(tx, first.subscription.circleId);
    const cycle = await this.cycles.findIn(tx, cycleId);
    if (!cycle || cycle.status === 'PAID') return 'PAID';
    if (cycle.status === 'DEFAULTED') return 'SHORT';
    const { circleId, status, currentPeriodEnd } = cycle.subscription;
    const balance = await this.ledger.potBalance(circleId, tx);
    if (balance < cycle.amountDueXof) return 'SHORT';
    await this.ledger.postIn(tx, {
      kind: 'RENEWAL',
      referenceId: cycle.id,
      entries: [
        {
          account: { type: 'CIRCLE_POT', ownerId: circleId },
          amountXof: -cycle.amountDueXof,
        },
        {
          account: { type: 'PLATFORM_REVENUE' },
          amountXof: cycle.amountDueXof,
        },
      ],
    });
    // The holder call already opened the new period; a fresh start begins now.
    const period =
      status === 'HOLDER_CALLED'
        ? null
        : status === 'ACTIVE' && currentPeriodEnd
          ? { start: currentPeriodEnd, end: addMonth(currentPeriodEnd) }
          : { start: now, end: addMonth(now) };
    await this.cycles.markPaidIn(tx, cycle, period, now);
    return 'PAID';
  }

  private async settled(cycleId: string) {
    const cycle = await this.cycles.circleOf(cycleId);
    await this.audit.record({
      actorId: null,
      action: 'billing.settled',
      entity: 'billing_cycle',
      entityId: cycleId,
      metadata: { circleId: cycle?.subscription.circleId },
    });
  }
}
