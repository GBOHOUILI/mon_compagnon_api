import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDate,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

export class BookVisitDto {
  @ApiProperty() @IsUUID() companionId: string;
  @ApiProperty({ example: '2026-12-10T08:00:00Z', description: 'UTC start' })
  @Type(() => Date)
  @IsDate()
  start: Date;
  @ApiPropertyOptional({ example: 'Promenade au marché' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  activity?: string;
}

export class ListVisitsQuery {
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() from?: Date;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() to?: Date;
}
