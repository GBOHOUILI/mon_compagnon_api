import { ApiProperty } from '@nestjs/swagger';
import { IsPhone, NormalizePhone } from '../../../core/common/phone.js';
import { Trim } from '../../../core/common/trim.transform.js';
import { SmsCode } from './sms-code.js';
import {
  IsEmail,
  IsIn,
  IsISO31661Alpha2,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { Role } from '../../../generated/prisma/client.js';

export const SELF_SERVICE_ROLES = [
  Role.FAMILY,
  Role.SENIOR,
  Role.COMPANION,
  Role.AFFILIATE,
] as const;

export class RegisterDto {
  @ApiProperty({ example: '01 97 00 00 00' })
  @NormalizePhone()
  @IsPhone()
  phone: string;
  @SmsCode() code: string;
  @ApiProperty({ required: false })
  @IsOptional()
  @Trim()
  @IsEmail()
  @MaxLength(254)
  email?: string;
  @ApiProperty({
    required: false,
    minLength: 8,
    description: 'Required with an email',
  })
  @ValidateIf(
    (dto: RegisterDto) => dto.email !== undefined || dto.password !== undefined,
  )
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password?: string;
  @ApiProperty({ required: false, example: 'FR' })
  @IsOptional()
  @IsISO31661Alpha2()
  countryCode?: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(80) firstName: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(80) lastName: string;
  @ApiProperty({ enum: SELF_SERVICE_ROLES })
  @IsIn(SELF_SERVICE_ROLES)
  role: (typeof SELF_SERVICE_ROLES)[number];
  @ApiProperty({
    required: false,
    description: 'Code of whoever brought the user',
  })
  @IsOptional()
  @IsString()
  @MaxLength(24)
  referralCode?: string;
}
