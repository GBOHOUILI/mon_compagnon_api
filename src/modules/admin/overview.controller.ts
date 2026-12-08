import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  type AuthUser,
  CurrentUser,
} from '../../core/common/auth/current-user.decorator.js';
import { RequirePermission } from '../../core/common/auth/permissions.decorator.js';
import { AdminPermission } from '../../generated/prisma/client.js';
import { ListUsersQueryDto, ListVisitsQueryDto } from './dto/overview.dto.js';
import { OverviewService } from './overview.service.js';

@ApiTags('admin')
@Controller('admin')
export class OverviewController {
  constructor(private readonly overview: OverviewService) {}

  // Same permission as suspending an account, which this list leads to.
  @RequirePermission(AdminPermission.SUPPORT)
  @Get('users')
  users(@Query() query: ListUsersQueryDto, @CurrentUser() actor: AuthUser) {
    return this.overview.users(query, actor.id);
  }

  @RequirePermission(AdminPermission.OPS)
  @Get('visits')
  visits(@Query() query: ListVisitsQueryDto) {
    return this.overview.visits(query);
  }

  @RequirePermission(AdminPermission.OPS)
  @Get('stats')
  stats() {
    return this.overview.stats();
  }
}
