import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  type AuthUser,
  CurrentUser,
} from '../../core/common/auth/current-user.decorator.js';
import { RequirePermission } from '../../core/common/auth/permissions.decorator.js';
import { AdminPermission } from '../../generated/prisma/client.js';
import { CancelRewardDto, RewardsQueryDto } from './dto/reward.dto.js';
import { RewardsService } from './rewards.service.js';

@ApiTags('referrals')
@Controller('admin/referral-rewards')
export class RewardsController {
  constructor(private readonly rewards: RewardsService) {}

  @RequirePermission(AdminPermission.MARKETING)
  @Get()
  list(@Query() query: RewardsQueryDto) {
    return this.rewards.list(query.status);
  }

  @RequirePermission(AdminPermission.MARKETING)
  @HttpCode(200)
  @Post(':id/approve')
  approve(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.rewards.approve(id, u.id);
  }

  @RequirePermission(AdminPermission.MARKETING)
  @HttpCode(200)
  @Post(':id/cancel')
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelRewardDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.rewards.cancel(id, dto.reason, u.id);
  }
}
