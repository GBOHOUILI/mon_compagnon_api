import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  type AuthUser,
  CurrentUser,
} from '../../core/common/auth/current-user.decorator.js';
import { Roles } from '../../core/common/auth/roles.decorator.js';
import { Role } from '../../generated/prisma/client.js';
import { ReasonDto } from './dto/reason.dto.js';
import { VisitsService } from './visits.service.js';

/** Actions open to both sides of a visit. */
@ApiTags('visits')
@Controller('visits/:id')
export class VisitActionsController {
  constructor(private readonly visits: VisitsService) {}

  @Roles(Role.FAMILY, Role.SENIOR, Role.COMPANION)
  @Post('cancel')
  @HttpCode(200)
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.visits.cancel(id, user, dto.reason);
  }

  @Get('report')
  report(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.visits.report(id, user.id);
  }
}
