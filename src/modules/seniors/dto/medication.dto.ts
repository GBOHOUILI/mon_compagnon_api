import { ApiProperty, PartialType } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';

export class CreateMedicationDto {
  @ApiProperty({ description: 'Encrypted at rest' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name: string;

  @ApiProperty({ required: false, description: 'Encrypted at rest' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  instructions?: string;

  @ApiProperty({ example: ['08:00', '20:00'] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(8)
  @ArrayUnique()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { each: true })
  times: string[];
}

export class UpdateMedicationDto extends PartialType(CreateMedicationDto) {}

export class MedicationResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
  @ApiProperty({ nullable: true }) instructions: string | null;
  @ApiProperty() times: string[];
  @ApiProperty() active: boolean;
}

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export class IntakeParamsDto {
  @IsUUID() id: string;
  @IsUUID() medId: string;
  @Matches(DAY) day: string;
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) time: string;
}

export class IntakesQueryDto {
  @ApiProperty({ example: '2026-12-08' })
  @Matches(DAY)
  date: string;
}

export class IntakeResponseDto {
  @ApiProperty() medicationId: string;
  @ApiProperty({ example: '2026-12-08' }) day: string;
  @ApiProperty({ example: '08:00' }) time: string;
  @ApiProperty() takenAt: Date;
}
