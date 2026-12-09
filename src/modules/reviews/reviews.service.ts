import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { FieldCipher } from '../../core/crypto/field-cipher.js';
import { AuditService } from '../audit/audit.service.js';
import { CircleAccess } from '../seniors/circle-access.service.js';
import type { HideReviewDto, ReviewDto } from './dto/review.dto.js';
import { average, reviewOpenUntil } from './review.rules.js';
import { ReviewsRepository } from './reviews.repository.js';

type Row = Awaited<ReturnType<ReviewsRepository['upsert']>>;

@Injectable()
export class ReviewsService {
  constructor(
    private readonly reviews: ReviewsRepository,
    private readonly access: CircleAccess,
    private readonly cipher: FieldCipher,
    private readonly audit: AuditService,
  ) {}

  async write(visitId: string, userId: string, dto: ReviewDto) {
    await this.openVisit(visitId, userId);
    const review = await this.reviews.upsert(
      visitId,
      userId,
      dto.rating,
      dto.comment ? this.cipher.encrypt(dto.comment) : null,
    );
    return this.view(review, userId);
  }

  async withdraw(visitId: string, userId: string): Promise<void> {
    await this.openVisit(visitId, userId);
    if (!(await this.reviews.remove(visitId, userId)))
      throw new NotFoundException('Review not found');
  }

  async forSenior(seniorId: string, userId: string) {
    await this.access.require(seniorId, userId);
    return (await this.reviews.forSenior(seniorId)).map((r) =>
      this.view(r, userId),
    );
  }

  async forCompanion(userId: string) {
    const rows = await this.reviews.forCompanion(userId);
    return {
      average: average(rows.map((r) => r.rating)),
      count: rows.length,
      items: rows.map((r) => ({
        rating: r.rating,
        comment: this.comment(r.commentEnc),
        visitDate: r.visit.scheduledStart,
        createdAt: r.createdAt,
      })),
    };
  }

  async forTeam(lowOnly: boolean, actorId: string) {
    const rows = await this.reviews.forTeam(lowOnly);
    // Comments may speak of a senior's health: every read is on record.
    await this.audit.record({
      actorId,
      action: 'admin.reviews.read',
      entity: 'visit_review',
      metadata: { lowOnly, count: rows.length },
    });
    return rows.map((r) => ({
      id: r.id,
      rating: r.rating,
      comment: this.comment(r.commentEnc),
      createdAt: r.createdAt,
      hiddenAt: r.hiddenAt,
      hiddenReason: r.hiddenReason,
      visitDate: r.visit.scheduledStart,
      author: r.author,
      senior: r.visit.senior,
      companion: {
        id: r.visit.companion.id,
        firstName: r.visit.companion.user.firstName,
        lastName: r.visit.companion.user.lastName,
      },
    }));
  }

  async hide(id: string, dto: HideReviewDto, actorId: string) {
    const review = await this.reviews.find(id);
    if (!review) throw new NotFoundException('Review not found');
    const at = new Date();
    if (
      review.hiddenAt ||
      !(await this.reviews.hide(id, actorId, dto.reason, at))
    )
      throw new ConflictException('Review already hidden');
    await this.audit.record({
      actorId,
      action: 'review.hidden',
      entity: 'visit_review',
      entityId: id,
      metadata: { reason: dto.reason },
    });
    return { hiddenAt: at };
  }

  /** The circle's done visit, still inside its review window. */
  private async openVisit(visitId: string, userId: string) {
    const visit = await this.reviews.visit(visitId);
    if (!visit) throw new NotFoundException('Visit not found');
    await this.access.require(visit.seniorId, userId);
    const until = reviewOpenUntil(visit);
    if (!until) throw new ConflictException('Visit is not done');
    if (until.getTime() < Date.now())
      throw new ConflictException('Review window closed');
  }

  private comment(enc: Uint8Array | null) {
    return enc ? this.cipher.decrypt(enc) : null;
  }

  private view(r: Row, userId: string) {
    return {
      id: r.id,
      visitId: r.visitId,
      rating: r.rating,
      comment: this.comment(r.commentEnc),
      mine: r.authorId === userId,
      author: { firstName: r.author.firstName, role: r.author.role },
      hidden: r.hiddenAt !== null,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    };
  }
}
