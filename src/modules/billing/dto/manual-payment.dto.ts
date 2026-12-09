import { ApiProperty } from '@nestjs/swagger';
import {
  IsInt,
  IsNotEmpty,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class ManualPaymentDto {
  @ApiProperty({ minimum: 100 })
  @IsInt()
  @Min(100)
  @Max(5_000_000)
  amountXof: number;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  note: string;

  /** One per entry form: sending it twice records the cash once. */
  @ApiProperty()
  @IsUUID()
  idempotencyKey: string;
}
