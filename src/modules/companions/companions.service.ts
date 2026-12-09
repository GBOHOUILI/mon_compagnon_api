import { average, MIN_REVIEWS_SHOWN } from '../reviews/review.rules.js';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { userPhotoUrl } from '../../core/common/photo-url.js';
import { FieldCipher } from '../../core/crypto/field-cipher.js';
import { AuditService } from '../audit/audit.service.js';
import type {
  AvailabilitySlot,
  DocumentType,
} from '../../generated/prisma/client.js';
import {
  type CompanionWithDocs,
  CompanionsRepository,
} from './companions.repository.js';
import type { AvailabilityDto, SlotDto } from './dto/availability.dto.js';
import type {
  CompanionResponseDto,
  PublicCompanionDto,
} from './dto/companion-response.dto.js';
import type { UpsertCompanionDto } from './dto/upsert-companion.dto.js';

export const REQUIRED_DOCUMENTS: DocumentType[] = [
  'ID_CARD',
  'PROOF_OF_ADDRESS',
  'CRIMINAL_RECORD',
  'CV',
  'REFERENCE',
];

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};
const toHhmm = (min: number) =>
  `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** Shows the operator prefix and the last 4 digits only. */
export function maskPhone(phone: string): string {
  const last = phone.slice(-4);
  return `${phone.slice(0, 4)} ${phone.slice(4, 6)} •• •• ${last.slice(0, 2)} ${last.slice(2)}`;
}

@Injectable()
export class CompanionsService {
  constructor(
    private readonly companions: CompanionsRepository,
    private readonly cipher: FieldCipher,
    private readonly audit: AuditService,
  ) {}

  async upsert(
    userId: string,
    dto: UpsertCompanionDto,
  ): Promise<CompanionResponseDto> {
    const { momoNumber, ...plain } = dto;
    const profile = await this.companions.upsert(userId, {
      district: null,
      bio: null,
      momoOperator: null,
      ...plain,
      ...(momoNumber !== undefined && {
        momoNumberEnc: this.cipher.encrypt(momoNumber),
      }),
    });
    return this.toResponse(profile);
  }

  /** Their own choice, on record: the site shows their face and first name. */
  async setPublic(
    userId: string,
    visible: boolean,
  ): Promise<CompanionResponseDto> {
    await this.require(userId);
    const profile = await this.companions.setPublic(userId, visible);
    await this.audit.record({
      actorId: userId,
      action: 'companion.public_profile',
      entity: 'companion_profile',
      entityId: profile.id,
      metadata: { visible },
    });
    return this.toResponse(profile);
  }

  async me(userId: string): Promise<CompanionResponseDto> {
    return this.toResponse(await this.require(userId));
  }

  async setAvailability(userId: string, dto: AvailabilityDto) {
    const profile = await this.require(userId);
    const slots = dto.slots.map((s: SlotDto) => ({
      weekday: s.weekday,
      startMin: toMin(s.start),
      endMin: toMin(s.end),
    }));
    slots.sort((a, b) => a.weekday - b.weekday || a.startMin - b.startMin);
    slots.forEach((s, i) => {
      if (s.startMin >= s.endMin)
        throw new BadRequestException('A slot must end after it starts');
      const prev = slots[i - 1];
      if (prev && prev.weekday === s.weekday && prev.endMin > s.startMin)
        throw new BadRequestException('Slots overlap');
    });
    await this.companions.replaceAvailability(profile.id, slots);
    return this.availability(userId);
  }

  async availability(userId: string): Promise<SlotDto[]> {
    const profile = await this.require(userId);
    const rows = await this.companions.availability(profile.id);
    return rows.map((r) => ({
      weekday: r.weekday,
      start: toHhmm(r.startMin),
      end: toHhmm(r.endMin),
    }));
  }

  async findVerified(filter: { city?: string }): Promise<PublicCompanionDto[]> {
    const rows = await this.companions.findVerified(filter.city);
    const { reviews, done } = await this.companions.reviewStats(
      rows.map((c) => c.id),
    );
    const ratingsOf = (id: string) =>
      reviews.filter((r) => r.visit.companionId === id).map((r) => r.rating);
    return rows.map((c) => ({
      id: c.id,
      firstName: c.user.firstName,
      lastInitial: `${c.user.lastName.charAt(0).toUpperCase()}.`,
      city: c.city,
      district: c.district,
      languages: c.languages,
      bio: c.bio,
      photoUrl: userPhotoUrl(c.user),
      // A single review would make or break a newcomer: shown from a few.
      rating:
        ratingsOf(c.id).length >= MIN_REVIEWS_SHOWN
          ? average(ratingsOf(c.id))
          : null,
      reviewCount: ratingsOf(c.id).length,
      visitsDone: done.find((d) => d.companionId === c.id)?._count._all ?? 0,
    }));
  }

  async bookable(
    id: string,
  ): Promise<{ id: string; slots: AvailabilitySlot[] } | null> {
    const c = await this.companions.findBookable(id);
    return c && { id: c.id, slots: c.availability };
  }

  async require(userId: string): Promise<CompanionWithDocs> {
    const profile = await this.companions.findByUser(userId);
    if (!profile) throw new NotFoundException('Companion profile not found');
    return profile;
  }

  private toResponse(p: CompanionWithDocs): CompanionResponseDto {
    const present = new Set(
      p.documents.filter((d) => d.status !== 'REJECTED').map((d) => d.type),
    );
    return {
      id: p.id,
      city: p.city,
      district: p.district,
      languages: p.languages,
      bio: p.bio,
      momoNumber: p.momoNumberEnc
        ? maskPhone(this.cipher.decrypt(p.momoNumberEnc))
        : null,
      momoOperator: p.momoOperator,
      verificationStatus: p.verificationStatus,
      missingDocuments: REQUIRED_DOCUMENTS.filter((t) => !present.has(t)),
      publicProfile: p.publicProfile,
    };
  }
}
