import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { beninMonthStart } from '../../core/common/benin-time.js';
import { CLOCK, type Clock } from '../../core/common/clock.js';
import { FieldCipher } from '../../core/crypto/field-cipher.js';
import type {
  Payout,
  PayoutStatus,
  Prisma,
} from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { SMS_SENDER, type SmsSender } from '../auth/otp/sms.sender.js';
import { LedgerService } from '../ledger/ledger.service.js';
import type { LedgerLine } from '../ledger/ledger.types.js';
import { SettingsService } from '../settings/settings.service.js';
import {
  type DebtType,
  type Payee,
  PayoutsRepository,
  isUniqueViolation,
} from './payouts.repository.js';

const DEBT_TYPES: DebtType[] = ['COMPANION_PAYABLE', 'AFFILIATE_PAYABLE'];

export type PayoutListener = (
  payout: Payout,
  tx: Prisma.TransactionClient,
) => Promise<void>;

type Debt = Payee & { type: DebtType; balanceXof: number };

/**
 * Money leaves by hand: the system drafts what is owed, finance approves,
 * transfers on Mobile Money, then records the operator's reference.
 */
@Injectable()
export class PayoutsService {
  private readonly logger = new Logger('Payouts');
  private readonly drafted: PayoutListener[] = [];
  private readonly sentListeners: PayoutListener[] = [];

  constructor(
    private readonly payouts: PayoutsRepository,
    private readonly ledger: LedgerService,
    private readonly settings: SettingsService,
    private readonly cipher: FieldCipher,
    private readonly audit: AuditService,
    @Inject(SMS_SENDER) private readonly sms: SmsSender,
    @Inject(CLOCK) private readonly now: Clock,
  ) {}

  /** Runs in the transaction that creates or recalculates a draft. */
  onDrafted(listener: PayoutListener): void {
    this.drafted.push(listener);
  }

  /** Runs in the transaction that settles the debt. */
  onSent(listener: PayoutListener): void {
    this.sentListeners.push(listener);
  }

  /**
   * One draft per positive debt that has a number; a draft still waiting is
   * brought to the current balance. Safe to run twice or concurrently.
   */
  async generate(): Promise<number> {
    const min = await this.settings.get('payoutMinXof');
    for (const debt of await this.debts()) {
      const { momoNumberEnc, momoOperator } = debt;
      if (!momoNumberEnc || !momoOperator) continue;
      await this.payouts.transaction(async (tx) => {
        await this.payouts.lockAccountIn(tx, debt.ownerId);
        const balance = await this.ledger.balance(
          { type: debt.type, ownerId: debt.ownerId },
          tx,
        );
        if (balance <= 0 || balance < min) return;
        const open = await this.payouts.openIn(tx, debt.type, debt.ownerId);
        if (open?.status === 'APPROVED') return;
        const number = {
          amountXof: balance,
          momoNumberEnc: new Uint8Array(momoNumberEnc),
          momoOperator,
        };
        const payout = open
          ? await this.payouts.updateIn(tx, open.id, number)
          : await this.payouts.createIn(tx, {
              ...number,
              payeeId: debt.userId,
              accountType: debt.type,
              accountOwnerId: debt.ownerId,
            });
        for (const listener of this.drafted) await listener(payout, tx);
      });
    }
    return this.payouts.count('DRAFT');
  }

  async list(status?: PayoutStatus) {
    const rows = await this.payouts.list(status);
    return Promise.all(
      rows.map(async (p) => ({
        id: p.id,
        status: p.status,
        amountXof: p.amountXof,
        payee: {
          firstName: p.payee.firstName,
          lastName: p.payee.lastName,
          role: p.payee.role,
        },
        momoNumber: this.cipher.decrypt(p.momoNumberEnc),
        momoOperator: p.momoOperator,
        operatorRef: p.operatorRef,
        failureNote: p.failureNote,
        createdAt: p.createdAt,
        approvedAt: p.approvedAt,
        sentAt: p.sentAt,
        lines: await this.lines(p),
      })),
    );
  }

