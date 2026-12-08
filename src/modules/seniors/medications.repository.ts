import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import type {
  Medication,
  MedicationIntake,
  Prisma,
} from '../../generated/prisma/client.js';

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

  find(seniorId: string, id: string): Promise<Medication | null> {
    return this.prisma.medication.findFirst({ where: { id, seniorId } });
  }

  /** Ticking twice keeps the first time. */
  tick(
    medicationId: string,
    day: Date,
    time: string,
  ): Promise<MedicationIntake> {
    return this.prisma.medicationIntake.upsert({
      where: { medicationId_day_time: { medicationId, day, time } },
      create: { medicationId, day, time },
      update: {},
    });
  }

  async untick(medicationId: string, day: Date, time: string): Promise<void> {
    await this.prisma.medicationIntake.deleteMany({
      where: { medicationId, day, time },
    });
  }

  intakes(seniorId: string, day: Date): Promise<MedicationIntake[]> {
    return this.prisma.medicationIntake.findMany({
      where: { day, medication: { seniorId } },
      orderBy: [{ time: 'asc' }, { takenAt: 'asc' }],
    });
  }
}
