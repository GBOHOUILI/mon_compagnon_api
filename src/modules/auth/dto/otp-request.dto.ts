import { ApiPropertyOptional, ApiProperty } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { IsPhone, NormalizePhone } from '../../../core/common/phone.js';

export class OtpRequestDto {
  @ApiProperty({ example: '01 97 00 00 00' })
  @NormalizePhone()
  @IsPhone()
  phone: string;

  /** "Pas reçu ? Recevoir par SMS": skips the other channels. */
  @ApiPropertyOptional({ enum: ['SMS', 'WHATSAPP'] })
  @IsOptional()
  @IsIn(['SMS', 'WHATSAPP'])
  channel?: 'SMS' | 'WHATSAPP';
}
