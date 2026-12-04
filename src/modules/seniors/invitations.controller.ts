import {
  Body,
  Controller,
  Delete,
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
import { Public } from '../../core/common/auth/public.decorator.js';
import {
  CreateInvitationDto,
  InvitationCreatedDto,
  InvitationPreviewDto,
  PendingInvitationDto,
} from './dto/create-invitation.dto.js';
import { InvitationsService } from './invitations.service.js';

@ApiTags('invitations')
@Controller()
export class InvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  /** The token is returned once: the holder shares the link (WhatsApp, SMS…). */
  @Post('seniors/:id/invitations')
  create(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateInvitationDto,
    @CurrentUser() user: AuthUser,
  ): Promise<InvitationCreatedDto> {
    return this.invitations.create(id, dto, user.id);
  }

  @Get('seniors/:id/invitations')
  list(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<PendingInvitationDto[]> {
    return this.invitations.listPending(id, user.id);
  }

  @Delete('seniors/:id/invitations/:invId')
  @HttpCode(204)
  revoke(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('invId', ParseUUIDPipe) invId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<void> {
    return this.invitations.revoke(id, invId, user.id);
  }

  /** Lets the invitation page greet the visitor before they sign in. */
  @Public()
  @Get('invitations/:token')
  preview(@Param('token') token: string): Promise<InvitationPreviewDto> {
    return this.invitations.preview(token);
  }

  @Post('invitations/:token/accept')
  @HttpCode(200)
  accept(@Param('token') token: string, @CurrentUser() user: AuthUser) {
    return this.invitations.accept(token, user);
  }
}
