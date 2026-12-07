import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import {
  Prisma,
  type Payout,
  type PayoutStatus,
} from '../../generated/prisma/client.js';

export type DebtType = 'COMPANION_PAYABLE' | 'AFFILIATE_PAYABLE';

const payee = {
  payee: {
    select: { firstName: true, lastName: true, role: true, phone: true },
  },
} satisfies Prisma.PayoutInclude;

export type PayoutWithPayee = Prisma.PayoutGetPayload<{
  include: typeof payee;
}>;

/** Who a debt account belongs to, and the number it is paid on. */
export type Payee = {
  ownerId: string;
  userId: string;
  firstName: string;
  lastName: string;
  role: string;
  momoNumberEnc: Uint8Array | null;
  momoOperator: string | null;
};

export const isUniqueViolation = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

@Injectable()
export class PayoutsRepository {
  constructor(private readonly prisma: PrismaService) {}

  transaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(fn);
  }

  /**
   * Serialises everything that drafts, approves or settles one debt account.
   * Always taken before the payout's row lock.
   */
  async lockAccountIn(
    tx: Prisma.TransactionClient,
    ownerId: string,
  ): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`payout:${ownerId}`}))`;
  }

  async lockIn(tx: Prisma.TransactionClient, id: string): Promise<Payout> {
    await tx.$queryRaw`SELECT id FROM "billing"."payouts" WHERE id = ${id}::uuid FOR UPDATE`;
    return tx.payout.findUniqueOrThrow({ where: { id } });
  }

  openIn(tx: Prisma.TransactionClient, type: DebtType, ownerId: string) {
    return tx.payout.findFirst({
      where: {
        accountType: type,
        accountOwnerId: ownerId,
        status: { in: ['DRAFT', 'APPROVED'] },
      },
    });
  }

  createIn(
    tx: Prisma.TransactionClient,
    data: Prisma.PayoutUncheckedCreateInput,
  ) {
    return tx.payout.create({ data });
  }

  updateIn(
    tx: Prisma.TransactionClient,
    id: string,
    data: Prisma.PayoutUncheckedUpdateInput,
  ) {
    return tx.payout.update({ where: { id }, data });
  }

  find(id: string) {
    return this.prisma.payout.findUnique({ where: { id }, include: payee });
  }

  list(status?: PayoutStatus): Promise<PayoutWithPayee[]> {
    return this.prisma.payout.findMany({
      where: { status },
      include: payee,
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  count(status: PayoutStatus): Promise<number> {
    return this.prisma.payout.count({ where: { status } });
  }

  ofAccount(type: DebtType, ownerId: string) {
    return this.prisma.payout.findMany({
      where: { accountType: type, accountOwnerId: ownerId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  /** The last payout really transferred, approved before `before` when given. */
  lastSent(type: DebtType, ownerId: string, before?: Date | null) {
    return this.prisma.payout.findFirst({
      where: {
        accountType: type,
        accountOwnerId: ownerId,
        status: 'SENT',
        approvedAt: before ? { lt: before } : undefined,
      },
      orderBy: { approvedAt: 'desc' },
    });
  }

  async companionPayees(profileIds: string[]): Promise<Payee[]> {
    const rows = await this.prisma.companionProfile.findMany({
      where: { id: { in: profileIds } },
      select: {
        id: true,
        userId: true,
        momoNumberEnc: true,
        momoOperator: true,
        user: { select: { firstName: true, lastName: true, role: true } },
      },
    });
    return rows.map((r) => ({
      ownerId: r.id,
      userId: r.userId,
      ...r.user,
      momoNumberEnc: r.momoNumberEnc,
      momoOperator: r.momoOperator,
    }));
  }

  async affiliatePayees(userIds: string[]): Promise<Payee[]> {
    const rows = await this.prisma.user.findMany({
      where: { id: { in: userIds } },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        role: true,
        payoutAccount: true,
      },
    });
    return rows.map((r) => ({
      ownerId: r.id,
      userId: r.id,
      firstName: r.firstName,
      lastName: r.lastName,
      role: r.role,
      momoNumberEnc: r.payoutAccount?.momoNumberEnc ?? null,
      momoOperator: r.payoutAccount?.momoOperator ?? null,
    }));
  }

  companionOf(userId: string) {
    return this.prisma.companionProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
  }

  account(userId: string) {
    return this.prisma.payoutAccount.findUnique({ where: { userId } });
  }

  saveAccount(
    userId: string,
    data: { momoNumberEnc: Uint8Array<ArrayBuffer>; momoOperator: string },
  ) {
    return this.prisma.payoutAccount.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
  }
}
