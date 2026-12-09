import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { FieldCipher } from '../../core/crypto/field-cipher.js';
import type {
  Medication,
  MedicationIntake,
} from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { CircleAccess } from './circle-access.service.js';
import type {
  CreateMedicationDto,
  IntakeResponseDto,
  MedicationResponseDto,
  UpdateMedicationDto,
} from './dto/medication.dto.js';
import { MedicationsRepository } from './medications.repository.js';

// A senior with an account runs their own treatment, as relatives do.
const EDITORS = {
  roles: ['HOLDER', 'MEMBER', 'SENIOR'] as ('HOLDER' | 'MEMBER' | 'SENIOR')[],
};
// A tick is the senior's own word: nobody else may say a dose was taken.
const TAKER = { roles: ['SENIOR'] as 'SENIOR'[] };
const DAY_MS = 86_400_000;

const toDay = (day: string) => new Date(`${day}T00:00:00Z`);
const intakeView = (i: MedicationIntake): IntakeResponseDto => ({
  medicationId: i.medicationId,
  day: i.day.toISOString().slice(0, 10),
  time: i.time,
  takenAt: i.takenAt,
});

@Injectable()
export class MedicationsService {
  constructor(
    private readonly meds: MedicationsRepository,
    private readonly access: CircleAccess,
    private readonly cipher: FieldCipher,
    private readonly audit: AuditService,
  ) {}

  async list(
    seniorId: string,
    userId: string,
  ): Promise<MedicationResponseDto[]> {
    await this.access.require(seniorId, userId);
    const rows = await this.meds.list(seniorId);
    await this.audit.record({
      actorId: userId,
      action: 'health.medications.read',
      entity: 'senior',
      entityId: seniorId,
    });
    return rows.map((m) => this.toResponse(m));
  }

  async create(
    seniorId: string,
    dto: CreateMedicationDto,
    userId: string,
  ): Promise<MedicationResponseDto> {
    await this.access.require(seniorId, userId, EDITORS);
    const med = await this.meds.create({
      seniorId,
      nameEnc: this.cipher.encrypt(dto.name),
      instructionsEnc: dto.instructions
        ? this.cipher.encrypt(dto.instructions)
        : null,
      times: [...dto.times].sort(),
    });
    return this.toResponse(med);
  }

  async update(
    seniorId: string,
    id: string,
    dto: UpdateMedicationDto,
    userId: string,
  ): Promise<MedicationResponseDto> {
    await this.access.require(seniorId, userId, EDITORS);
    const med = await this.meds.update(seniorId, id, {
      ...(dto.name !== undefined && { nameEnc: this.cipher.encrypt(dto.name) }),
      ...(dto.instructions !== undefined && {
        instructionsEnc: dto.instructions
          ? this.cipher.encrypt(dto.instructions)
          : null,
      }),
      ...(dto.times !== undefined && { times: [...dto.times].sort() }),
    });
    if (!med) throw new NotFoundException('Medication not found');
    return this.toResponse(med);
  }

  /** Stopping keeps the row: the history matters to the family and the doctor. */
  async stop(seniorId: string, id: string, userId: string): Promise<void> {
    await this.access.require(seniorId, userId, EDITORS);
    if (!(await this.meds.update(seniorId, id, { active: false })))
      throw new NotFoundException('Medication not found');
  }

  async intakes(
    seniorId: string,
    day: string,
    userId: string,
  ): Promise<IntakeResponseDto[]> {
    await this.access.require(seniorId, userId);
    const rows = await this.meds.intakes(seniorId, toDay(day));
    await this.audit.record({
      actorId: userId,
      action: 'health.intakes.read',
      entity: 'senior',
      entityId: seniorId,
    });
    return rows.map(intakeView);
  }

  async tick(
    seniorId: string,
    id: string,
    day: string,
    time: string,
    userId: string,
  ): Promise<IntakeResponseDto> {
    const med = await this.takeable(seniorId, id, day, userId);
    if (!med.active) throw new ConflictException('Medication is stopped');
    if (!med.times.includes(time))
      throw new BadRequestException('Not a time of this medication');
    return intakeView(await this.meds.tick(id, toDay(day), time));
  }

  async untick(
    seniorId: string,
    id: string,
    day: string,
    time: string,
    userId: string,
  ): Promise<void> {
    await this.takeable(seniorId, id, day, userId);
    await this.meds.untick(id, toDay(day), time);
  }

  /**
   * One day either side of the server's date: the senior's "today" is not
   * the server's around midnight, and older days are history, not a to-do.
   */
  private async takeable(
    seniorId: string,
    id: string,
    day: string,
    userId: string,
  ): Promise<Medication> {
    await this.access.require(seniorId, userId, TAKER);
    const date = toDay(day);
    const today = toDay(new Date().toISOString().slice(0, 10));
    if (
      date.toISOString().slice(0, 10) !== day ||
      Math.abs(date.getTime() - today.getTime()) > DAY_MS
    )
      throw new BadRequestException('Day must be today');
    const med = await this.meds.find(seniorId, id);
    if (!med) throw new NotFoundException('Medication not found');
    return med;
  }

  private toResponse(m: Medication): MedicationResponseDto {
    return {
      id: m.id,
      name: this.cipher.decrypt(m.nameEnc),
      instructions: m.instructionsEnc
        ? this.cipher.decrypt(m.instructionsEnc)
        : null,
      times: m.times,
      active: m.active,
    };
  }
}
