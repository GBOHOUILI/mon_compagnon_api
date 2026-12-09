import { Injectable, Logger } from '@nestjs/common';
import { SettingsService } from '../settings/settings.service.js';
import { AuditService } from '../audit/audit.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import type { NotificationKind } from '../../generated/prisma/client.js';
import { LedgerService } from '../ledger/ledger.service.js';
import { PaymentsService } from '../payments/payments.service.js';
import { beninDate } from '../../core/common/benin-time.js';
import { addMonth, BillingService } from './billing.service.js';
import { BillingRepository } from './billing.repository.js';
import { CyclesRepository } from './cycles.repository.js';
import { isPayer, shares } from './shares.js';

const DAY = 86_400_000;
const REMINDER_DAYS = [7, 3, 1];
// Reminders go out between 08:00 and 20:00 in Bénin (UTC+1).
const daytime = (at: Date) => {
  const hour = (at.getUTCHours() + 1) % 24;
  return hour >= 8 && hour < 20;
};

type SuspendedListener = (seniorId: string) => Promise<void>;

/** What a cycle needs once its transaction has committed. */
type Outcome =
  | { kind: 'none' }
  | { kind: 'paid' }
  | { kind: 'remind'; missingXof: number }
  | { kind: 'holder'; missingXof: number; deadline: Date }
  | { kind: 'suspended'; seniorId: string };

@Injectable()
export class BillingScheduler {
  private readonly logger = new Logger('BillingScheduler');
  private readonly suspendedListeners: SuspendedListener[] = [];

