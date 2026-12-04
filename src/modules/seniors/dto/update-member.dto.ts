import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, Min } from 'class-validator';

export class UpdateMemberDto {
  @ApiProperty({
    required: false,
    nullable: true,
    description: 'Monthly share in FIXED mode; null clears it',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  fixedShareXof?: number | null;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsBoolean()
  canSeeWellbeing?: boolean;
}
