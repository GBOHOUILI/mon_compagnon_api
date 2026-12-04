import { ApiProperty } from '@nestjs/swagger';
import { IsPhone, NormalizePhone } from '../../../core/common/phone.js';

export class OtpRequestDto {
  @ApiProperty({ example: '01 97 00 00 00' })
  @NormalizePhone()
  @IsPhone()
  phone: string;
}
