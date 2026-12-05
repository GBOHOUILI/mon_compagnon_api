import { ApiProperty } from '@nestjs/swagger';
import {
  IsInt,
  IsNotEmpty,
  IsString,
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
}
