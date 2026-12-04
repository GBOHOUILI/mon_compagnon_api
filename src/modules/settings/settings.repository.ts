import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import type { PlatformSetting } from '../../generated/prisma/client.js';

@Injectable()
export class SettingsRepository {
  constructor(private readonly prisma: PrismaService) {}

  all(): Promise<PlatformSetting[]> {
    return this.prisma.platformSetting.findMany();
  }

  find(key: string): Promise<PlatformSetting | null> {
    return this.prisma.platformSetting.findUnique({ where: { key } });
  }

  async save(values: Record<string, number>, updatedBy: string): Promise<void> {
    await this.prisma.$transaction(
      Object.entries(values).map(([key, value]) =>
        this.prisma.platformSetting.upsert({
          where: { key },
          create: { key, value, updatedBy },
          update: { value, updatedBy },
        }),
      ),
    );
  }
}
