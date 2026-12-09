import { ApiProperty } from '@nestjs/swagger';
import {
  DocumentType,
  VerificationStatus,
} from '../../../generated/prisma/client.js';

export class CompanionResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() city: string;
  @ApiProperty({ nullable: true }) district: string | null;
  @ApiProperty() languages: string[];
  @ApiProperty({ nullable: true }) bio: string | null;
  @ApiProperty({ nullable: true, example: '+229 01 •• •• 22 33' })
  momoNumber: string | null;
  @ApiProperty({ nullable: true }) momoOperator: string | null;
  @ApiProperty({ enum: VerificationStatus })
  verificationStatus: VerificationStatus;
  @ApiProperty({ enum: DocumentType, isArray: true })
  missingDocuments: DocumentType[];
  @ApiProperty({ description: 'Chose to appear on the public site' })
  publicProfile: boolean;
}

/** What families see: no phone, no Mobile Money. */
export class PublicCompanionDto {
  @ApiProperty() id: string;
  @ApiProperty() firstName: string;
  @ApiProperty({ example: 'T.' }) lastInitial: string;
  @ApiProperty() city: string;
  @ApiProperty({ nullable: true }) district: string | null;
  @ApiProperty() languages: string[];
  @ApiProperty({ nullable: true }) bio: string | null;
  @ApiProperty({ nullable: true }) photoUrl: string | null;
  @ApiProperty({ nullable: true, description: 'Average, from 3 reviews' })
  rating: number | null;
  @ApiProperty() reviewCount: number;
  @ApiProperty() visitsDone: number;
}
