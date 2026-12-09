import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';

const withDocs = {
  documents: { select: { type: true, status: true } },
} as const;

export type CompanionWithDocs = Prisma.CompanionProfileGetPayload<{
  include: typeof withDocs;
}>;

@Injectable()
export class CompanionsRepository {
  constructor(private readonly prisma: PrismaService) {}

  findByUser(userId: string): Promise<CompanionWithDocs | null> {
    return this.prisma.companionProfile.findUnique({
      where: { userId },
      include: withDocs,
    });
  }

  setPublic(userId: string, visible: boolean): Promise<CompanionWithDocs> {
    return this.prisma.companionProfile.update({
      where: { userId },
      data: { publicProfile: visible },
      include: withDocs,
    });
  }

  upsert(
    userId: string,
    data: Omit<Prisma.CompanionProfileUncheckedCreateInput, 'userId'>,
  ): Promise<CompanionWithDocs> {
    return this.prisma.companionProfile.upsert({
      where: { userId },
      create: { ...data, userId },
      update: data,
      include: withDocs,
    });
  }

  replaceAvailability(
    companionId: string,
    slots: { weekday: number; startMin: number; endMin: number }[],
  ) {
    return this.prisma.$transaction([
      this.prisma.availabilitySlot.deleteMany({ where: { companionId } }),
      this.prisma.availabilitySlot.createMany({
        data: slots.map((s) => ({ ...s, companionId })),
      }),
    ]);
  }

  availability(companionId: string) {
    return this.prisma.availabilitySlot.findMany({
      where: { companionId },
      orderBy: [{ weekday: 'asc' }, { startMin: 'asc' }],
    });
  }

  /** Ratings left visible by the team and done visits, per companion. */
  async reviewStats(ids: string[]) {
    const [reviews, done] = await Promise.all([
      this.prisma.visitReview.findMany({
        where: { hiddenAt: null, visit: { companionId: { in: ids } } },
        select: { rating: true, visit: { select: { companionId: true } } },
      }),
      this.prisma.visit.groupBy({
        by: ['companionId'],
        where: { companionId: { in: ids }, status: 'DONE' },
        _count: { _all: true },
      }),
    ]);
    return { reviews, done };
  }

  findVerified(city?: string) {
    return this.prisma.companionProfile.findMany({
      where: {
        verificationStatus: 'VERIFIED',
        user: { status: 'ACTIVE', deletedAt: null },
        ...(city ? { city: { equals: city, mode: 'insensitive' } } : {}),
      },
      include: {
        user: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            photoUpdatedAt: true,
          },
        },
      },
      orderBy: { verifiedAt: 'asc' },
    });
  }

  /** A verified, active companion with the slots a visit must fit in. */
  findBookable(id: string) {
    return this.prisma.companionProfile.findFirst({
      where: {
        id,
        verificationStatus: 'VERIFIED',
        user: { status: 'ACTIVE', deletedAt: null },
      },
      include: { availability: true },
    });
  }
}
