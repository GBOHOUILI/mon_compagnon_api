import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import type { Medication, Prisma } from '../../generated/prisma/client.js';

@Injectable()
export class MedicationsRepository {
  constructor(private readonly prisma: PrismaService) {}

  list(seniorId: string): Promise<Medication[]> {
    return this.prisma.medication.findMany({
      where: { seniorId },
      orderBy: [{ active: 'desc' }, { createdAt: 'asc' }],
    });
  }

  create(data: Prisma.MedicationUncheckedCreateInput): Promise<Medication> {
    return this.prisma.medication.create({ data });
  }

  /** Scoped by senior so an id from another circle matches nothing. */
  async update(
    seniorId: string,
    id: string,
    data: Prisma.MedicationUpdateInput,
  ): Promise<Medication | null> {
    const { count } = await this.prisma.medication.updateMany({
      where: { id, seniorId },
      data,
    });
    return count === 1
      ? this.prisma.medication.findUnique({ where: { id } })
      : null;
  }
}
