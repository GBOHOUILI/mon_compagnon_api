import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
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
import { Roles } from '../../core/common/auth/roles.decorator.js';
import { AdminPermission, Role } from '../../generated/prisma/client.js';
import { FailedDto } from './dto/failed.dto.js';
import { PayoutAccountDto } from './dto/payout-account.dto.js';
import { PayoutsQueryDto } from './dto/payouts-query.dto.js';
import { SentDto } from './dto/sent.dto.js';
import { PayoutsService } from './payouts.service.js';

@ApiTags('payouts')
@Controller()
export class PayoutsController {
  constructor(private readonly payouts: PayoutsService) {}

  @RequirePermission(AdminPermission.FINANCE)
  @Get('admin/payouts')
  list(@Query() query: PayoutsQueryDto) {
    return this.payouts.list(query.status);
  }

  @RequirePermission(AdminPermission.FINANCE)
  @Get('admin/payouts/missing-numbers')
  missingNumbers() {
    return this.payouts.missingNumbers();
  }

  @RequirePermission(AdminPermission.FINANCE)
  @Post('admin/payouts/generate')
  async generate() {
    return { drafts: await this.payouts.generate() };
  }

  @RequirePermission(AdminPermission.FINANCE)
  @HttpCode(200)
  @Post('admin/payouts/:id/approve')
  approve(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.payouts.approve(id, u.id);
  }

  @RequirePermission(AdminPermission.FINANCE)
  @HttpCode(200)
  @Post('admin/payouts/:id/sent')
  sent(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SentDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.payouts.sent(id, dto.operatorRef, u.id);
  }

  @RequirePermission(AdminPermission.FINANCE)
  @HttpCode(200)
  @Post('admin/payouts/:id/failed')
  failed(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: FailedDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.payouts.failed(id, dto.note, u.id);
  }

  @RequirePermission(AdminPermission.FINANCE)
  @Get('admin/finance/summary')
  summary() {
    return this.payouts.summary();
  }

  @Roles(Role.COMPANION)
  @Get('companions/me/earnings')
  earnings(@CurrentUser() user: AuthUser) {
    return this.payouts.earnings(user.id);
  }

  @Roles(Role.AFFILIATE)
  @Get('payout-account')
  account(@CurrentUser() user: AuthUser) {
    return this.payouts.account(user.id);
  }

  @Roles(Role.AFFILIATE)
  @Put('payout-account')
  saveAccount(@Body() dto: PayoutAccountDto, @CurrentUser() user: AuthUser) {
    return this.payouts.saveAccount(user.id, dto.momoNumber, dto.momoOperator);
  }
}
