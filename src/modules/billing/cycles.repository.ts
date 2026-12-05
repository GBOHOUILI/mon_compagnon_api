import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import type { BillingCycle, Prisma } from '../../generated/prisma/client.js';

const WAITING = ['OPEN', 'HOLDER_CALLED'] as const;

@Injectable()
export class CyclesRepository {
  constructor(private readonly prisma: PrismaService) {}

  transaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(fn);
  }

  /** The waiting cycle of a pending subscription takes the plan's new price. */
  async upsertWaiting(
    subscriptionId: string,
    amountDueXof: number,
    dueAt: Date,
  ): Promise<BillingCycle> {
    const open = await this.prisma.billingCycle.findFirst({
      where: { subscriptionId, status: { in: [...WAITING] } },
    });
    return open
      ? this.prisma.billingCycle.update({
          where: { id: open.id },
          data: { amountDueXof },
        })
      : this.prisma.billingCycle.create({
          data: { subscriptionId, amountDueXof, dueAt },
        });
  }

  dueWaitingIn(tx: Prisma.TransactionClient, circleId: string, now: Date) {
    return tx.billingCycle.findFirst({
      where: {
        status: { in: [...WAITING] },
        dueAt: { lte: now },
        subscription: { circleId },
      },
      select: { id: true },
    });
  }

  findIn(tx: Prisma.TransactionClient, id: string) {
    return tx.billingCycle.findUnique({
      where: { id },
      include: {
        subscription: {
          select: {
            id: true,
            circleId: true,
            status: true,
            currentPeriodEnd: true,
          },
        },
      },
    });
  }

  circleOf(id: string) {
    return this.prisma.billingCycle.findUnique({
      where: { id },
      select: { subscription: { select: { circleId: true } } },
    });
  }

  async markPaidIn(
    tx: Prisma.TransactionClient,
    cycle: { id: string; subscriptionId: string },
    period: { start: Date; end: Date } | null,
    now: Date,
  ): Promise<void> {
    await tx.billingCycle.update({
      where: { id: cycle.id },
      data: { status: 'PAID', settledAt: now },
    });
    await tx.subscription.update({
      where: { id: cycle.subscriptionId },
      data: {
        status: 'ACTIVE',
        ...(period && {
          currentPeriodStart: period.start,
          currentPeriodEnd: period.end,
        }),
      },
    });
  }
}
