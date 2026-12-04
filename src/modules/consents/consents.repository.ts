import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import type { Consent, ConsentType } from '../../generated/prisma/client.js';

@Injectable()
export class ConsentsRepository {
  constructor(private readonly prisma: PrismaService) {}

  active(subjectId: string, type?: ConsentType): Promise<Consent[]> {
    return this.prisma.consent.findMany({
      where: { subjectId, type, revokedAt: null },
      orderBy: { grantedAt: 'asc' },
    });
  }

  async grant(subjectId: string, type: ConsentType, grantedBy: string) {
    // Serialised per subject so two grants never leave two active rows.
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${subjectId + type}))`;
      const existing = await tx.consent.count({
        where: { subjectId, type, revokedAt: null },
      });
      if (!existing)
        await tx.consent.create({ data: { subjectId, type, grantedBy } });
    });
  }

  async revoke(subjectId: string, type: ConsentType, at: Date) {
    await this.prisma.consent.updateMany({
      where: { subjectId, type, revokedAt: null },
      data: { revokedAt: at },
    });
  }
}
