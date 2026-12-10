import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { type Payment, Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { LedgerService } from '../ledger/ledger.service.js';
import { PaymentsRepository } from './payments.repository.js';
import {
  PAYMENT_PROVIDER,
  type PaymentProviderClient,
  type Verification,
} from './providers/payment.provider.js';

export type SucceededListener = (
  payment: Payment,
  tx: Prisma.TransactionClient,
) => Promise<void>;

export type OpenPayment = {
  payerId: string;
  circleId: string;
  amountXof: number;
  idempotencyKey: string;
};

/** How long a pending payment is checked again. */
const RECHECK_HOURS = 48;

const isUniqueViolation = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger('Payments');
  private readonly listeners: SucceededListener[] = [];

  constructor(
    private readonly payments: PaymentsRepository,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
    @Inject(PAYMENT_PROVIDER)
    private readonly providerOrOff: PaymentProviderClient | null,
  ) {}

  /** Billing settles cycles in the same transaction as the payment. */
  onSucceeded(listener: SucceededListener): void {
    this.listeners.push(listener);
  }

  async received() {
    const rows = await this.payments.lastSucceeded(50);
    return rows.map(({ circle, ...p }) => ({ ...p, senior: circle.senior }));
  }

  private get provider(): PaymentProviderClient {
    if (!this.providerOrOff)
      throw new ServiceUnavailableException('Online payments are off');
    return this.providerOrOff;
  }

  checkout() {
    return this.provider.checkout();
  }

  async open(input: OpenPayment): Promise<Payment> {
    const provider = this.provider;
    const existing = await this.payments.findByKey(input.idempotencyKey);
    if (existing) return this.sameRequest(existing, input);
    try {
      return await this.payments.create({
        ...input,
        purpose: 'POT_CONTRIBUTION',
        provider: provider.name,
      });
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
      const raced = await this.payments.findByKey(input.idempotencyKey);
      if (!raced) throw e;
      return this.sameRequest(raced, input);
    }
  }

  /** Confirmation by the payer, after the provider's window closed. */
  async confirmByPayer(id: string, payerId: string, transactionId: string) {
    const payment = await this.payments.findById(id);
    if (!payment || payment.payerId !== payerId)
      throw new NotFoundException('Payment not found');
    return this.confirm(id, transactionId);
  }

  /** The webhook only says "look again": its body is never trusted. */
  async confirmFromWebhook(
    partnerId: unknown,
    transactionId: unknown,
  ): Promise<'done' | 'retry'> {
    if (typeof partnerId !== 'string' || typeof transactionId !== 'string')
      return 'done';
    const payment = /^[0-9a-f-]{36}$/i.test(partnerId)
      ? await this.payments.findById(partnerId)
      : null;
    if (!payment) {
      this.logger.warn(`webhook for unknown payment ${partnerId}`);
      return 'done';
    }
    try {
      const { pending } = await this.confirm(payment.id, transactionId);
      return pending ? 'retry' : 'done';
    } catch (e) {
      // A closed payment or a reused transaction will never change: no retry.
      if (e instanceof ConflictException || e instanceof NotFoundException) {
        this.logger.warn(`webhook ${payment.id}: ${(e as Error).message}`);
        return 'done';
      }
      this.logger.error(`webhook ${payment.id}: ${(e as Error).message}`);
      return 'retry';
    }
  }

  /** Pending payments that already have a transaction id: ask the provider again. */
  async recheckPending(now: Date): Promise<void> {
    const since = new Date(now.getTime() - RECHECK_HOURS * 3_600_000);
    for (const p of await this.payments.pendingWithRef(since))
      await this.confirm(p.id, p.providerRef!).catch((e: Error) =>
        this.logger.warn(`recheck ${p.id}: ${e.message}`),
      );
  }

  /** Cash received by the team: no provider to ask. */
  async recordManual(
    circleId: string,
    payerId: string,
    amountXof: number,
    note: string,
    idempotencyKey: string,
    adminId: string,
  ): Promise<Payment> {
    const input = { payerId, circleId, amountXof, idempotencyKey };
    const existing = await this.payments.findByKey(idempotencyKey);
    if (existing) return this.sameRequest(existing, input);
    const payment = await this.payments
      .transaction(async (tx) => {
        const created = await tx.payment.create({
          data: {
            ...input,
            note,
            purpose: 'POT_CONTRIBUTION',
            provider: 'MANUAL',
            status: 'SUCCEEDED',
            confirmedAt: new Date(),
          },
        });
        await this.succeed(
          tx,
          created,
          { feesXof: 0, feePaidBy: 'customer' },
          adminId,
        );
        return created;
      })
      .catch(async (e: unknown) => {
        // The same entry sent twice at once: the other one recorded it.
        if (!isUniqueViolation(e)) throw e;
        const raced = await this.payments.findByKey(idempotencyKey);
        if (!raced) throw e;
        return { ...this.sameRequest(raced, input), raced: true as const };
      });
    if ('raced' in payment) {
      const { raced: _, ...row } = payment;
      return row;
    }
    await this.audit.record({
      actorId: adminId,
      action: 'payment.manual',
      entity: 'payment',
      entityId: payment.id,
      metadata: { amountXof, circleId },
    });
    return payment;
  }

  /**
   * Asks the provider first (outside the transaction: it is a network call),
   * then locks the payment so two confirmations end in one posting.
   */
  async confirm(
    id: string,
    transactionId: string,
  ): Promise<{ payment: Payment; pending: boolean }> {
    const check = await this.provider.verify(transactionId);
    const result = await this.payments
      .transaction(async (tx) => {
        const payment = await this.payments.lockIn(tx, id);
        if (!payment) throw new NotFoundException('Payment not found');
        if (
          payment.status === 'SUCCEEDED' &&
          payment.providerRef === transactionId
        )
          return { payment, pending: false, fresh: false };
        if (payment.status !== 'PENDING')
          throw new ConflictException('Payment already closed');
        if (await this.payments.usedByAnother(tx, transactionId, id))
          throw new ConflictException('Transaction already used');
        // Money paid for another payment must not count here.
        if (check.partnerId && check.partnerId !== id)
          throw new ConflictException('Transaction belongs to another payment');
        if (check.status === 'UNKNOWN') {
          // Kept so the scheduler can ask again; still counts for nothing.
          const waiting = await this.payments.updateIn(tx, id, {
            providerRef: transactionId,
          });
          return { payment: waiting, pending: true, fresh: false };
        }
        if (
          check.status === 'FAILED' ||
          check.amountXof !== payment.amountXof
        ) {
          const failed = await this.payments.updateIn(tx, id, {
            status: 'FAILED',
            providerRef: transactionId,
            failureReason:
              check.status === 'FAILED'
                ? 'Refused by the provider'
                : 'Amount mismatch',
          });
          return { payment: failed, pending: false, fresh: false };
        }
        const done = await this.payments.updateIn(tx, id, {
          status: 'SUCCEEDED',
          providerRef: transactionId,
          feesXof: check.feesXof,
          confirmedAt: new Date(),
        });
        await this.succeed(tx, done, check);
        return { payment: done, pending: false, fresh: true };
      })
      .catch((e: unknown) => {
        if (isUniqueViolation(e))
          throw new ConflictException('Transaction already used');
        throw e;
      });
    if (result.fresh)
      await this.audit.record({
        actorId: result.payment.payerId,
        action: 'payment.succeeded',
        entity: 'payment',
        entityId: id,
        metadata: { amountXof: result.payment.amountXof },
      });
    return { payment: result.payment, pending: result.pending };
  }

  private async succeed(
    tx: Prisma.TransactionClient,
    payment: Payment,
    check: Pick<Verification, 'feesXof' | 'feePaidBy'>,
    createdBy?: string,
  ) {
    const fees = check.feePaidBy === 'merchant' ? check.feesXof : 0;
    await this.ledger.postIn(tx, {
      kind: 'CONTRIBUTION',
      referenceId: payment.id,
      createdBy,
      entries: [
        {
          account: { type: 'CIRCLE_POT', ownerId: payment.circleId },
          amountXof: payment.amountXof,
        },
        {
          account: { type: 'PSP_CLEARING' },
          amountXof: -(payment.amountXof - fees),
        },
        ...(fees > 0
          ? [{ account: { type: 'PSP_FEES' as const }, amountXof: -fees }]
          : []),
      ],
    });
    for (const listener of this.listeners) await listener(payment, tx);
  }

  private sameRequest(existing: Payment, input: OpenPayment): Payment {
    if (
      existing.payerId !== input.payerId ||
      existing.circleId !== input.circleId ||
      existing.amountXof !== input.amountXof
    )
      throw new ConflictException('Idempotency key reused');
    return existing;
  }
}
