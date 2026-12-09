import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { CLOCK, type Clock } from '../../core/common/clock.js';
import type { Payment } from '../../generated/prisma/client.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { LedgerService } from '../ledger/ledger.service.js';
import { PaymentsService } from '../payments/payments.service.js';
import { CircleAccess } from '../seniors/circle-access.service.js';
import { beninMonthStart } from '../../core/common/benin-time.js';
import { BillingRepository } from './billing.repository.js';
import { shares } from './shares.js';

const LAST_PAYMENTS = 20;
// A payment opened in the last hour may still go through: it counts in the cap.
const OPEN_PAYMENT_MS = 60 * 60 * 1000;

@Injectable()
export class PotService {
  private readonly logger = new Logger('Pot');

  constructor(
    private readonly billing: BillingRepository,
    private readonly ledger: LedgerService,
    private readonly payments: PaymentsService,
    private readonly access: CircleAccess,
    private readonly notifications: NotificationsService,
    @Inject(CLOCK) private readonly now: Clock,
  ) {
    this.payments.onSucceeded((payment) => this.tellFamily(payment));
  }

  async view(seniorId: string, userId: string) {
    const { circleId } = await this.access.require(seniorId, userId);
    const [circle, balanceXof, cycle, last] = await Promise.all([
      this.billing.circle(circleId),
      this.ledger.potBalance(circleId),
      this.billing.openCycle(circleId),
      this.billing.lastPayments(circleId, LAST_PAYMENTS),
    ]);
    const paid = cycle
      ? await this.billing.paidByPayer(circleId, cycle.createdAt)
      : new Map<string, number>();
    const expected = cycle
      ? shares(
          circle.shareMode,
          cycle.amountDueXof,
          circle.members,
          circle.holderId,
        )
      : new Map<string, number>();
    return {
      balanceXof,
      cycle: cycle && {
        id: cycle.id,
        amountDueXof: cycle.amountDueXof,
        dueAt: cycle.dueAt,
        status: cycle.status,
        holderDeadlineAt: cycle.holderDeadlineAt,
        missingXof: Math.max(0, cycle.amountDueXof - balanceXof),
      },
      shares: circle.members
        .filter((m) => expected.has(m.userId))
        .map((m) => ({
          userId: m.userId,
          firstName: m.user.firstName,
          shareXof: expected.get(m.userId) ?? 0,
          paidXof: paid.get(m.userId) ?? 0,
        })),
      payments: last.map((p) => ({
        firstName: p.payer.firstName,
        amountXof: p.amountXof,
        provider: p.provider,
        at: p.confirmedAt,
      })),
    };
  }

  async contribute(
    seniorId: string,
    userId: string,
    amountXof: number,
    idempotencyKey: string,
  ) {
    const { circleId, role, holder } = await this.access.require(
      seniorId,
      userId,
      { roles: ['HOLDER', 'MEMBER', 'SENIOR'] },
    );
    // A senior who holds their own circle spends their own money.
    if (role === 'SENIOR' && !holder)
      await this.checkSeniorCap(circleId, userId, amountXof);
    const payment = await this.payments.open({
      payerId: userId,
      circleId,
      amountXof,
      idempotencyKey,
    });
    return {
      paymentId: payment.id,
      amountXof: payment.amountXof,
      checkout: this.payments.checkout(),
    };
  }

  async recordCash(
    seniorId: string,
    amountXof: number,
    note: string,
    idempotencyKey: string,
    adminId: string,
  ) {
    const circle = await this.billing.circleOfSenior(seniorId);
    if (!circle) throw new NotFoundException('Senior not found');
    const { holderId } = await this.billing.circle(circle.id);
    const payment = await this.payments.recordManual(
      circle.id,
      holderId,
      amountXof,
      note,
      idempotencyKey,
      adminId,
    );
    return { paymentId: payment.id, amountXof: payment.amountXof };
  }

  /** Refused before any payment row exists, so nothing reaches the provider. */
  private async checkSeniorCap(
    circleId: string,
    userId: string,
    amountXof: number,
  ) {
    const { senior } = await this.billing.circle(circleId);
    if (senior.monthlySpendCapXof <= 0)
      throw new ForbiddenException('Senior purchases disabled');
    const now = this.now();
    const spent = await this.billing.committedSince(
      circleId,
      userId,
      beninMonthStart(now),
      new Date(now.getTime() - OPEN_PAYMENT_MS),
    );
    if (spent + amountXof > senior.monthlySpendCapXof)
      throw new ConflictException('Monthly cap reached');
  }

  // A lost notice must never undo a payment the provider already took.
  private async tellFamily(payment: Payment) {
    try {
      const circle = await this.billing.circle(payment.circleId);
      if (!circle.senior.userId || circle.senior.userId !== payment.payerId)
        return;
      await this.notifications.tell(
        circle.members.filter((m) => m.role !== 'SENIOR').map((m) => m.userId),
        'SENIOR_CONTRIBUTED',
        `${circle.senior.firstName} a versé ${payment.amountXof} FCFA dans sa cagnotte`,
        circle.senior.id,
      );
    } catch (e) {
      this.logger.warn(
        `senior payment notice ${payment.id}: ${(e as Error).message}`,
      );
    }
  }
}
