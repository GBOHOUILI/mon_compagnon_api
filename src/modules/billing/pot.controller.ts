import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  type AuthUser,
  CurrentUser,
} from '../../core/common/auth/current-user.decorator.js';
import { RequirePermission } from '../../core/common/auth/permissions.decorator.js';
import { AdminPermission } from '../../generated/prisma/client.js';
import { ContributeDto } from './dto/contribute.dto.js';
import { ManualPaymentDto } from './dto/manual-payment.dto.js';
import { PotService } from './pot.service.js';

@ApiTags('pot')
@Controller()
export class PotController {
  constructor(private readonly pot: PotService) {}

  @Get('seniors/:id/pot')
  view(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.pot.view(id, user.id);
  }

  @Post('seniors/:id/pot/contributions')
  contribute(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ContributeDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.pot.contribute(id, user.id, dto.amountXof, dto.idempotencyKey);
  }

  @RequirePermission(AdminPermission.FINANCE)
  @Post('admin/seniors/:id/pot/manual')
  manual(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ManualPaymentDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.pot.recordCash(
      id,
      dto.amountXof,
      dto.note,
      dto.idempotencyKey,
      user.id,
    );
  }
}
