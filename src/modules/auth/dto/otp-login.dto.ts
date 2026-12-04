import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';
import { IsPhone, NormalizePhone } from '../../../core/common/phone.js';
import { SmsCode } from './sms-code.js';

export class OtpLoginDto {
  @ApiProperty({ example: '01 97 00 00 00' })
  @NormalizePhone()
  @IsPhone()
  phone: string;
  @SmsCode() code: string;
  @ApiProperty({ required: false, description: 'Keep the session for 30 days' })
  @IsOptional()
  @IsBoolean()
  remember?: boolean;
}
