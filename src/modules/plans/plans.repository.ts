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

  listAll(): Promise<Plan[]> {
    return this.prisma.plan.findMany({ orderBy: { priceXof: 'asc' } });
  }

  findActiveByCode(code: string): Promise<Plan | null> {
    return this.prisma.plan.findFirst({ where: { code, active: true } });
  }

  create(data: Prisma.PlanCreateInput): Promise<Plan> {
    return this.prisma.plan.create({ data });
  }

  async setActive(id: string, active: boolean): Promise<Plan | null> {
    const { count } = await this.prisma.plan.updateMany({
      where: { id },
      data: { active },
    });
    return count ? this.prisma.plan.findUnique({ where: { id } }) : null;
  }
}
