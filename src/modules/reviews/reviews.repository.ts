import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import { LOW_RATING } from './review.rules.js';

const AUTHOR = {
  author: { select: { id: true, firstName: true, role: true } },
} as const;

@Injectable()
export class ReviewsRepository {
  constructor(private readonly prisma: PrismaService) {}

  visit(id: string) {
    return this.prisma.visit.findFirst({
      where: { id, senior: { deletedAt: null } },
      select: {
        id: true,
        seniorId: true,
        status: true,
        scheduledEnd: true,
        checkOutAt: true,
      },
    });
  }

  upsert(
    visitId: string,
    authorId: string,
    rating: number,
    commentEnc: Uint8Array<ArrayBuffer> | null,
  ) {
    return this.prisma.visitReview.upsert({
      where: { visitId_authorId: { visitId, authorId } },
      create: { visitId, authorId, rating, commentEnc },
      update: { rating, commentEnc },
      include: AUTHOR,
    });
  }

  async remove(visitId: string, authorId: string): Promise<boolean> {
    const { count } = await this.prisma.visitReview.deleteMany({
      where: { visitId, authorId },
    });
    return count > 0;
  }

  forSenior(seniorId: string) {
    return this.prisma.visitReview.findMany({
      where: { visit: { seniorId } },
      include: AUTHOR,
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
    });
  }

  /** What the companion may read: no author, nothing hidden. */
  forCompanion(userId: string) {
    return this.prisma.visitReview.findMany({
      where: { hiddenAt: null, visit: { companion: { userId } } },
      select: {
        rating: true,
        commentEnc: true,
        createdAt: true,
        visit: { select: { scheduledStart: true } },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
  }

  forTeam(lowOnly: boolean) {
    return this.prisma.visitReview.findMany({
      where: lowOnly ? { rating: { lte: LOW_RATING } } : {},
      include: {
        author: { select: { firstName: true, lastName: true, role: true } },
        visit: {
          select: {
            scheduledStart: true,
            senior: { select: { firstName: true, lastName: true } },
            companion: {
              select: {
                id: true,
                user: { select: { firstName: true, lastName: true } },
              },
            },
          },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 100,
    });
  }

  find(id: string) {
    return this.prisma.visitReview.findUnique({
      where: { id },
      select: { id: true, hiddenAt: true },
    });
  }

  /** False when another request hid it first. */
  async hide(id: string, by: string, reason: string, at: Date) {
    const { count } = await this.prisma.visitReview.updateMany({
      where: { id, hiddenAt: null },
      data: { hiddenAt: at, hiddenBy: by, hiddenReason: reason },
    });
    return count > 0;
  }
}
