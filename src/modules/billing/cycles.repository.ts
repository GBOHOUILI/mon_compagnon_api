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
  async upsertWaitingIn(
    tx: Prisma.TransactionClient,
    subscriptionId: string,
    amountDueXof: number,
    dueAt: Date,
  ): Promise<BillingCycle> {
    const open = await tx.billingCycle.findFirst({
      where: { subscriptionId, status: { in: [...WAITING] } },
    });
    return open
      ? tx.billingCycle.update({
          where: { id: open.id },
          data: { amountDueXof },
        })
      : tx.billingCycle.create({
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
            seniorId: true,
            status: true,
            currentPeriodEnd: true,
          },
        },
      },
    });
  }

  findDue(id: string) {
    return this.prisma.billingCycle.findUnique({
      where: { id },
      select: { amountDueXof: true, dueAt: true, createdAt: true },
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

  /** Active subscriptions ending before `limit` with no cycle waiting. */
  toBill(limit: Date) {
    return this.prisma.subscription.findMany({
      where: {
        status: 'ACTIVE',
        currentPeriodEnd: { lte: limit },
        cycles: { none: { status: { in: [...WAITING] } } },
      },
      select: { id: true, circleId: true },
    });
  }

  /** Re-read under the pot lock: still active, still nothing waiting. */
  async createNextIn(
    tx: Prisma.TransactionClient,
    subscriptionId: string,
    limit: Date,
  ): Promise<boolean> {
    const sub = await tx.subscription.findFirst({
      where: {
        id: subscriptionId,
        status: 'ACTIVE',
        currentPeriodEnd: { lte: limit },
        cycles: { none: { status: { in: [...WAITING] } } },
      },
      include: { plan: { select: { priceXof: true } } },
    });
    if (!sub?.currentPeriodEnd) return false;
    await tx.billingCycle.create({
      data: {
        subscriptionId,
        amountDueXof: sub.plan.priceXof,
        dueAt: sub.currentPeriodEnd,
      },
    });
    return true;
  }

  waiting() {
    return this.prisma.billingCycle.findMany({
      where: { status: { in: [...WAITING] } },
      select: { id: true, subscription: { select: { circleId: true } } },
    });
  }

  async remindedIn(tx: Prisma.TransactionClient, id: string, days: number) {
    await tx.billingCycle.update({
      where: { id },
      data: { lastReminderDays: days },
    });
  }

  async holderCalledIn(
    tx: Prisma.TransactionClient,
    cycle: { id: string; subscriptionId: string },
    deadline: Date,
    period: { start: Date; end: Date },
  ) {
    await tx.billingCycle.update({
      where: { id: cycle.id },
      data: { status: 'HOLDER_CALLED', holderDeadlineAt: deadline },
    });
    await tx.subscription.update({
      where: { id: cycle.subscriptionId },
      data: {
        status: 'HOLDER_CALLED',
        currentPeriodStart: period.start,
        currentPeriodEnd: period.end,
      },
    });
  }

  async defaultedIn(
    tx: Prisma.TransactionClient,
    cycle: { id: string; subscriptionId: string },
    now: Date,
  ) {
    await tx.billingCycle.update({
      where: { id: cycle.id },
      data: { status: 'DEFAULTED', settledAt: now },
    });
    await tx.subscription.update({
      where: { id: cycle.subscriptionId },
      data: { status: 'SUSPENDED', currentPeriodEnd: now },
    });
  }
}
