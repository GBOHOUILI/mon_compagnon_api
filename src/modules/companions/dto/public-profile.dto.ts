import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';

export class PublicProfileDto {
  @ApiProperty({ description: 'Appear on the public site once verified' })
  @IsBoolean()
  visible: boolean;
}
