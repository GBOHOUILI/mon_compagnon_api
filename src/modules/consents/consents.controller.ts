import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Put,
} from '@nestjs/common';
import { ApiParam, ApiTags } from '@nestjs/swagger';
import {
  type AuthUser,
  CurrentUser,
} from '../../core/common/auth/current-user.decorator.js';
import { ConsentsService, SENIOR_CONSENTS } from './consents.service.js';

@ApiTags('consents')
@Controller('seniors/:id/consents')
export class ConsentsController {
  constructor(private readonly consents: ConsentsService) {}

  @Get()
  list(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.consents.list(id, user.id);
  }

  @ApiParam({ name: 'type', enum: SENIOR_CONSENTS })
  @Put(':type')
  @HttpCode(204)
  grant(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('type') type: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.consents.grant(id, user.id, type);
  }

  @ApiParam({ name: 'type', enum: SENIOR_CONSENTS })
  @Delete(':type')
  @HttpCode(204)
  revoke(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('type') type: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.consents.revoke(id, user.id, type);
  }
}
