import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class ConfirmPaymentDto {
  @ApiProperty({ description: "The provider's transaction id" })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  transactionId: string;
}
