import { ApiProperty, OmitType } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { IsPhone, NormalizePhone } from '../../../core/common/phone.js';
import { CreateSeniorDto } from './create-senior.dto.js';

/**
 * A senior signing up alone: the name comes from their account, and with no
 * relative to call, the emergency contact is required.
 */
export class CreateOwnSeniorDto extends OmitType(CreateSeniorDto, [
  'firstName',
  'lastName',
  'emergencyName',
  'emergencyPhone',
] as const) {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(80) emergencyName: string;
  @ApiProperty() @NormalizePhone() @IsPhone() emergencyPhone: string;
}