  constructor(
    private readonly cycles: CyclesRepository,
    private readonly circles: BillingRepository,
    private readonly billing: BillingService,
    private readonly payments: PaymentsService,
    private readonly ledger: LedgerService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Visits cancels the visits to come; registered by VisitsService. */
  onSuspended(listener: SuspendedListener): void {
    this.suspendedListeners.push(listener);
  }

  /**
   * Safe to run twice at once or again after a crash: every decision is
   * re-read under the circle's pot lock and leaves a trace that stops a repeat.
   */
  async tick(now: Date): Promise<void> {
    await this.payments.recheckPending(now);
    const lead = await this.settings.get('billingLeadDays');
    const limit = new Date(now.getTime() + lead * DAY);
    for (const sub of await this.cycles.toBill(limit))
      await this.cycles.transaction(async (tx) => {
        await this.ledger.lockPotIn(tx, sub.circleId);
        await this.cycles.createNextIn(tx, sub.id, limit);
      });
    const grace = await this.settings.get('holderGraceDays');
    for (const cycle of await this.cycles.waiting())
      await this.step(cycle.id, now, grace).catch((e: Error) =>
        this.logger.error(`cycle ${cycle.id}: ${e.message}`),
      );
  }

  private async step(cycleId: string, now: Date, grace: number) {
    const outcome = await this.cycles.transaction(
      async (tx): Promise<Outcome> => {
        const first = await this.cycles.findIn(tx, cycleId);
        if (!first) return { kind: 'none' };
        await this.ledger.lockPotIn(tx, first.subscription.circleId);
        const cycle = await this.cycles.findIn(tx, cycleId);
        if (!cycle) return { kind: 'none' };
        // A plan not started yet waits for money: arriving money settles it.
        if (cycle.subscription.status === 'PENDING') return { kind: 'none' };
        const balance = await this.ledger.potBalance(
          cycle.subscription.circleId,
          tx,
        );
        const missingXof = Math.max(0, cycle.amountDueXof - balance);
        if (cycle.status === 'OPEN' && cycle.dueAt > now) {
          if (missingXof === 0) return { kind: 'none' };
          const days = Math.ceil((cycle.dueAt.getTime() - now.getTime()) / DAY);
          if (!REMINDER_DAYS.includes(days)) return { kind: 'none' };
          // Not at night: a later tick of the same day sends it.
          if (!daytime(now)) return { kind: 'none' };
          if (cycle.lastReminderDays !== null && cycle.lastReminderDays <= days)
            return { kind: 'none' };
          await this.cycles.remindedIn(tx, cycle.id, days);
          return { kind: 'remind', missingXof };
        }
        if (cycle.status === 'OPEN') {
          const settled = await this.billing.settleIn(tx, cycle.id, now);
          if (settled === 'PAID') return { kind: 'paid' };
          if (settled === 'ALREADY_PAID') return { kind: 'none' };
          const deadline = new Date(cycle.dueAt.getTime() + grace * DAY);
          await this.cycles.holderCalledIn(tx, cycle, deadline, {
            start: cycle.dueAt,
            end: addMonth(cycle.dueAt),
          });
          return { kind: 'holder', missingXof, deadline };
        }
        if (
          cycle.status === 'HOLDER_CALLED' &&
          cycle.holderDeadlineAt &&
          cycle.holderDeadlineAt <= now
        ) {
          const settled = await this.billing.settleIn(tx, cycle.id, now);
          if (settled === 'PAID') return { kind: 'paid' };
          if (settled === 'ALREADY_PAID') return { kind: 'none' };
          await this.cycles.defaultedIn(tx, cycle, now);
          return { kind: 'suspended', seniorId: cycle.subscription.seniorId };
        }
        return { kind: 'none' };
      },
    );
    await this.after(cycleId, outcome);
  }

  // Side effects once the decision is committed: a notice never undoes it.
  private async after(cycleId: string, outcome: Outcome) {
    if (outcome.kind === 'none') return;
    if (outcome.kind === 'paid') return this.billing.settled(cycleId);
    const cycle = await this.cycles.circleOf(cycleId);
    if (!cycle) return;
    const circle = await this.circles.circle(cycle.subscription.circleId);
    const family = circle.members.filter((m) => isPayer(m, circle.holderId));
    const name = circle.senior.firstName;
    if (outcome.kind === 'remind') {
      const full = await this.cycles.findDue(cycleId);
      if (!full) return;
      const expected = shares(
        circle.shareMode,
        full.amountDueXof,
        circle.members,
        circle.holderId,
      );
      const paid = await this.circles.paidByPayer(circle.id, full.createdAt);
      const base = `Il manque ${outcome.missingXof} FCFA dans la cagnotte de ${name} pour le ${beninDate(full.dueAt)}`;
      for (const m of family) {
        if (circle.shareMode === 'FREE') {
          await this.tell([m.userId], 'POT_REMINDER', base, circle.senior.id);
          continue;
        }
        const owed = (expected.get(m.userId) ?? 0) - (paid.get(m.userId) ?? 0);
        if (owed > 0)
          await this.tell(
            [m.userId],
            'POT_REMINDER',
            `${base}. Votre part : ${owed} FCFA`,
            circle.senior.id,
          );
      }
      return;
    }
    if (outcome.kind === 'holder') {
      const holder = family.find((m) => m.userId === circle.holderId);
      if (holder)
        await this.tell(
          [holder.userId],
          'HOLDER_CALLED',
          `La cagnotte de ${name} n'a pas suffi. Il reste ${outcome.missingXof} FCFA à payer avant le ${beninDate(outcome.deadline)}, sinon les visites seront suspendues`,
          circle.senior.id,
        );
      await this.audit.record({
        actorId: null,
        action: 'billing.holder_called',
        entity: 'billing_cycle',
        entityId: cycleId,
        metadata: { missingXof: outcome.missingXof },
      });
      return;
    }
    for (const listener of this.suspendedListeners)
      await listener(outcome.seniorId).catch((e: Error) =>
        this.logger.error(`suspension of ${outcome.seniorId}: ${e.message}`),
      );
    await this.tell(
      family.map((m) => m.userId),
      'PLAN_SUSPENDED',
      `La formule de ${name} est suspendue faute de paiement. L'argent versé reste dans la cagnotte`,
      circle.senior.id,
    );
    await this.audit.record({
      actorId: null,
      action: 'billing.suspended',
      entity: 'billing_cycle',
      entityId: cycleId,
    });
  }

  private tell(
    userIds: string[],
    kind: NotificationKind,
    title: string,
    seniorId: string,
  ) {
    return this.notifications.tell(userIds, kind, title, seniorId);
  }
}
