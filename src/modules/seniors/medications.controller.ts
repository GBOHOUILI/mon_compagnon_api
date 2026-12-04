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
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  type AuthUser,
  CurrentUser,
} from '../../core/common/auth/current-user.decorator.js';
import {
  CreateMedicationDto,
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