  async missingNumbers() {
    return (await this.debts())
      .filter((d) => !d.momoNumberEnc || !d.momoOperator)
      .map((d) => ({
        firstName: d.firstName,
        lastName: d.lastName,
        role: d.role,
        balanceXof: d.balanceXof,
      }));
  }

  async approve(id: string, adminId: string): Promise<void> {
    const payout = await this.require(id);
    await this.payouts.transaction(async (tx) => {
      await this.payouts.lockAccountIn(tx, payout.accountOwnerId);
      const locked = await this.payouts.lockIn(tx, id);
      if (locked.status !== 'DRAFT')
        throw new ConflictException('Payout is not a draft');
      // The amount approved is the whole debt at that instant, so the lines
      // shown with a payout are exactly what it pays.
      if ((await this.balanceIn(tx, locked)) !== locked.amountXof)
        throw new ConflictException('Debt changed since the draft');
      // The number frozen here is the payee's number now, not the one the
      // draft was written with: it may have changed since Monday.
      const [payee] = await this.payees(locked.accountType as DebtType, [
        locked.accountOwnerId,
      ]);
      if (!payee?.momoNumberEnc || !payee.momoOperator)
        throw new ConflictException('Payee has no Mobile Money number');
      await this.payouts.updateIn(tx, id, {
        momoNumberEnc: new Uint8Array(payee.momoNumberEnc),
        momoOperator: payee.momoOperator,
        status: 'APPROVED',
        approvedBy: adminId,
        approvedAt: this.now(),
      });
    });
    await this.audit.record({
      actorId: adminId,
      action: 'payout.approved',
      entity: 'Payout',
      entityId: id,
      metadata: { amountXof: payout.amountXof },
    });
  }

  async sent(id: string, operatorRef: string, adminId: string): Promise<void> {
    const payout = await this.require(id);
    await this.payouts.transaction(async (tx) => {
      await this.payouts.lockAccountIn(tx, payout.accountOwnerId);
      const locked = await this.payouts.lockIn(tx, id);
      if (locked.status !== 'APPROVED')
        throw new ConflictException('Payout is not approved');
      if ((await this.balanceIn(tx, locked)) < locked.amountXof)
        throw new ConflictException('Debt lower than the payout');
      let settled: Payout;
      try {
        settled = await this.payouts.updateIn(tx, id, {
          status: 'SENT',
          operatorRef,
          sentBy: adminId,
          sentAt: this.now(),
        });
      } catch (e) {
        if (isUniqueViolation(e))
          throw new ConflictException('Operator reference already used');
        throw e;
      }
      await this.ledger.postIn(tx, {
        kind: 'PAYOUT',
        referenceId: id,
        createdBy: adminId,
        entries: [
          {
            account: {
              type: locked.accountType,
              ownerId: locked.accountOwnerId,
            },
            amountXof: -locked.amountXof,
          },
          { account: { type: 'PSP_CLEARING' }, amountXof: locked.amountXof },
        ],
      });
      for (const listener of this.sentListeners) await listener(settled, tx);
    });
    await this.audit.record({
      actorId: adminId,
      action: 'payout.sent',
      entity: 'Payout',
      entityId: id,
      metadata: { amountXof: payout.amountXof, operatorRef },
    });
    try {
      await this.sms.send(
        payout.payee.phone,
        `Mon Compagnon : votre versement de ${payout.amountXof} FCFA a été envoyé sur votre Mobile Money. Référence : ${operatorRef}.`,
      );
    } catch (e) {
      // The transfer is done and recorded: a lost SMS must not undo it.
      this.logger.warn(`payout SMS not sent: ${(e as Error).message}`);
    }
  }

  async failed(id: string, note: string, adminId: string): Promise<void> {
    const payout = await this.require(id);
    await this.payouts.transaction(async (tx) => {
      await this.payouts.lockAccountIn(tx, payout.accountOwnerId);
      const locked = await this.payouts.lockIn(tx, id);
      if (locked.status !== 'APPROVED')
        throw new ConflictException('Payout is not approved');
      await this.payouts.updateIn(tx, id, {
        status: 'FAILED',
        failureNote: note,
      });
    });
    await this.audit.record({
      actorId: adminId,
      action: 'payout.failed',
      entity: 'Payout',
      entityId: id,
      metadata: { note },
    });
  }

