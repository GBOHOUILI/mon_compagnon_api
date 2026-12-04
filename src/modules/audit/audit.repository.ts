import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import type { AuditLog, Prisma } from '../../generated/prisma/client.js';

@Injectable()
export class AuditRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: Prisma.AuditLogCreateInput): Promise<void> {
    await this.prisma.auditLog.create({ data });
  }

  /** Newest first; `before` is the id of the last row of the previous page. */
  page(
    filter: { entity?: string; entityId?: string },
    before: bigint | undefined,
    take: number,
  ): Promise<AuditLog[]> {
    return this.prisma.auditLog.findMany({
      where: { ...filter, ...(before !== undefined && { id: { lt: before } }) },
      orderBy: { id: 'desc' },
      take,
    });
  }
}
