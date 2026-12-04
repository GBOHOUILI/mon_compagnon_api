import {
  Body,
  Controller,
  Get,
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
import { BookVisitDto, ListVisitsQuery } from './dto/book-visit.dto.js';
import { VisitsService } from './visits.service.js';

@ApiTags('visits')
@Controller('seniors/:id/visits')
export class VisitsController {
  constructor(private readonly visits: VisitsService) {}

  @Post()
  book(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: BookVisitDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.visits.book(id, user.id, dto);
  }

  @Get()
  list(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ListVisitsQuery,
    @CurrentUser() user: AuthUser,
  ) {
    return this.visits.list(id, user.id, query);
  }
}
