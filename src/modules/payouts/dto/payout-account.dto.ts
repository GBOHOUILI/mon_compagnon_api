import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { IsPhone, NormalizePhone } from '../../../core/common/phone.js';
import { MOMO_OPERATORS } from '../../companions/dto/upsert-companion.dto.js';

export class PayoutAccountDto {
  @ApiProperty()
  @NormalizePhone()
  @IsPhone()
  momoNumber!: string;

  @ApiProperty({ enum: MOMO_OPERATORS })
  @IsIn(MOMO_OPERATORS)
  momoOperator!: (typeof MOMO_OPERATORS)[number];
}
