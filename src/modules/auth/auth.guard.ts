import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { ALLOW_WITHOUT_MFA } from '../../core/common/auth/allow-without-mfa.decorator.js';
import { PERMISSIONS } from '../../core/common/auth/permissions.decorator.js';
import { IS_PUBLIC } from '../../core/common/auth/public.decorator.js';
import { ROLES } from '../../core/common/auth/roles.decorator.js';
import type { AdminPermission, Role } from '../../generated/prisma/client.js';
import { AdminGrantsService } from '../admin/admin-grants.service.js';
import { ACCESS_COOKIE } from './auth.cookies.js';
import { AccessTokenService } from './tokens/access-token.service.js';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly accessTokens: AccessTokenService,
    private readonly grants: AdminGrantsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets))
      return true;

    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: unknown }>();
    const token: unknown = request.cookies?.[ACCESS_COOKIE];
    if (typeof token !== 'string' || token === '') {
      throw new UnauthorizedException('Not authenticated');
    }
    const claims = await this.accessTokens.verify(token).catch(() => {
      throw new UnauthorizedException('Invalid or expired session');
    });
    if (claims.status !== 'ACTIVE')
      throw new ForbiddenException('Account suspended');
    request.user = { id: claims.sub, role: claims.role };

    const isAdmin = claims.role === 'ADMIN' || claims.role === 'SUPER_ADMIN';
    if (
      isAdmin &&
      !claims.mfa &&
      !this.reflector.getAllAndOverride<boolean>(ALLOW_WITHOUT_MFA, targets)
    )
      throw new ForbiddenException('MFA required');

    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(
      ROLES,
      targets,
    );
    // A super admin is an admin with every permission.
    const effective: Role[] =
      claims.role === 'SUPER_ADMIN' ? ['SUPER_ADMIN', 'ADMIN'] : [claims.role];
    if (roles && !roles.some((role) => effective.includes(role)))
      throw new ForbiddenException('Forbidden');

    const permissions = this.reflector.getAllAndOverride<
      AdminPermission[] | undefined
    >(PERMISSIONS, targets);
    for (const permission of permissions ?? []) {
      if (!(await this.grants.has(claims.sub, claims.role, permission)))
        throw new ForbiddenException('Forbidden');
    }
    return true;
  }
}
