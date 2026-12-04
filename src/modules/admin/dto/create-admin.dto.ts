import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayUnique,
  IsArray,
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { IsPhone, NormalizePhone } from '../../../core/common/phone.js';
import { Trim } from '../../../core/common/trim.transform.js';
import { AdminPermission } from '../../../generated/prisma/client.js';

/** No role field: the API only ever creates ADMIN accounts. */
export class CreateAdminDto {
  @ApiProperty() @Trim() @IsEmail() @MaxLength(254) email: string;
  @ApiProperty({ example: '01 90 00 00 10' })
  @NormalizePhone()
  @IsPhone()
  phone: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(80) firstName: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(80) lastName: string;
  @ApiProperty({ minLength: 12 })
  @IsString()
  @MinLength(12)
  @MaxLength(128)
  password: string;
  @ApiProperty({ enum: AdminPermission, isArray: true })
  @IsArray()
  @ArrayUnique()
  @IsEnum(AdminPermission, { each: true })
  permissions: AdminPermission[];
}
