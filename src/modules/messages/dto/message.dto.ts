import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { Trim } from '../../../core/common/trim.transform.js';

export class SendMessageDto {
  @ApiProperty({ maxLength: 2000, description: 'Encrypted at rest' })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  body: string;
}

export class ThreadQueryDto {
  @ApiPropertyOptional({
    description: 'Id of the oldest message already shown',
  })
  @IsOptional()
  @IsUUID()
  before?: string;
}
