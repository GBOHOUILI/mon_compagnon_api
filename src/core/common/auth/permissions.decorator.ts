import { applyDecorators, SetMetadata } from '@nestjs/common';
import {
  type AdminPermission,
  Role,
} from '../../../generated/prisma/client.js';
import { Roles } from './roles.decorator.js';

export const PERMISSIONS = 'permissions';
/** Admin route needing every listed permission (super admins have them all). */
export const RequirePermission = (...permissions: AdminPermission[]) =>
  applyDecorators(SetMetadata(PERMISSIONS, permissions), Roles(Role.ADMIN));
