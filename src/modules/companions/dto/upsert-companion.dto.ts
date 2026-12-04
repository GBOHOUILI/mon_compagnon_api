import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { IsPhone, NormalizePhone } from '../../../core/common/phone.js';

export const MOMO_OPERATORS = ['MTN', 'MOOV', 'CELTIIS'] as const;

export class UpsertCompanionDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(80) city: string;
  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  district?: string;
  @ApiProperty({ example: ['fr', 'fon'] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(6)
  @IsString({ each: true })
  @MaxLength(20, { each: true })
  languages: string[];
  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(600)
  bio?: string;
  @ApiProperty({ required: false, description: 'Encrypted, returned masked' })
  @IsOptional()
  @NormalizePhone()
  @IsPhone()
  momoNumber?: string;
  @ApiProperty({ required: false, enum: MOMO_OPERATORS })
  @IsOptional()
  @IsIn(MOMO_OPERATORS)
  momoOperator?: (typeof MOMO_OPERATORS)[number];
}
