import { ApiProperty } from '@nestjs/swagger';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { IsPhone, NormalizePhone } from '../../../core/common/phone.js';

export class CreateSeniorDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(80) firstName: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(80) lastName: string;
  @ApiProperty({ required: false })
  @IsOptional()
  @IsInt()
  @Min(1900)
  @Max(2010)
  birthYear?: number;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(80) city: string;
  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  district?: string;
  @ApiProperty({ required: false, description: 'Encrypted at rest' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  address?: string;
  @ApiProperty({ required: false, example: 'fr' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  language?: string;
  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  interests?: string;
  @ApiProperty({ required: false, description: 'Encrypted at rest' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  allergies?: string;
  @ApiProperty({ required: false, description: 'Encrypted at rest' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  emergencyName?: string;
  @ApiProperty({ required: false })
  @IsOptional()
  @NormalizePhone()
  @IsPhone()
  emergencyPhone?: string;
}
