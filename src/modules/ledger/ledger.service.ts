import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { LedgerRepository } from './ledger.repository.js';
import type { AccountRef, Posting } from './ledger.types.js';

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

  balance(ref: AccountRef, tx?: Prisma.TransactionClient): Promise<number> {
    return this.ledger.balance(ref, tx);
  }

  potBalance(circleId: string, tx?: Prisma.TransactionClient): Promise<number> {
    return this.ledger.balance({ type: 'CIRCLE_POT', ownerId: circleId }, tx);
  }
}
