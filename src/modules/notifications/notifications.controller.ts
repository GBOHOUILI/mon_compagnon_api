import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  type AuthUser,
  CurrentUser,
} from '../../core/common/auth/current-user.decorator.js';
import { ReadNotificationsDto } from './dto/read-notifications.dto.js';
import { NotificationsService } from './notifications.service.js';

@ApiTags('notifications')
@Controller('notifications/me')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  /** The 30 most recent, and how many are unread. */
  @Get()
  feed(@CurrentUser() user: AuthUser) {
    return this.notifications.feed(user.id);
  }

  @Post('read')
  @HttpCode(204)
  read(@Body() dto: ReadNotificationsDto, @CurrentUser() user: AuthUser) {
    return this.notifications.read(user.id, dto.id);
  }
}
