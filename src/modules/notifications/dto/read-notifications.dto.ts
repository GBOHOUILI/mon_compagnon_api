import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';

export class ReadNotificationsDto {
  @ApiPropertyOptional({ description: 'One notification; all when absent' })
  @IsOptional()
  @IsUUID()
  id?: string;
}
