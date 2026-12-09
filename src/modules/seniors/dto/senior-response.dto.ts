import { ApiProperty } from '@nestjs/swagger';
import { CircleRole } from '../../../generated/prisma/client.js';

export class SeniorResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() firstName: string;
  @ApiProperty() lastName: string;
  @ApiProperty({ nullable: true }) birthYear: number | null;
  @ApiProperty() city: string;
  @ApiProperty({ nullable: true }) district: string | null;
  @ApiProperty({ nullable: true }) address: string | null;
  @ApiProperty() language: string;
  @ApiProperty({ nullable: true }) interests: string | null;
  @ApiProperty({ nullable: true }) allergies: string | null;
  @ApiProperty({ nullable: true }) notes: string | null;
  @ApiProperty({ nullable: true }) emergencyName: string | null;
  @ApiProperty({ nullable: true }) emergencyPhone: string | null;
  @ApiProperty() monthlySpendCapXof: number;
  @ApiProperty({ description: 'The senior has their own account' })
  hasAccount: boolean;
  @ApiProperty({ enum: CircleRole }) myRole: CircleRole;
  @ApiProperty({
    description: 'I hold the circle (a relative, or the senior on their own)',
  })
  iAmHolder: boolean;
  @ApiProperty({ nullable: true }) photoUrl: string | null;
}
