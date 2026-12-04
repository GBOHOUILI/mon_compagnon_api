import { ApiProperty } from '@nestjs/swagger';
import { CircleRole, ShareMode } from '../../../generated/prisma/client.js';

export class MemberResponseDto {
  @ApiProperty() userId: string;
  @ApiProperty() firstName: string;
  @ApiProperty() lastName: string;
  @ApiProperty() phone: string;
  @ApiProperty({ enum: CircleRole }) role: CircleRole;
  @ApiProperty({ nullable: true }) fixedShareXof: number | null;
  @ApiProperty() canSeeWellbeing: boolean;
  @ApiProperty() joinedAt: Date;
}

export class CircleResponseDto {
  @ApiProperty({ enum: ShareMode }) shareMode: ShareMode;
  @ApiProperty() holderId: string;
  @ApiProperty({ type: [MemberResponseDto] }) members: MemberResponseDto[];
}
