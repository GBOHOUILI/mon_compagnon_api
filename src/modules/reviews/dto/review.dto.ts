import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Trim } from '../../../core/common/trim.transform.js';

export class ReviewDto {
  @ApiProperty({ minimum: 1, maximum: 5 })
  @IsInt()
  @Min(1)
  @Max(5)
  rating: number;

  @ApiPropertyOptional({
    maxLength: 500,
    description: 'Encrypted at rest; never shown to other families',
  })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(500)
  comment?: string;

  @ApiPropertyOptional({
    description:
      'Agrees to the comment being quoted on the public site (first name and city)',
  })
  @IsOptional()
  @IsBoolean()
  publish?: boolean;
}

export class HideReviewDto {
  @ApiProperty({ maxLength: 300 })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  reason: string;
}
