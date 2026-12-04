import { Injectable } from '@nestjs/common';
import type { AdminPermission, Role } from '../../generated/prisma/client.js';
import { AdminGrantsRepository } from './admin-grants.repository.js';

@Injectable()
export class AdminGrantsService {
  constructor(private readonly grants: AdminGrantsRepository) {}

  /** Read on every request rather than from the JWT, so a revocation applies at once. */
  async has(
    userId: string,
    role: Role,
    permission: AdminPermission,
  ): Promise<boolean> {
    if (role === 'SUPER_ADMIN') return true;
    if (role !== 'ADMIN') return false;
    return this.grants.exists(userId, permission);
  }

  list(userId: string): Promise<AdminPermission[]> {
    return this.grants.list(userId);
  }

  replace(
    userId: string,
    permissions: AdminPermission[],
    grantedBy: string,
  ): Promise<void> {
    return this.grants.replace(userId, [...new Set(permissions)], grantedBy);
  }
}
