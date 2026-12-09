import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  type AuthUser,
  CurrentUser,
} from '../../core/common/auth/current-user.decorator.js';
import { Roles } from '../../core/common/auth/roles.decorator.js';
import { Role } from '../../generated/prisma/client.js';
import { CreateOwnSeniorDto } from './dto/create-own-senior.dto.js';
import { CreateSeniorDto } from './dto/create-senior.dto.js';
import { SeniorResponseDto } from './dto/senior-response.dto.js';
import { UpdateSeniorDto } from './dto/update-senior.dto.js';
import { SeniorsService } from './seniors.service.js';

@ApiTags('seniors')
@Controller('seniors')
export class SeniorsController {
  constructor(private readonly seniors: SeniorsService) {}

  /** The creating relative becomes the circle's holder. */
  @Roles(Role.FAMILY)
  @Post()
  create(
    @Body() dto: CreateSeniorDto,
    @CurrentUser() user: AuthUser,
  ): Promise<SeniorResponseDto> {
    return this.seniors.create(dto, user.id);
  }

  /** A senior signing up alone: they hold the circle of their own record. */
  @Roles(Role.SENIOR)
  @Post('me')
  createOwn(
    @Body() dto: CreateOwnSeniorDto,
    @CurrentUser() user: AuthUser,
  ): Promise<SeniorResponseDto> {
    return this.seniors.createOwn(dto, user.id);
  }

  @Get()
  list(@CurrentUser() user: AuthUser): Promise<SeniorResponseDto[]> {
    return this.seniors.list(user.id);
  }

  @Get(':id')
  get(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<SeniorResponseDto> {
    return this.seniors.get(id, user.id);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSeniorDto,
    @CurrentUser() user: AuthUser,
  ): Promise<SeniorResponseDto> {
    return this.seniors.update(id, dto, user.id);
  }
}
