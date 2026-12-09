import { seniorPhotoUrl } from '../../core/common/photo-url.js';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { FieldCipher } from '../../core/crypto/field-cipher.js';
import type {
  CircleRole,
  SeniorProfile,
} from '../../generated/prisma/client.js';
import { CircleAccess } from './circle-access.service.js';
import type { CreateOwnSeniorDto } from './dto/create-own-senior.dto.js';
import type { CreateSeniorDto } from './dto/create-senior.dto.js';
import type { SeniorResponseDto } from './dto/senior-response.dto.js';
import type { UpdateSeniorDto } from './dto/update-senior.dto.js';
import { SeniorsRepository } from './seniors.repository.js';

@Injectable()
export class SeniorsService {
  constructor(
    private readonly seniors: SeniorsRepository,
    private readonly access: CircleAccess,
    private readonly cipher: FieldCipher,
  ) {}

  async create(
    dto: CreateSeniorDto,
    holderId: string,
  ): Promise<SeniorResponseDto> {
    const senior = await this.seniors.createWithCircle(
      this.toColumns(dto) as CreateColumns,
      holderId,
    );
    return this.toResponse(senior, 'HOLDER', true);
  }

  /** A senior signing up alone holds the circle of their own record. */
  async createOwn(
    dto: CreateOwnSeniorDto,
    userId: string,
  ): Promise<SeniorResponseDto> {
    if (await this.seniors.hasOwnRecord(userId))
      throw new ConflictException('You already have a senior record');
    const senior = await this.seniors.createOwn(
      this.toColumns(dto) as Parameters<SeniorsRepository['createOwn']>[0],
      userId,
    );
    return this.toResponse(senior, 'SENIOR', true);
  }

  async list(userId: string): Promise<SeniorResponseDto[]> {
    const rows = await this.seniors.listForUser(userId);
    return rows.map(({ senior, role, holder }) =>
      this.toResponse(senior, role, holder),
    );
  }

  async get(id: string, userId: string): Promise<SeniorResponseDto> {
    const { role, holder } = await this.access.require(id, userId);
    return this.toResponse(await this.load(id), role, holder);
  }

  async update(
    id: string,
    dto: UpdateSeniorDto,
    userId: string,
  ): Promise<SeniorResponseDto> {
    const { role, holder } = await this.access.require(id, userId);
    // The senior keeps their own record; relatives other than the holder read it.
    if (role === 'MEMBER' && !holder)
      throw new ForbiddenException('Only the holder can do this');
    // The cap limits what the senior spends from the family's money.
    if (!holder && dto.monthlySpendCapXof !== undefined)
      throw new ForbiddenException('Only the holder sets the spending cap');
    const senior = await this.seniors.update(id, this.toColumns(dto));
    return this.toResponse(senior, role, holder);
  }

  private async load(id: string): Promise<SeniorProfile> {
    const senior = await this.seniors.findById(id);
    if (!senior) throw new NotFoundException('Senior not found');
    return senior;
  }

  /** Maps plain DTO fields to columns, encrypting the sensitive ones; absent fields stay absent. */
  private toColumns(dto: UpdateSeniorDto) {
    const { address, allergies, notes, ...plain } = dto;
    const enc = (v: string | undefined) =>
      v === undefined ? undefined : v === '' ? null : this.cipher.encrypt(v);
    return {
      ...plain,
      addressEnc: enc(address),
      allergiesEnc: enc(allergies),
      notesEnc: enc(notes),
    };
  }

  private toResponse(
    s: SeniorProfile,
    myRole: CircleRole,
    iAmHolder: boolean,
  ): SeniorResponseDto {
    const dec = (v: Uint8Array | null) => (v ? this.cipher.decrypt(v) : null);
    return {
      id: s.id,
      firstName: s.firstName,
      lastName: s.lastName,
      birthYear: s.birthYear,
      city: s.city,
      district: s.district,
      address: dec(s.addressEnc),
      language: s.language,
      interests: s.interests,
      allergies: dec(s.allergiesEnc),
      notes: dec(s.notesEnc),
      emergencyName: s.emergencyName,
      emergencyPhone: s.emergencyPhone,
      monthlySpendCapXof: s.monthlySpendCapXof,
      hasAccount: s.userId !== null,
      photoUrl: seniorPhotoUrl(s),
      myRole,
      iAmHolder,
    };
  }
}

type CreateColumns = Parameters<SeniorsRepository['createWithCircle']>[0];
