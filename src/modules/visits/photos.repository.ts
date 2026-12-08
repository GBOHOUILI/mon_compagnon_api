import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import type { VisitPhoto } from '../../generated/prisma/client.js';

export interface NewPhoto {
  visitId: string;
  storageKey: string;
  contentType: string;
  sizeBytes: number;
}

@Injectable()
export class PhotosRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Null when the visit already holds `max` photos. Serialised per visit so
   * two uploads cannot both take the last place.
   */
  add(data: NewPhoto, max: number): Promise<VisitPhoto | null> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'visit-photos:' + data.visitId}))`;
      const count = await tx.visitPhoto.count({
        where: { visitId: data.visitId },
      });
      return count >= max ? null : tx.visitPhoto.create({ data });
    });
  }

  find(visitId: string, id: string): Promise<VisitPhoto | null> {
    return this.prisma.visitPhoto.findFirst({ where: { id, visitId } });
  }

  /** Oldest first. */
  list(visitIds: string[]) {
    return this.prisma.visitPhoto.findMany({
      where: { visitId: { in: visitIds } },
      select: { id: true, visitId: true, createdAt: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  async remove(id: string): Promise<void> {
    await this.prisma.visitPhoto.deleteMany({ where: { id } });
  }

  /** Deletes every photo row of the senior's visits; returns their files. */
  removeForSenior(seniorId: string): Promise<string[]> {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.visitPhoto.findMany({
        where: { visit: { seniorId } },
        select: { id: true, storageKey: true },
      });
      await tx.visitPhoto.deleteMany({
        where: { id: { in: rows.map((r) => r.id) } },
      });
      return rows.map((r) => r.storageKey);
    });
  }
}
