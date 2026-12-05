import { ConflictException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { AccountRef, Posting } from './ledger.types.js';

const isUniqueViolation = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

@Injectable()
export class LedgerRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Writes a balanced posting inside the caller's transaction, so the money
   * moves together with the event that causes it.
   */
  async postIn(tx: Prisma.TransactionClient, p: Posting): Promise<string> {
    if (
      p.referenceId &&
      (await tx.ledgerTransaction.findUnique({
        where: {
          kind_referenceId: { kind: p.kind, referenceId: p.referenceId },
        },
      }))
    )
      throw new ConflictException('Already posted');
    const accounts = await Promise.all(
      p.entries.map((e) => this.accountIn(tx, e.account)),
    );
    try {
      const created = await tx.ledgerTransaction.create({
        data: {
          kind: p.kind,
          referenceId: p.referenceId,
          createdBy: p.createdBy,
          entries: {
            create: p.entries.map((e, i) => ({
              accountId: accounts[i],
              amountXof: e.amountXof,
            })),
          },
        },
      });
      return created.id;
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException('Already posted');
      throw e;
    }
  }

  post(p: Posting): Promise<string> {
    return this.prisma.$transaction((tx) => this.postIn(tx, p));
  }

  async balance(
    ref: AccountRef,
    tx?: Prisma.TransactionClient,
  ): Promise<number> {
    const { _sum } = await (tx ?? this.prisma).ledgerEntry.aggregate({
      _sum: { amountXof: true },
      where: { account: { type: ref.type, ownerId: ref.ownerId ?? null } },
    });
    return _sum.amountXof ?? 0;
  }

  async lockPotIn(
    tx: Prisma.TransactionClient,
    circleId: string,
  ): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`pot:${circleId}`}))`;
  }

  entriesOf(tx: Prisma.TransactionClient, kind: string, referenceId: string) {
    return tx.ledgerEntry.findMany({
      where: { transaction: { kind, referenceId } },
      select: {
        amountXof: true,
        account: { select: { type: true, ownerId: true } },
      },
    });
  }

  // ON CONFLICT DO NOTHING: a concurrent creation must not abort the caller's transaction.
  private async accountIn(
    tx: Prisma.TransactionClient,
    ref: AccountRef,
  ): Promise<string> {
    if (ref.ownerId)
      await tx.$executeRaw`INSERT INTO "billing"."ledger_accounts" ("id", "type", "owner_id")
        VALUES (gen_random_uuid(), ${ref.type}::"billing"."LedgerAccountType", ${ref.ownerId}::uuid)
        ON CONFLICT ("type", "owner_id") DO NOTHING`;
    else
      await tx.$executeRaw`INSERT INTO "billing"."ledger_accounts" ("id", "type", "owner_id")
        VALUES (gen_random_uuid(), ${ref.type}::"billing"."LedgerAccountType", NULL)
        ON CONFLICT ("type") WHERE "owner_id" IS NULL DO NOTHING`;
    const account = await tx.ledgerAccount.findFirstOrThrow({
      where: { type: ref.type, ownerId: ref.ownerId ?? null },
    });
    return account.id;
  }
}
