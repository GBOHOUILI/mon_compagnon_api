import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import type { Payment, Prisma } from '../../generated/prisma/client.js';

@Injectable()
export class PaymentsRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(data: Prisma.PaymentUncheckedCreateInput): Promise<Payment> {
    return this.prisma.payment.create({ data });
  }

  findByKey(idempotencyKey: string): Promise<Payment | null> {
    return this.prisma.payment.findUnique({ where: { idempotencyKey } });
  }

  findById(id: string): Promise<Payment | null> {
    return this.prisma.payment.findUnique({ where: { id } });
  }

  transaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(fn);
  }

  /** Row lock: the browser and the webhook confirm one after the other. */
  async lockIn(
    tx: Prisma.TransactionClient,
    id: string,
  ): Promise<Payment | null> {
    await tx.$queryRaw`SELECT id FROM "billing"."payments" WHERE id = ${id}::uuid FOR UPDATE`;
    return tx.payment.findUnique({ where: { id } });
  }

  /** The last payments received, for finance. */
  lastSucceeded(take: number) {
    return this.prisma.payment.findMany({
      where: { status: 'SUCCEEDED' },
      orderBy: { confirmedAt: 'desc' },
      take,
      select: {
        id: true,
        amountXof: true,
        provider: true,
        confirmedAt: true,
        payer: { select: { firstName: true, lastName: true } },
        circle: {
          select: { senior: { select: { firstName: true, lastName: true } } },
        },
      },
    });
  }

  pendingWithRef(since: Date) {
    return this.prisma.payment.findMany({
      where: {
        status: 'PENDING',
        providerRef: { not: null },
        createdAt: { gte: since },
      },
      select: { id: true, providerRef: true },
    });
  }

  usedByAnother(
    tx: Prisma.TransactionClient,
    providerRef: string,
    id: string,
  ): Promise<Payment | null> {
    return tx.payment.findFirst({ where: { providerRef, id: { not: id } } });
  }

  updateIn(
    tx: Prisma.TransactionClient,
    id: string,
    data: Prisma.PaymentUpdateInput,
  ): Promise<Payment> {
    return tx.payment.update({ where: { id }, data });
  }
}
