import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class CreateInvitationDto {
  @ApiProperty({ description: 'Phone or email of the person invited' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  contact: string;

  @ApiProperty({ enum: ['MEMBER', 'SENIOR'] })
  @IsIn(['MEMBER', 'SENIOR'])
  role: 'MEMBER' | 'SENIOR';
}

export class InvitationCreatedDto {
  @ApiProperty() id: string;
  @ApiProperty({ description: 'Shown once; only its hash is stored' })
  token: string;
  @ApiProperty() url: string;
  @ApiProperty() expiresAt: Date;
}

export class PendingInvitationDto {
  @ApiProperty() id: string;
  @ApiProperty() contact: string;
  @ApiProperty({ enum: ['MEMBER', 'SENIOR'] }) role: string;
  @ApiProperty() expiresAt: Date;
  @ApiProperty() createdAt: Date;
}

export class InvitationPreviewDto {
  @ApiProperty() seniorFirstName: string;
  @ApiProperty() inviterFirstName: string;
  @ApiProperty({ enum: ['MEMBER', 'SENIOR'] }) role: string;
  @ApiProperty() expiresAt: Date;
}
