import { userPhotoUrl } from '../../core/common/photo-url.js';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  FILE_STORAGE,
  type FileStorage,
} from '../../core/storage/file-storage.js';
import type { VerificationStatus } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { REQUIRED_DOCUMENTS } from './companions.service.js';
import type {
  CompanionDecisionDto,
  DocumentDecisionDto,
  QueueItemDto,
} from './dto/review.dto.js';
import type { DocumentResponseDto } from './dto/upload-document.dto.js';
import { VerificationRepository } from './verification.repository.js';

// Allowed source status for each decision on a companion.
const FROM: Record<CompanionDecisionDto['decision'], VerificationStatus> = {
  VERIFY: 'PENDING',
  REJECT: 'PENDING',
  SUSPEND: 'VERIFIED',
};
const TO: Record<CompanionDecisionDto['decision'], VerificationStatus> = {
  VERIFY: 'VERIFIED',
  REJECT: 'REJECTED',
  SUSPEND: 'SUSPENDED',
};

@Injectable()
export class VerificationService {
  constructor(
    private readonly repo: VerificationRepository,
    private readonly audit: AuditService,
    @Inject(FILE_STORAGE) private readonly storage: FileStorage,
  ) {}

  async queue(status: VerificationStatus = 'PENDING'): Promise<QueueItemDto[]> {
    const rows = await this.repo.queue(status);
    return rows.map((p) => ({
      companionId: p.id,
      firstName: p.user.firstName,
      lastName: p.user.lastName,
      photoUrl: userPhotoUrl(p.user),
      city: p.city,
      status: p.verificationStatus,
      submittedAt: p.updatedAt,
      documents: p.documents,
    }));
  }

  async readFile(
    companionId: string,
    docId: string,
    reviewerId: string,
  ): Promise<{ data: Buffer; contentType: string }> {
    const doc = await this.repo.findDocument(companionId, docId);
    if (!doc) throw new NotFoundException('Document not found');
    const data = await this.storage.get(doc.storageKey);
    await this.audit.record({
      actorId: reviewerId,
      action: 'verification.document.read',
      entity: 'verification_document',
      entityId: doc.id,
      metadata: { companionId, type: doc.type },
    });
    return { data, contentType: doc.contentType };
  }

  async decideDocument(
    companionId: string,
    docId: string,
    dto: DocumentDecisionDto,
    reviewerId: string,
  ): Promise<DocumentResponseDto> {
    if (dto.decision === 'REJECT' && !dto.reason)
      throw new BadRequestException('A reason is required to reject');
    const doc = await this.repo.findDocument(companionId, docId);
    if (!doc) throw new NotFoundException('Document not found');
    const updated = await this.repo.decideDocument(
      doc.id,
      dto.decision === 'ACCEPT' ? 'ACCEPTED' : 'REJECTED',
      reviewerId,
      dto.decision === 'REJECT' ? (dto.reason ?? null) : null,
      new Date(),
    );
    await this.audit.record({
      actorId: reviewerId,
      action: `verification.document.${dto.decision.toLowerCase()}`,
      entity: 'verification_document',
      entityId: doc.id,
      metadata: { companionId, type: doc.type, reason: dto.reason },
    });
    return {
      id: updated.id,
      type: updated.type,
      status: updated.status,
      rejectReason: updated.rejectReason,
      createdAt: updated.createdAt,
    };
  }

  async decideCompanion(
    companionId: string,
    dto: CompanionDecisionDto,
    reviewerId: string,
  ): Promise<{ status: VerificationStatus }> {
    if (dto.decision !== 'VERIFY' && !dto.reason)
      throw new BadRequestException(
        'A reason is required to reject or suspend',
      );
    const profile = await this.repo.findProfile(companionId);
    if (!profile) throw new NotFoundException('Companion not found');
    const from = FROM[dto.decision];
    if (profile.verificationStatus !== from)
      throw new ConflictException(
        `Cannot ${dto.decision.toLowerCase()} a ${profile.verificationStatus.toLowerCase()} companion`,
      );
    if (dto.decision === 'VERIFY') {
      const accepted = new Set(
        profile.documents
          .filter((d) => d.status === 'ACCEPTED')
          .map((d) => d.type),
      );
      if (!REQUIRED_DOCUMENTS.every((t) => accepted.has(t)))
        throw new ConflictException('All required documents must be accepted');
      // Families must recognise at the door who they let in.
      if (!profile.user.photoKey)
        throw new ConflictException('A profile photo is required');
    }
    const now = new Date();
    const moved = await this.repo.transition(
      companionId,
      from,
      TO[dto.decision],
      dto.decision === 'VERIFY'
        ? { verifiedAt: now, verifiedBy: reviewerId, rejectReason: null }
        : { rejectReason: dto.reason },
      dto.decision === 'SUSPEND'
        ? { userId: profile.userId, at: now }
        : undefined,
    );
    if (!moved)
      throw new ConflictException('The companion changed status meanwhile');
    await this.audit.record({
      actorId: reviewerId,
      action: `companion.verification.${dto.decision.toLowerCase()}`,
      entity: 'companion',
      entityId: companionId,
      metadata: { reason: dto.reason },
    });
    return { status: TO[dto.decision] };
  }
}
