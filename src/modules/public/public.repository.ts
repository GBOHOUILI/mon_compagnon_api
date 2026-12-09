import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import { MAX_PUBLIC_COMPANIONS, MAX_TESTIMONIALS } from './public.rules.js';

const SHOWN = {
  publicProfile: true,
  verificationStatus: 'VERIFIED',
  user: { status: 'ACTIVE', deletedAt: null },
} as const;

/** Only what anyone on the internet may read. */
@Injectable()
export class PublicRepository {
  constructor(private readonly prisma: PrismaService) {}

  companions() {
    return this.prisma.companionProfile.findMany({
      where: SHOWN,
      select: {
        id: true,
        city: true,
        languages: true,
        bio: true,
        user: {
          select: { firstName: true, lastName: true, photoUpdatedAt: true },
        },
      },
      orderBy: { verifiedAt: 'asc' },
      take: MAX_PUBLIC_COMPANIONS,
    });
  }

  ratings(companionIds: string[]) {
    return this.prisma.visitReview.findMany({
      where: { hiddenAt: null, visit: { companionId: { in: companionIds } } },
      select: { rating: true, visit: { select: { companionId: true } } },
    });
  }

  async companionPhotoKey(id: string): Promise<string | null> {
    const c = await this.prisma.companionProfile.findFirst({
      where: { id, ...SHOWN },
      select: { user: { select: { photoKey: true } } },
    });
    return c?.user.photoKey ?? null;
  }

  testimonials() {
    return this.prisma.visitReview.findMany({
      where: {
        publishedAt: { not: null },
        publishConsent: true,
        hiddenAt: null,
        commentEnc: { not: null },
      },
      select: {
        id: true,
        rating: true,
        commentEnc: true,
        author: { select: { firstName: true, role: true } },
        visit: { select: { senior: { select: { city: true } } } },
      },
      orderBy: { publishedAt: 'desc' },
      take: MAX_TESTIMONIALS,
    });
  }

  async stats() {
    const [visitsDone, verifiedCompanions, cities] = await Promise.all([
      this.prisma.visit.count({ where: { status: 'DONE' } }),
      this.prisma.companionProfile.count({
        where: {
          verificationStatus: 'VERIFIED',
          user: { status: 'ACTIVE', deletedAt: null },
        },
      }),
      this.prisma.seniorProfile.findMany({
        where: { visits: { some: { status: 'DONE' } } },
        select: { city: true },
        distinct: ['city'],
      }),
    ]);
    return {
      visitsDone,
      verifiedCompanions,
      cities: cities.map((c) => c.city),
    };
  }
}
