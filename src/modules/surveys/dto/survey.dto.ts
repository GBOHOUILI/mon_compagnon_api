import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  Equals,
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

export class CreateSurveyResponseDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(120) profile: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  city?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  relative?: string;
  @ApiProperty({ minimum: 1, maximum: 5 })
  @IsInt()
  @Min(1)
  @Max(5)
  interest: number;
  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  features?: string[];
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  budget?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  payments?: string[];
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  blockers?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  expectations?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() wantsToJoin?: boolean;
  @ApiPropertyOptional({
    description: 'E-mail or phone, required to be called back',
  })
  @ValidateIf((o: CreateSurveyResponseDto) => o.wantsToJoin === true)
  @IsString()
  @MaxLength(120)
  @Matches(/^\S+@\S+\.\S+$|^[+0-9 ]{8,}$/)
  contact?: string;
  @ApiProperty({ description: 'Must be true: nothing is stored without it' })
  @Equals(true)
  consent: boolean;
}

export class ListSurveyQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() cursor?: string;
}
