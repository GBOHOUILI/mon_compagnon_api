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
import { Throttle } from '@nestjs/throttler';
import {
  type AuthUser,
  CurrentUser,
} from '../../core/common/auth/current-user.decorator.js';
import { SendMessageDto, ThreadQueryDto } from './dto/message.dto.js';
import { MessagesService } from './messages.service.js';

@ApiTags('messages')
@Controller()
export class MessagesController {
  constructor(private readonly messages: MessagesService) {}

  @Get('conversations')
  conversations(@CurrentUser() user: AuthUser) {
    return this.messages.conversations(user.id);
  }

  @Get('seniors/:id/messages')
  thread(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ThreadQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.messages.thread(id, user.id, query.before);
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('seniors/:id/messages')
  send(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SendMessageDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.messages.send(id, user.id, dto.body);
  }

  @Post('seniors/:id/messages/read')
  @HttpCode(204)
  read(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<void> {
    return this.messages.read(id, user.id);
  }
}
