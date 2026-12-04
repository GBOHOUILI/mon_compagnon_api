import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as argon2 from 'argon2';
import type { AuthUser } from '../../core/common/auth/current-user.decorator.js';
import type {
  AdminPermission,
  User,
  UserStatus,
} from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { UsersService } from '../users/users.service.js';
import { AdminGrantsService } from './admin-grants.service.js';
import { AdminResponseDto } from './dto/admin-response.dto.js';
import type { CreateAdminDto } from './dto/create-admin.dto.js';

const isAdmin = (user: Pick<User, 'role'>) =>
  user.role === 'ADMIN' || user.role === 'SUPER_ADMIN';

@Injectable()
export class AdminService {
  constructor(
    private readonly users: UsersService,
    private readonly grants: AdminGrantsService,
    private readonly audit: AuditService,
  ) {}

  async createAdmin(
    dto: CreateAdminDto,
    actorId: string,
    ip?: string,
  ): Promise<AdminResponseDto> {
    const { password, permissions, ...profile } = dto;
    const user = await this.users.create({
      ...profile,
      role: 'ADMIN',
      passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
    });
    await this.grants.replace(user.id, permissions, actorId);
    await this.audit.record({
      actorId,
      action: 'admin.create',
      entity: 'user',
      entityId: user.id,
      ip,
      metadata: { permissions },
    });
    return AdminResponseDto.fromAdmin(user, await this.grants.list(user.id));
  }

  async listAdmins(): Promise<AdminResponseDto[]> {
    const admins = await this.users.listAdmins();
    return Promise.all(
      admins.map(async (user) =>
        AdminResponseDto.fromAdmin(user, await this.grants.list(user.id)),
      ),
    );
  }

  async replacePermissions(
    id: string,
    permissions: AdminPermission[],
    actorId: string,
    ip?: string,
  ): Promise<void> {
    const target = await this.users.findById(id);
    if (!target || target.role !== 'ADMIN')
      throw new NotFoundException('Admin not found');
    await this.grants.replace(id, permissions, actorId);
    await this.audit.record({
      actorId,
      action: 'admin.permissions.replace',
      entity: 'user',
      entityId: id,
      ip,
      metadata: { permissions },
    });
  }

  async setStatus(
    id: string,
    status: UserStatus,
    actor: AuthUser,
    ip?: string,
  ): Promise<void> {
    const target = await this.users.findById(id);
    if (!target) throw new NotFoundException('User not found');
    // SUPPORT handles customers; back-office accounts stay with the super admin.
    if (isAdmin(target) && actor.role !== 'SUPER_ADMIN')
      throw new ForbiddenException(
        'Only a super admin can change an admin account',
      );
    if (
      target.role === 'SUPER_ADMIN' &&
      target.status === 'ACTIVE' &&
      status === 'SUSPENDED' &&
      (await this.users.countActiveSuperAdmins()) <= 1
    )
      throw new ConflictException('Cannot suspend the last super admin');
    await this.users.setStatus(id, status);
    await this.audit.record({
      actorId: actor.id,
      action: 'user.status.change',
      entity: 'user',
      entityId: id,
      ip,
      metadata: { status },
    });
  }
}
