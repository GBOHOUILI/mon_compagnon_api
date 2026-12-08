import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import type {
  Prisma,
  Role,
  UserStatus,
  VisitStatus,
} from '../../generated/prisma/client.js';
import { CUSTOMER_ROLES } from './dto/overview.dto.js';

/** Read-only views across domains, for the back office only. */
@Injectable()
export class OverviewRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** `take` rows after the cursor; the id breaks ties so no row is skipped. */
  users(
    filter: { role?: Role; status?: UserStatus; q?: string },
    take: number,
    cursor?: string,
  ) {
    const q = filter.q?.trim();
    return this.prisma.user.findMany({
      where: {
        deletedAt: null,
        role: filter.role ?? { in: [...CUSTOMER_ROLES] },
        status: filter.status,
        ...(q && {
          OR: [
            { firstName: { contains: q, mode: 'insensitive' } },
            { lastName: { contains: q, mode: 'insensitive' } },
            { phone: { contains: q } },
          ],
        }),
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        phone: true,
        role: true,
        status: true,
        createdAt: true,
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
    });
  }

  visits(
    filter: { status?: VisitStatus; from?: Date; to?: Date },
    take: number,
    cursor?: string,
  ) {
    return this.prisma.visit.findMany({
      where: {
        status: filter.status,
        scheduledStart: { gte: filter.from, lt: filter.to },
      },
      select: {
        id: true,
        status: true,
        kind: true,
        scheduledStart: true,
        scheduledEnd: true,
        senior: { select: { firstName: true, lastName: true, city: true } },
        companion: {
          select: { user: { select: { firstName: true, lastName: true } } },
        },
      },
      orderBy: [{ scheduledStart: 'desc' }, { id: 'desc' }],
      take,
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
    });
  }

  async stats(monthStart: Date, monthEnd: Date) {
    const inMonth: Prisma.VisitWhereInput = {
      scheduledStart: { gte: monthStart, lt: monthEnd },
    };
    const [
      byRole,
      seniors,
      activeSubscriptions,
      visits,
      openAlerts,
      pendingVerifications,
    ] = await Promise.all([
      this.prisma.user.groupBy({
        by: ['role'],
        where: { deletedAt: null, role: { in: [...CUSTOMER_ROLES] } },
        _count: true,
      }),
      this.prisma.seniorProfile.count({ where: { deletedAt: null } }),
      this.prisma.subscription.count({ where: { status: 'ACTIVE' } }),
      this.prisma.visit.groupBy({
        by: ['status'],
        where: inMonth,
        _count: true,
      }),
      this.prisma.wellbeingAlert.count({
        where: { status: { not: 'RESOLVED' } },
      }),
      this.prisma.companionProfile.count({
        where: { verificationStatus: 'PENDING' },
      }),
    ]);
    return {
      byRole,
      seniors,
      activeSubscriptions,
      visits,
      openAlerts,
      pendingVerifications,
    };
  }
}
