import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import type { WellbeingCheck } from '../../generated/prisma/client.js';

@Injectable()
export class WellbeingRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Newest first. */
  lastChecks(seniorId: string, n: number): Promise<WellbeingCheck[]> {
    return this.prisma.wellbeingCheck.findMany({
      where: { seniorId },
      orderBy: { createdAt: 'desc' },
      take: n,
    });
  }
}
