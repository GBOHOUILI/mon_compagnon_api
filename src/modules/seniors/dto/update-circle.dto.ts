import { ApiProperty } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import { ShareMode } from '../../../generated/prisma/client.js';

export class UpdateCircleDto {
  @ApiProperty({ enum: ShareMode }) @IsEnum(ShareMode) shareMode: ShareMode;
}
