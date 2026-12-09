import { Body, Controller, Get, Put, Query } from '@nestjs/common';
import { ApiQuery, ApiTags } from '@nestjs/swagger';
import {
  type AuthUser,
  CurrentUser,
} from '../../core/common/auth/current-user.decorator.js';
import { Roles } from '../../core/common/auth/roles.decorator.js';
import { Role } from '../../generated/prisma/client.js';
import { CompanionsService } from './companions.service.js';
import { AvailabilityDto, SlotDto } from './dto/availability.dto.js';
import {
  CompanionResponseDto,
  PublicCompanionDto,
} from './dto/companion-response.dto.js';
import { PublicProfileDto } from './dto/public-profile.dto.js';
import { UpsertCompanionDto } from './dto/upsert-companion.dto.js';

@ApiTags('companions')
@Controller('companions')
export class CompanionsController {
  constructor(private readonly companions: CompanionsService) {}

  @Roles(Role.FAMILY, Role.SENIOR)
  @ApiQuery({ name: 'city', required: false })
  @Get()
  list(@Query('city') city?: string): Promise<PublicCompanionDto[]> {
    return this.companions.findVerified({ city: city?.trim() || undefined });
  }

  @Roles(Role.COMPANION)
  @Get('me')
  me(@CurrentUser() user: AuthUser): Promise<CompanionResponseDto> {
    return this.companions.me(user.id);
  }

  @Roles(Role.COMPANION)
  @Put('me')
  upsert(
    @Body() dto: UpsertCompanionDto,
    @CurrentUser() user: AuthUser,
  ): Promise<CompanionResponseDto> {
    return this.companions.upsert(user.id, dto);
  }

  @Roles(Role.COMPANION)
  @Put('me/public')
  setPublic(
    @Body() dto: PublicProfileDto,
    @CurrentUser() user: AuthUser,
  ): Promise<CompanionResponseDto> {
    return this.companions.setPublic(user.id, dto.visible);
  }

  @Roles(Role.COMPANION)
  @Get('me/availability')
  availability(@CurrentUser() user: AuthUser): Promise<SlotDto[]> {
    return this.companions.availability(user.id);
  }

  @Roles(Role.COMPANION)
  @Put('me/availability')
  setAvailability(
    @Body() dto: AvailabilityDto,
    @CurrentUser() user: AuthUser,
  ): Promise<SlotDto[]> {
    return this.companions.setAvailability(user.id, dto);
  }
}
