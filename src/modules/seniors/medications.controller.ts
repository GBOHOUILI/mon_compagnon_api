import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  type AuthUser,
  CurrentUser,
} from '../../core/common/auth/current-user.decorator.js';
import {
  CreateMedicationDto,
  IntakeParamsDto,
  IntakeResponseDto,
  IntakesQueryDto,
  MedicationResponseDto,
  UpdateMedicationDto,
} from './dto/medication.dto.js';
import { MedicationsService } from './medications.service.js';

@ApiTags('seniors')
@Controller('seniors/:id/medications')
export class MedicationsController {
  constructor(private readonly meds: MedicationsService) {}

  @Get()
  list(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<MedicationResponseDto[]> {
    return this.meds.list(id, user.id);
  }

  @Get('intakes')
  intakes(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: IntakesQueryDto,
    @CurrentUser() user: AuthUser,
  ): Promise<IntakeResponseDto[]> {
    return this.meds.intakes(id, query.date, user.id);
  }

  @Put(':medId/intakes/:day/:time')
  tick(
    @Param() p: IntakeParamsDto,
    @CurrentUser() user: AuthUser,
  ): Promise<IntakeResponseDto> {
    return this.meds.tick(p.id, p.medId, p.day, p.time, user.id);
  }

  @Delete(':medId/intakes/:day/:time')
  @HttpCode(204)
  untick(
    @Param() p: IntakeParamsDto,
    @CurrentUser() user: AuthUser,
  ): Promise<void> {
    return this.meds.untick(p.id, p.medId, p.day, p.time, user.id);
  }

  @Post()
  create(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateMedicationDto,
    @CurrentUser() user: AuthUser,
  ): Promise<MedicationResponseDto> {
    return this.meds.create(id, dto, user.id);
  }

  @Patch(':medId')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('medId', ParseUUIDPipe) medId: string,
    @Body() dto: UpdateMedicationDto,
    @CurrentUser() user: AuthUser,
  ): Promise<MedicationResponseDto> {
    return this.meds.update(id, medId, dto, user.id);
  }

  @Delete(':medId')
  @HttpCode(204)
  stop(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('medId', ParseUUIDPipe) medId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<void> {
    return this.meds.stop(id, medId, user.id);
  }
}
