import { ApiProperty, PartialType } from '@nestjs/swagger';
import { IsInt, IsOptional, Min } from 'class-validator';
import { CreateSeniorDto } from './create-senior.dto.js';

export class UpdateSeniorDto extends PartialType(CreateSeniorDto) {
  @ApiProperty({
    required: false,
    description: 'What the senior may spend alone each month (0 = nothing)',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  monthlySpendCapXof?: number;
}
