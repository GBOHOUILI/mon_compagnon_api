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
import { ApiProperty, ApiQuery, ApiTags } from '@nestjs/swagger';
import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import {
  type AuthUser,
  CurrentUser,
} from '../../core/common/auth/current-user.decorator.js';
import { RequirePermission } from '../../core/common/auth/permissions.decorator.js';
import {
  AdminPermission,
  type AlertStatus,
} from '../../generated/prisma/client.js';
import { WellbeingService } from './wellbeing.service.js';

class AlertsQuery {
  @IsOptional()
  @IsIn(['OPEN', 'ACKNOWLEDGED', 'RESOLVED'])
  status?: AlertStatus;
}

class ResolveDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(1000) note: string;
}

@ApiTags('wellbeing')
@Controller()
export class WellbeingController {
  constructor(private readonly wellbeing: WellbeingService) {}

  @Get('seniors/:id/wellbeing')
  checks(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.wellbeing.checks(id, user.id);
  }

  @Get('seniors/:id/alerts')
  alerts(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.wellbeing.alerts(id, user.id);
  }

  @Post('seniors/:id/alerts')
  raise(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.wellbeing.raise(id, user.id);
  }

  @Post('alerts/:id/acknowledge')
  @HttpCode(200)
  acknowledge(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.wellbeing.acknowledge(id, user.id);
  }

  @RequirePermission(AdminPermission.OPS)
  @ApiQuery({ name: 'status', required: false })
  @Get('admin/alerts')
  all(@Query() query: AlertsQuery) {
    return this.wellbeing.all(query.status);
  }

  @RequirePermission(AdminPermission.OPS)
  @Post('admin/alerts/:id/resolve')
  @HttpCode(200)
  resolve(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResolveDto,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.wellbeing.resolve(id, actor.id, dto.note);
  }
}
