import { ApiPropertyOptional, ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsIn, IsOptional, MaxLength } from 'class-validator';
import { IsPhone, NormalizePhone } from '../../../core/common/phone.js';
import { Trim } from '../../../core/common/trim.transform.js';

export class OtpRequestDto {
  @ApiProperty({ example: '01 97 00 00 00' })
  @NormalizePhone()
  @IsPhone()
  phone: string;

  /** "Pas reçu ? Recevoir par SMS": skips the other channels. */
  @ApiPropertyOptional({ enum: ['SMS', 'WHATSAPP', 'EMAIL'] })
  @IsOptional()
  @IsIn(['SMS', 'WHATSAPP', 'EMAIL'])
  channel?: 'SMS' | 'WHATSAPP' | 'EMAIL';

  @ApiPropertyOptional({
    description:
      'Sign-up by e-mail code: where to send it. Ignored for an existing account, whose code goes to its verified address.',
  })
  @IsOptional()
  @Trim()
  @IsEmail()
  @MaxLength(254)
  email?: string;
}
