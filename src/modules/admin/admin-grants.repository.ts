import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import type { AdminPermission } from '../../generated/prisma/client.js';

@Injectable()
export class AdminGrantsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string): Promise<AdminPermission[]> {
    const rows = await this.prisma.adminGrant.findMany({
      where: { userId },
      orderBy: { permission: 'asc' },
    });
    return rows.map((r) => r.permission);
  }

  async exists(userId: string, permission: AdminPermission): Promise<boolean> {
    return (
      (await this.prisma.adminGrant.count({ where: { userId, permission } })) >
      0
    );
  }

  async replace(
    userId: string,
    permissions: AdminPermission[],
    grantedBy: string,
  ): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.adminGrant.deleteMany({ where: { userId } }),
      this.prisma.adminGrant.createMany({
        data: permissions.map((permission) => ({
          userId,
          permission,
          grantedBy,
        })),
      }),
    ]);
  }
}
