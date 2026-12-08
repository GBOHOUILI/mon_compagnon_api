import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  type AuthUser,
  CurrentUser,
} from '../../core/common/auth/current-user.decorator.js';
import { RequirePermission } from '../../core/common/auth/permissions.decorator.js';
import { Public } from '../../core/common/auth/public.decorator.js';
import { AdminPermission } from '../../generated/prisma/client.js';
import {
  CreateSurveyResponseDto,
  ListSurveyQueryDto,
} from './dto/survey.dto.js';
import { SurveysService } from './surveys.service.js';

@ApiTags('survey')
@Controller()
export class SurveysController {
  constructor(private readonly surveys: SurveysService) {}

  // Open to visitors, so kept slow: a person answers once.
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('survey-responses')
  async answer(@Body() dto: CreateSurveyResponseDto) {
    await this.surveys.answer(dto);
    return { received: true };
  }

  @RequirePermission(AdminPermission.MARKETING)
  @Get('admin/survey-responses')
  list(@Query() query: ListSurveyQueryDto, @CurrentUser() actor: AuthUser) {
    return this.surveys.list(actor.id, query.cursor);
  }
}
