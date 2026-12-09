import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import type {
  AlertOrigin,
  AlertRule,
  AlertStatus,
  WellbeingAlert,
  WellbeingCheck,
} from '../../generated/prisma/client.js';

@Injectable()
export class WellbeingRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Newest first. */
  lastChecks(seniorId: string, n: number): Promise<WellbeingCheck[]> {
    return this.prisma.wellbeingCheck.findMany({
      where: { seniorId },
      orderBy: { createdAt: 'desc' },
      take: n,
    });
  }

  alertsForSenior(
    seniorId: string,
    rules: AlertRule[],
  ): Promise<WellbeingAlert[]> {
    return this.prisma.wellbeingAlert.findMany({
      where: { seniorId, rule: { in: rules } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  alerts(status?: AlertStatus): Promise<WellbeingAlert[]> {
    return this.prisma.wellbeingAlert.findMany({
      where: { status },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  /** Who the team calls: relatives, or the emergency contact if there are none. */
  async seniorNames(ids: string[]) {
    const rows = await this.prisma.seniorProfile.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        city: true,
        emergencyName: true,
        emergencyPhone: true,
        circle: {
          select: {
            members: {
              where: { status: 'ACTIVE', role: { not: 'SENIOR' } },
              select: { userId: true },
              take: 1,
            },
          },
        },
      },
    });
    return rows.map(({ circle, ...senior }) => ({
      ...senior,
      alone: !circle?.members.length,
    }));
  }

  /** The alert the circle already has open, so a second tap adds nothing. */
  openRaised(seniorId: string): Promise<WellbeingAlert | null> {
    return this.prisma.wellbeingAlert.findFirst({
      where: { seniorId, status: 'OPEN', origin: { not: 'VISIT' } },
    });
  }

  raise(
    seniorId: string,
    origin: AlertOrigin,
    raisedBy: string,
  ): Promise<WellbeingAlert> {
    return this.prisma.wellbeingAlert.create({
      data: { seniorId, rule: 'URGENT', origin, raisedBy },
    });
  }

  findAlert(id: string): Promise<WellbeingAlert | null> {
    return this.prisma.wellbeingAlert.findUnique({ where: { id } });
  }

  /** Moves an alert forward only (OPEN → ACKNOWLEDGED → RESOLVED). */
  async handle(
    id: string,
    from: AlertStatus[],
    to: AlertStatus,
    handledBy: string,
    resolutionNote?: string,
  ): Promise<WellbeingAlert | null> {
    const { count } = await this.prisma.wellbeingAlert.updateMany({
      where: { id, status: { in: from } },
      data: { status: to, handledBy, resolutionNote },
    });
    return count ? this.findAlert(id) : null;
  }
}
