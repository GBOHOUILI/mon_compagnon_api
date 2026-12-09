import {
  Body,
  Controller,
  Get,
  HttpCode,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  type AuthUser,
  CurrentUser,
} from '../../../core/common/auth/current-user.decorator.js';
import { Public } from '../../../core/common/auth/public.decorator.js';
import { ChangeEmailDto, PreferencesDto, TokenDto } from './dto/email.dto.js';
import { EmailService } from './email.service.js';

@ApiTags('notifications')
@Controller()
export class EmailController {
  constructor(private readonly email: EmailService) {}

  /** Saves the address unverified and e-mails a link (24 h). */
  @Patch('users/me/email')
  @HttpCode(204)
  change(@Body() dto: ChangeEmailDto, @CurrentUser() user: AuthUser) {
    return this.email.change(user, dto.email);
  }

  @Post('users/me/email/resend')
  @HttpCode(204)
  resend(@CurrentUser() user: AuthUser) {
    return this.email.resend(user.id);
  }

  /** Opened from the e-mail, maybe on another device: the token is enough. */
  @Public()
  @Post('users/me/email/verify')
  @HttpCode(204)
  verify(@Body() dto: TokenDto) {
    return this.email.verify(dto.token);
  }

  @Get('notifications/me/preferences')
  preferences(@CurrentUser() user: AuthUser) {
    return this.email.preferences(user.id);
  }

  @Put('notifications/me/preferences')
  @HttpCode(204)
  setPreferences(@Body() dto: PreferencesDto, @CurrentUser() user: AuthUser) {
    return this.email.setMuted(user.id, dto.muted);
  }

  /** The link at the bottom of an e-mail: no sign-in needed. */
  @Public()
  @Post('notifications/unsubscribe')
  @HttpCode(200)
  unsubscribe(@Body() dto: TokenDto) {
    return this.email.unsubscribe(dto.token);
  }
}
