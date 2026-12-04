import {
  Body,
  Controller,
  HttpCode,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { AllowWithoutMfa } from '../../../core/common/auth/allow-without-mfa.decorator.js';
import {
  type AuthUser,
  CurrentUser,
} from '../../../core/common/auth/current-user.decorator.js';
import { Public } from '../../../core/common/auth/public.decorator.js';
import { Roles } from '../../../core/common/auth/roles.decorator.js';
import type { Env } from '../../../core/config/env.js';
import { Role } from '../../../generated/prisma/client.js';
import { AuditService } from '../../audit/audit.service.js';
import { UserResponseDto } from '../../users/dto/user-response.dto.js';
import {
  clearMfaCookie,
  MFA_COOKIE,
  REFRESH_COOKIE,
  setSessionCookies,
} from '../auth.cookies.js';
import { AuthService } from '../auth.service.js';
import { AccessTokenService } from '../tokens/access-token.service.js';
import { MfaCodeDto } from './dto/mfa-code.dto.js';
import { MfaService } from './mfa.service.js';

const STRICT = { default: { limit: 5, ttl: 60_000 } };

@ApiTags('auth')
@Controller('auth/mfa')
export class MfaController {
  constructor(
    private readonly mfa: MfaService,
    private readonly auth: AuthService,
    private readonly accessTokens: AccessTokenService,
    private readonly config: ConfigService<Env, true>,
    private readonly audit: AuditService,
  ) {}

  @AllowWithoutMfa()
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  @Post('setup')
  setup(@CurrentUser() current: AuthUser) {
    return this.mfa.setup(current.id);
  }

  /** Turns TOTP on and replaces the unverified session with a verified one. */
  @AllowWithoutMfa()
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  @Throttle(STRICT)
  @Post('enable')
  @HttpCode(200)
  async enable(
    @CurrentUser() current: AuthUser,
    @Body() dto: MfaCodeDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const user = await this.mfa.enable(current.id, dto.code);
    await this.audit.record({
      actorId: user.id,
      action: 'auth.mfa.enable',
      entity: 'user',
      entityId: user.id,
      ip: req.ip,
    });
    const old: unknown = req.cookies?.[REFRESH_COOKIE];
    await this.auth.logout(typeof old === 'string' ? old : undefined);
    const session = await this.auth.openVerifiedSession(
      user,
      false,
      req.get('user-agent'),
    );
    setSessionCookies(res, session, this.config);
    return UserResponseDto.from(user);
  }

  @Public()
  @Throttle(STRICT)
  @Post('verify')
  @HttpCode(200)
  async verify(
    @Body() dto: MfaCodeDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const raw: unknown = req.cookies?.[MFA_COOKIE];
    if (typeof raw !== 'string' || raw === '')
      throw new UnauthorizedException('No MFA challenge');
    const challenge = await this.accessTokens
      .verifyMfaChallenge(raw)
      .catch(() => {
        throw new UnauthorizedException('MFA challenge expired');
      });
    const user = await this.mfa.verify(challenge.sub, dto.code);
    const session = await this.auth.openVerifiedSession(
      user,
      challenge.remember,
      req.get('user-agent'),
    );
    clearMfaCookie(res, this.config);
    setSessionCookies(res, session, this.config);
    return UserResponseDto.from(user);
  }
}
