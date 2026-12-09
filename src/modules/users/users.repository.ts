import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import type {
  Prisma,
  User,
  UserStatus,
} from '../../generated/prisma/client.js';

@Injectable()
export class UsersRepository {
  constructor(private readonly prisma: PrismaService) {}

  findById(id: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { id } });
  }

  seniorPhotoOf(userId: string) {
    return this.prisma.seniorProfile.findFirst({
      where: { userId, deletedAt: null },
      select: { id: true, photoUpdatedAt: true },
    });
  }

  findByEmail(email: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { email } });
  }

  findByPhone(phone: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { phone } });
  }

  create(data: Prisma.UserCreateInput): Promise<User> {
    return this.prisma.user.create({ data });
  }

  upsertByPhone(data: Prisma.UserCreateInput): Promise<User> {
    return this.prisma.user.upsert({
      where: { phone: data.phone },
      update: {},
      create: data,
    });
  }

  async update(id: string, data: Prisma.UserUpdateInput): Promise<User> {
    return this.prisma.user.update({ where: { id }, data });
  }

  /** Atomic: false if this TOTP step (or a later one) was already used. */
  async recordTotpStep(id: string, step: number): Promise<boolean> {
    const { count } = await this.prisma.user.updateMany({
      where: {
        id,
        OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }],
      },
      data: { totpLastStep: step, totpFailedCount: 0 },
    });
    return count === 1;
  }

  /** Counts a wrong TOTP code; the `max`-th one locks TOTP until `lockedUntil`. */
  async recordTotpFailure(
    id: string,
    max: number,
    lockedUntil: Date,
  ): Promise<void> {
    const { totpFailedCount } = await this.prisma.user.update({
      where: { id },
      data: { totpFailedCount: { increment: 1 } },
      select: { totpFailedCount: true },
    });
    if (totpFailedCount >= max)
      await this.prisma.user.update({
        where: { id },
        data: { totpFailedCount: 0, totpLockedUntil: lockedUntil },
      });
  }

  listAdmins(): Promise<User[]> {
    return this.prisma.user.findMany({
      where: { role: { in: ['ADMIN', 'SUPER_ADMIN'] }, deletedAt: null },
      orderBy: { createdAt: 'asc' },
    });
  }

  countActiveSuperAdmins(): Promise<number> {
    return this.prisma.user.count({
      where: { role: 'SUPER_ADMIN', status: 'ACTIVE', deletedAt: null },
    });
  }

  /** A suspension also ends every open session of the user. */
  async setStatus(id: string, status: UserStatus, at: Date): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id }, data: { status } }),
      ...(status === 'SUSPENDED'
        ? [
            this.prisma.refreshToken.updateMany({
              where: { userId: id, revokedAt: null },
              data: { revokedAt: at },
            }),
          ]
        : []),
    ]);
  }
}
