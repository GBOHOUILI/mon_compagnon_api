import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { LedgerRepository } from './ledger.repository.js';
import type { AccountRef, LedgerLine, Posting } from './ledger.types.js';

/** At least two non-zero integer entries that sum to zero. */
export function assertBalanced(p: Posting): void {
  const amounts = p.entries.map((e) => e.amountXof);
  const ok =
    amounts.length >= 2 &&
    amounts.every((a) => Number.isInteger(a) && a !== 0) &&
    amounts.reduce((sum, a) => sum + a, 0) === 0;
  if (!ok) throw new Error('Unbalanced posting');
}

@Injectable()
export class LedgerService {
  constructor(private readonly ledger: LedgerRepository) {}

  post(p: Posting): Promise<string> {
    assertBalanced(p);
    return this.ledger.post(p);
  }

  /** Same, inside a transaction opened by another module's repository. */
  postIn(tx: Prisma.TransactionClient, p: Posting): Promise<string> {
    assertBalanced(p);
    return this.ledger.postIn(tx, p);
  }

  /**
   * Serialises everything that spends a circle's pot (extra visits,
   * settlement): the balance read after the lock is the one that counts.
   */
  lockPotIn(tx: Prisma.TransactionClient, circleId: string): Promise<void> {
    return this.ledger.lockPotIn(tx, circleId);
  }

  /** Whether a posting moved money on this account. */
  async touchedIn(
    tx: Prisma.TransactionClient,
    kind: string,
    referenceId: string,
    ref: AccountRef,
  ): Promise<boolean> {
    const entries = await this.ledger.entriesOf(tx, kind, referenceId);
    return entries.some(
      (e) =>
        e.account.type === ref.type &&
        (e.account.ownerId ?? undefined) === ref.ownerId,
    );
  }

  /** Posts the exact opposite of an earlier posting; false when there was none. */
  async reverseIn(
    tx: Prisma.TransactionClient,
    kind: string,
    referenceId: string,
    reversalKind: string,
  ): Promise<boolean> {
    const entries = await this.ledger.entriesOf(tx, kind, referenceId);
    if (entries.length === 0) return false;
    await this.postIn(tx, {
      kind: reversalKind,
      referenceId,
      entries: entries.map((e) => ({
        account: {
          type: e.account.type,
          ownerId: e.account.ownerId ?? undefined,
        },
        amountXof: -e.amountXof,
      })),
    });
    return true;
  }

  balance(ref: AccountRef, tx?: Prisma.TransactionClient): Promise<number> {
    return this.ledger.balance(ref, tx);
  }

  positiveBalances(type: 'COMPANION_PAYABLE' | 'AFFILIATE_PAYABLE') {
    return this.ledger.positiveBalances(type);
  }

  total(type: AccountRef['type'], since?: Date): Promise<number> {
    return this.ledger.total(type, since);
  }

  entriesSince(
    ref: AccountRef,
    since: Date | null,
    until: Date | null = null,
  ): Promise<LedgerLine[]> {
    return this.ledger.entriesSince(ref, since, until);
  }

  potBalance(circleId: string, tx?: Prisma.TransactionClient): Promise<number> {
    return this.ledger.balance({ type: 'CIRCLE_POT', ownerId: circleId }, tx);
  }
}
