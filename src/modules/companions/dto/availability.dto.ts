import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

const HHMM = /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/;

export class SlotDto {
  @ApiProperty({ description: '1 = Monday … 7 = Sunday' })
  @IsInt()
  @Min(1)
  @Max(7)
  weekday: number;
  @ApiProperty({ example: '08:00' }) @Matches(HHMM) start: string;
  @ApiProperty({ example: '12:00' }) @Matches(HHMM) end: string;
}

export class AvailabilityDto {
  @ApiProperty({ type: [SlotDto] })
  @IsArray()
  @ArrayMaxSize(42)
  @ValidateNested({ each: true })
  @Type(() => SlotDto)
  slots: SlotDto[];
}
