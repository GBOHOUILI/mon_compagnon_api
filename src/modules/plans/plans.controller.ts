import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  type AuthUser,
  CurrentUser,
} from '../../core/common/auth/current-user.decorator.js';
import { RequirePermission } from '../../core/common/auth/permissions.decorator.js';
import { Public } from '../../core/common/auth/public.decorator.js';
import { Roles } from '../../core/common/auth/roles.decorator.js';
import { AdminPermission, Role } from '../../generated/prisma/client.js';
import {
  ChoosePlanDto,
  CreatePlanDto,
  UpdatePlanDto,
  SubscriptionsQuery,
} from './dto/plan.dto.js';
import { PlansService } from './plans.service.js';
import { SubscriptionsService } from './subscriptions.service.js';

@ApiTags('plans')
@Controller()
export class PlansController {
  constructor(
    private readonly plans: PlansService,
    private readonly subscriptions: SubscriptionsService,
  ) {}

  @Public()
  @Get('plans')
  list() {
    return this.plans.list();
  }

  @Get('seniors/:id/subscription')
  view(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.subscriptions.view(id, user.id);
  }

  @Roles(Role.FAMILY, Role.SENIOR)
  @Put('seniors/:id/subscription')
  choose(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChoosePlanDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.subscriptions.choose(id, user.id, dto.planCode);
  }

  @Roles(Role.SUPER_ADMIN)
  @Get('admin/plans')
  listAll() {
    return this.plans.listAll();
  }

  @Roles(Role.SUPER_ADMIN)
  @Post('admin/plans')
  create(@Body() dto: CreatePlanDto, @CurrentUser() actor: AuthUser) {
    return this.plans.create(dto, actor.id);
  }

  @Roles(Role.SUPER_ADMIN)
  @Patch('admin/plans/:id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePlanDto,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.plans.update(id, dto, actor.id);
  }

  @Roles(Role.SUPER_ADMIN)
  @Delete('admin/plans/:id')
  @HttpCode(204)
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.plans.remove(id, actor.id);
  }

  @RequirePermission(AdminPermission.FINANCE)
  @Get('admin/subscriptions')
  subscriptionsByStatus(@Query() query: SubscriptionsQuery) {
    return this.subscriptions.listByStatus(query.status);
  }
}
