import { Injectable } from '@nestjs/common';
import type { VisitStatus } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import {
  CUSTOMER_ROLES,
  type ListUsersQueryDto,
  type ListVisitsQueryDto,
} from './dto/overview.dto.js';
import { OverviewRepository } from './overview.repository.js';

const PAGE = 50;
const BENIN_OFFSET_MS = 3_600_000;
const UPCOMING: VisitStatus[] = ['PLANNED', 'CONFIRMED', 'IN_PROGRESS'];
const CANCELLED: VisitStatus[] = ['CANCELLED', 'NO_SHOW'];

/** One row more than a page is fetched to know whether another page exists. */
const page = <T extends { id: string }>(rows: T[]) => ({
  items: rows.slice(0, PAGE),
  nextCursor: rows.length > PAGE ? rows[PAGE - 1].id : null,
});

@Injectable()
export class OverviewService {
  constructor(
    private readonly overview: OverviewRepository,
    private readonly audit: AuditService,
  ) {}

  async users(query: ListUsersQueryDto, actorId: string) {
    const { cursor, ...filter } = query;
    const rows = await this.overview.users(filter, PAGE + 1, cursor);
    // The list shows phone numbers: who looked is kept.
    await this.audit.record({
      actorId,
      action: 'admin.users.read',
      entity: 'user',
    });
    return page(rows);
  }

  async visits(query: ListVisitsQueryDto) {
    const rows = await this.overview.visits(
      {
        status: query.status,
        from: query.from ? new Date(query.from) : undefined,
        to: query.to ? new Date(query.to) : undefined,
      },
      PAGE + 1,
      query.cursor,
    );
    return page(
      rows.map(({ companion, ...v }) => ({ ...v, companion: companion.user })),
    );
  }

  /** The month is Bénin's (UTC+1, no DST), not the server's. */
  async stats() {
    const local = new Date(Date.now() + BENIN_OFFSET_MS);
    const start = (month: number) =>
      new Date(Date.UTC(local.getUTCFullYear(), month, 1) - BENIN_OFFSET_MS);
    const s = await this.overview.stats(
      start(local.getUTCMonth()),
      start(local.getUTCMonth() + 1),
    );
    const visits = (statuses: VisitStatus[]) =>
      s.visits
        .filter((v) => statuses.includes(v.status))
        .reduce((n, v) => n + v._count, 0);
    return {
      users: Object.fromEntries(
        CUSTOMER_ROLES.map((role) => [
          role,
          s.byRole.find((r) => r.role === role)?._count ?? 0,
        ]),
      ),
      seniors: s.seniors,
      activeSubscriptions: s.activeSubscriptions,
      visitsThisMonth: {
        upcoming: visits(UPCOMING),
        done: visits(['DONE']),
        cancelled: visits(CANCELLED),
      },
      openAlerts: s.openAlerts,
      pendingVerifications: s.pendingVerifications,
    };
  }
}
