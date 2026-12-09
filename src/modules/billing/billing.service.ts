import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../core/common/clock.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { LedgerService } from '../ledger/ledger.service.js';
import { PaymentsService } from '../payments/payments.service.js';
import { CyclesRepository } from './cycles.repository.js';

/** Same day next month, or its last day when shorter (31 Jan -> 28 Feb). */
export function addMonth(date: Date): Date {
  const next = new Date(date);
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const last = new Date(
    Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0),
  ).getUTCDate();
  next.setUTCDate(Math.min(date.getUTCDate(), last));
  return next;
}

export type Settlement = 'PAID' | 'ALREADY_PAID' | 'SHORT';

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

  /**
   * Under the pot lock, so money arriving meanwhile cannot pay an old price:
   * `choose` picks the plan, then its first cycle is due now and paid at once
   * if the pot can.
   */
  async startPlan(
    circleId: string,
    choose: (
      tx: Prisma.TransactionClient,
    ) => Promise<{ subscriptionId: string; amountDueXof: number }>,
  ): Promise<void> {
    const now = this.now();
    const { cycleId, result } = await this.cycles.transaction(async (tx) => {
      await this.ledger.lockPotIn(tx, circleId);
      const { subscriptionId, amountDueXof } = await choose(tx);
      const cycle = await this.cycles.upsertWaitingIn(
        tx,
        subscriptionId,
        amountDueXof,
        now,
      );
      return {
        cycleId: cycle.id,
        result: await this.settleIn(tx, cycle.id, now),
      };
    });
    if (result === 'PAID') await this.settled(cycleId);
  }

  async settle(cycleId: string, now: Date): Promise<Settlement> {
    const result = await this.cycles.transaction((tx) =>
      this.settleIn(tx, cycleId, now),
    );
    if (result === 'PAID') await this.settled(cycleId);
    return result;
  }

  /**
   * Under the pot lock: pays the cycle from the pot if the balance covers it.
   * A cycle already settled answers ALREADY_PAID: nothing posted, nothing to audit.
   */
  async settleIn(
    tx: Prisma.TransactionClient,
    cycleId: string,
    now: Date,
  ): Promise<Settlement> {
    const first = await this.cycles.findIn(tx, cycleId);
    if (!first) return 'SHORT';
    await this.ledger.lockPotIn(tx, first.subscription.circleId);
    const cycle = await this.cycles.findIn(tx, cycleId);
    if (!cycle || cycle.status === 'PAID') return 'ALREADY_PAID';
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

  async settled(cycleId: string) {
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
