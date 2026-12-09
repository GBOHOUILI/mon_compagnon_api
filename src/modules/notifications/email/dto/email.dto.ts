import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayUnique,
  IsArray,
  IsEmail,
  IsIn,
  IsString,
  MaxLength,
} from 'class-validator';
import { Trim } from '../../../../core/common/trim.transform.js';

export class ChangeEmailDto {
  @ApiProperty()
  @Trim()
  @IsEmail()
  @MaxLength(254)
  email: string;
}

export class TokenDto {
  @ApiProperty()
  @IsString()
  @MaxLength(200)
  token: string;
}

export class PreferencesDto {
  @ApiProperty({ enum: ['MESSAGES', 'REPORTS', 'VISITS'], isArray: true })
  @IsArray()
  @ArrayUnique()
  @IsIn(['MESSAGES', 'REPORTS', 'VISITS'], { each: true })
  muted: ('MESSAGES' | 'REPORTS' | 'VISITS')[];
}