  /** Where the money stands, for finance. */
  async summary() {
    const [revenueMonthXof, companionDebtXof, affiliateDebtXof, potsXof] =
      await Promise.all([
        this.ledger.total('PLATFORM_REVENUE', beninMonthStart(this.now())),
        this.ledger.total('COMPANION_PAYABLE'),
        this.ledger.total('AFFILIATE_PAYABLE'),
        this.ledger.total('CIRCLE_POT'),
      ]);
    return {
      revenueMonthXof,
      companionDebtXof,
      affiliateDebtXof,
      potsXof,
      payoutsToSend: await this.payouts.count('APPROVED'),
    };
  }

  /** What a companion is owed, why, and what was already transferred. */
  async earnings(userId: string) {
    const profile = await this.payouts.companionOf(userId);
    if (!profile) return { owedXof: 0, pending: [], payouts: [] };
    const ref = { type: 'COMPANION_PAYABLE' as const, ownerId: profile.id };
    const [owedXof, last, payouts] = await Promise.all([
      this.ledger.balance(ref),
      this.payouts.lastSent(ref.type, ref.ownerId),
      this.payouts.ofAccount(ref.type, ref.ownerId),
    ]);
    const pending = await this.ledger.entriesSince(
      ref,
      last?.approvedAt ?? null,
    );
    return {
      owedXof,
      pending: pending.filter((l) => l.kind !== 'PAYOUT').map(line),
      payouts: payouts.map((p) => ({
        id: p.id,
        status: p.status,
        amountXof: p.amountXof,
        operatorRef: p.operatorRef,
        sentAt: p.sentAt,
        createdAt: p.createdAt,
      })),
    };
  }

  async account(userId: string) {
    const account = await this.payouts.account(userId);
    return {
      momoNumber: account ? this.cipher.decrypt(account.momoNumberEnc) : null,
      momoOperator: account?.momoOperator ?? null,
    };
  }

  async saveAccount(userId: string, momoNumber: string, momoOperator: string) {
    await this.payouts.saveAccount(userId, {
      momoNumberEnc: this.cipher.encrypt(momoNumber),
      momoOperator,
    });
    return { momoNumber, momoOperator };
  }

  private async require(id: string) {
    const payout = await this.payouts.find(id);
    if (!payout) throw new NotFoundException('Payout not found');
    return payout;
  }

  private balanceIn(tx: Prisma.TransactionClient, payout: Payout) {
    return this.ledger.balance(
      { type: payout.accountType, ownerId: payout.accountOwnerId },
      tx,
    );
  }

  /** Every positive debt with its owner; owners that no longer exist are skipped. */
  private async debts(): Promise<Debt[]> {
    const debts: Debt[] = [];
    for (const type of DEBT_TYPES) {
      const balances = await this.ledger.positiveBalances(type);
      const ids = balances.map((b) => b.ownerId);
      const payees = await this.payees(type, ids);
      const byOwner = new Map(payees.map((p) => [p.ownerId, p]));
      for (const b of balances) {
        const payee = byOwner.get(b.ownerId);
        if (payee) debts.push({ ...payee, type, balanceXof: b.balanceXof });
      }
    }
    return debts;
  }

  private payees(type: DebtType, ownerIds: string[]): Promise<Payee[]> {
    return type === 'COMPANION_PAYABLE'
      ? this.payouts.companionPayees(ownerIds)
      : this.payouts.affiliatePayees(ownerIds);
  }

  /** What a payout pays: the account's movements since the previous transfer. */
  private async lines(payout: Payout) {
    const type = payout.accountType as DebtType;
    const previous = await this.payouts.lastSent(
      type,
      payout.accountOwnerId,
      payout.approvedAt,
    );
    const entries = await this.ledger.entriesSince(
      { type, ownerId: payout.accountOwnerId },
      previous?.approvedAt ?? null,
      payout.approvedAt,
    );
    return entries.filter((l) => l.kind !== 'PAYOUT').map(line);
  }
}

const line = (l: LedgerLine) => ({
  kind: l.kind,
  amountXof: l.amountXof,
  at: l.at,
});
