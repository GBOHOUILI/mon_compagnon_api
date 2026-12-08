import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import type { Prisma, SurveyResponse } from '../../generated/prisma/client.js';

@Injectable()
export class SurveysRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(data: Prisma.SurveyResponseCreateInput): Promise<SurveyResponse> {
    return this.prisma.surveyResponse.create({ data });
  }

  /** Newest first; the id breaks ties so paging skips nothing. */
  list(take: number, cursor?: string): Promise<SurveyResponse[]> {
    return this.prisma.surveyResponse.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
    });
  }

  async summary() {
    const [all, wantsToJoin] = await Promise.all([
      this.prisma.surveyResponse.aggregate({
        _count: true,
        _avg: { interest: true },
      }),
      this.prisma.surveyResponse.count({ where: { wantsToJoin: true } }),
    ]);
    return {
      total: all._count,
      averageInterest: all._avg.interest,
      wantsToJoin,
    };
  }
}
