import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  type AuthUser,
  CurrentUser,
} from '../../core/common/auth/current-user.decorator.js';
import { Public } from '../../core/common/auth/public.decorator.js';
import { RequirePermission } from '../../core/common/auth/permissions.decorator.js';
import { Roles } from '../../core/common/auth/roles.decorator.js';
import { AdminPermission, Role } from '../../generated/prisma/client.js';
import { UsersService } from '../users/users.service.js';
import {
  CreateCampaignCodeDto,
  CreateProgramDto,
  SetActiveDto,
} from './dto/referral.dto.js';
import { ReferralsService } from './referrals.service.js';

@ApiTags('referrals')
@Controller()
export class ReferralsController {
  constructor(
    private readonly referrals: ReferralsService,
    private readonly users: UsersService,
  ) {}

  @Roles(Role.FAMILY, Role.SENIOR, Role.COMPANION, Role.AFFILIATE)
  @Get('referrals/me')
  async mine(@CurrentUser() user: AuthUser) {
    const me = await this.users.findById(user.id);
    return this.referrals.mine(user.id, me?.firstName ?? '');
  }

  // Typed in the sign-up form: open, but not a way to enumerate codes.
  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Get('referral-codes/:code')
  check(@Param('code') code: string) {
    return this.referrals.check(code);
  }

  @RequirePermission(AdminPermission.MARKETING)
  @Post('admin/referral-codes')
  createCampaign(
    @Body() dto: CreateCampaignCodeDto,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.referrals.createCampaign(dto, actor.id);
  }

  @RequirePermission(AdminPermission.MARKETING)
  @Get('admin/referral-codes')
  campaigns() {
    return this.referrals.campaigns();
  }

  @RequirePermission(AdminPermission.MARKETING)
  @Patch('admin/referral-codes/:id')
  setCampaignActive(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetActiveDto,
  ) {
    return this.referrals.setCampaignActive(id, dto.active);
  }

  @RequirePermission(AdminPermission.MARKETING)
  @Post('admin/referral-programs')
  createProgram(@Body() dto: CreateProgramDto) {
    return this.referrals.createProgram(dto);
  }

  @RequirePermission(AdminPermission.MARKETING)
  @Get('admin/referral-programs')
  programs() {
    return this.referrals.programs();
  }

  @RequirePermission(AdminPermission.MARKETING)
  @Patch('admin/referral-programs/:id')
  setProgramActive(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetActiveDto,
  ) {
    return this.referrals.setProgramActive(id, dto.active);
  }
}
