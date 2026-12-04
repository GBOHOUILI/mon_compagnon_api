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
import { Roles } from '../../core/common/auth/roles.decorator.js';
import { Role } from '../../generated/prisma/client.js';
import { CompleteVisitDto } from './dto/complete-visit.dto.js';
import { ListVisitsQuery } from './dto/book-visit.dto.js';
import { ReasonDto } from './dto/reason.dto.js';
import { MissionsService } from './missions.service.js';

@ApiTags('missions')
@Roles(Role.COMPANION)
@Controller()
export class MissionsController {
  constructor(private readonly missions: MissionsService) {}

  @Get('companions/me/visits')
  list(@Query() query: ListVisitsQuery, @CurrentUser() user: AuthUser) {
    return this.missions.list(user.id, query);
  }

  @Post('visits/:id/accept')
  @HttpCode(200)
  accept(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.missions.accept(id, user.id);
  }

  @Post('visits/:id/decline')
  @HttpCode(200)
  decline(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.missions.decline(id, user.id, dto.reason);
  }

  @Post('visits/:id/complete')
  @HttpCode(200)
  complete(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CompleteVisitDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.missions.complete(id, user.id, dto);
  }

  @Post('visits/:id/check-in')
  @HttpCode(200)
  checkIn(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.missions.checkIn(id, user.id);
  }
}
