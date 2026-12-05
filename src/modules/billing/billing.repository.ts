import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';

@Injectable()
export class BillingRepository {
  constructor(private readonly prisma: PrismaService) {}

  circle(circleId: string) {
    return this.prisma.careCircle.findUniqueOrThrow({
      where: { id: circleId },
      select: {
        id: true,
        shareMode: true,
        senior: {
          select: {
            id: true,
            userId: true,
            firstName: true,
            monthlySpendCapXof: true,
          },
        },
        holderId: true,
        members: {
          where: { status: 'ACTIVE' },
          select: {
            userId: true,
            role: true,
            fixedShareXof: true,
            user: { select: { firstName: true, phone: true } },
          },
        },
      },
    });
  }

  circleOfSenior(seniorId: string) {
    return this.prisma.careCircle.findUnique({
      where: { seniorId },
      select: { id: true },
    });
  }

  openCycle(circleId: string) {
    return this.prisma.billingCycle.findFirst({
      where: {
        subscription: { circleId },
        status: { in: ['OPEN', 'HOLDER_CALLED'] },
      },
    });
  }

  lastPayments(circleId: string, take: number) {
    return this.prisma.payment.findMany({
      where: { circleId, status: 'SUCCEEDED' },
      orderBy: { confirmedAt: 'desc' },
      take,
      select: {
        amountXof: true,
        provider: true,
        confirmedAt: true,
        payer: { select: { firstName: true } },
      },
    });
  }

  async paidByPayer(circleId: string, since: Date) {
    const rows = await this.prisma.payment.groupBy({
      by: ['payerId'],
      where: { circleId, status: 'SUCCEEDED', confirmedAt: { gte: since } },
      _sum: { amountXof: true },
    });
    return new Map(rows.map((r) => [r.payerId, r._sum.amountXof ?? 0]));
  }

  /** Succeeded this month, plus payments still open since `openSince`. */
  async committedSince(
    circleId: string,
    payerId: string,
    since: Date,
    openSince: Date,
  ) {
    const { _sum } = await this.prisma.payment.aggregate({
      where: {
        circleId,
        payerId,
        OR: [
          { status: 'SUCCEEDED', confirmedAt: { gte: since } },
          { status: 'PENDING', createdAt: { gte: openSince } },
        ],
      },
      _sum: { amountXof: true },
    });
    return _sum.amountXof ?? 0;
  }
}
