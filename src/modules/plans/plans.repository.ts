import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import type { Plan, Prisma } from '../../generated/prisma/client.js';

@Injectable()
export class PlansRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Plans on sale, without what the companion earns: that is the margin. */
  listActive() {
    return this.prisma.plan.findMany({
      where: { active: true },
      orderBy: { priceXof: 'asc' },
      select: {
        id: true,
        code: true,
        name: true,
        priceXof: true,
        visitsIncluded: true,
        visitMinutes: true,
        wellbeingHistory: true,
      },
    });
  }

  listAllWithUse() {
    return this.prisma.plan.findMany({
      orderBy: { priceXof: 'asc' },
      include: { _count: { select: { subscriptions: true } } },
    });
  }

  findActiveByCode(code: string): Promise<Plan | null> {
    return this.prisma.plan.findFirst({ where: { code, active: true } });
  }

  create(data: Prisma.PlanCreateInput): Promise<Plan> {
    return this.prisma.plan.create({ data });
  }

  findWithUse(id: string) {
    return this.prisma.plan.findUnique({
      where: { id },
      include: { _count: { select: { subscriptions: true } } },
    });
  }

  update(id: string, data: Prisma.PlanUpdateInput): Promise<Plan> {
    return this.prisma.plan.update({ where: { id }, data });
  }

  async delete(id: string): Promise<void> {
    await this.prisma.plan.delete({ where: { id } });
  }
}
