import { Injectable, NotFoundException } from '@nestjs/common';
import { FieldCipher } from '../../core/crypto/field-cipher.js';
import type { Medication } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { CircleAccess } from './circle-access.service.js';
import type {
  CreateMedicationDto,
  MedicationResponseDto,
  UpdateMedicationDto,
} from './dto/medication.dto.js';
import { MedicationsRepository } from './medications.repository.js';

// The senior reads their list; only relatives change it.
const EDITORS = { roles: ['HOLDER', 'MEMBER'] as ('HOLDER' | 'MEMBER')[] };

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
