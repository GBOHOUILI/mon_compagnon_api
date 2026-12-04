import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiQuery, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import {
  type AuthUser,
  CurrentUser,
} from '../../core/common/auth/current-user.decorator.js';
import { RequirePermission } from '../../core/common/auth/permissions.decorator.js';
import { Roles } from '../../core/common/auth/roles.decorator.js';
import { AdminPermission, Role } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { AdminService } from './admin.service.js';
import { CreateAdminDto } from './dto/create-admin.dto.js';
import { SetPermissionsDto } from './dto/set-permissions.dto.js';
import { SetStatusDto } from './dto/set-status.dto.js';

@ApiTags('admin')
@Controller('admin')
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly audit: AuditService,
  ) {}

  @Roles(Role.SUPER_ADMIN)
  @Post('admins')
  create(
    @Body() dto: CreateAdminDto,
    @CurrentUser() actor: AuthUser,
    @Req() req: Request,
  ) {
    return this.admin.createAdmin(dto, actor.id, req.ip);
  }

  @Roles(Role.SUPER_ADMIN)
  @Get('admins')
  list() {
    return this.admin.listAdmins();
  }

  @Roles(Role.SUPER_ADMIN)
  @Put('admins/:id/permissions')
  @HttpCode(204)
  async setPermissions(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetPermissionsDto,
    @CurrentUser() actor: AuthUser,
    @Req() req: Request,
  ) {
    await this.admin.replacePermissions(id, dto.permissions, actor.id, req.ip);
  }

  @RequirePermission(AdminPermission.SUPPORT)
  @Patch('users/:id/status')
  @HttpCode(204)
  async setStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetStatusDto,
    @CurrentUser() actor: AuthUser,
    @Req() req: Request,
  ) {
    await this.admin.setStatus(id, dto.status, actor, req.ip);
  }

  @Roles(Role.SUPER_ADMIN)
  @ApiQuery({ name: 'entity', required: false })
  @ApiQuery({ name: 'entityId', required: false })
  @ApiQuery({ name: 'cursor', required: false })
  @Get('audit')
  auditLog(
    @Query('entity') entity?: string,
    @Query('entityId') entityId?: string,
    @Query('cursor') cursor?: string,
  ) {
    if (cursor !== undefined && !/^\d+$/.test(cursor))
      throw new BadRequestException('cursor must be an audit entry id');
    return this.audit.page({ entity, entityId }, cursor);
  }
}
