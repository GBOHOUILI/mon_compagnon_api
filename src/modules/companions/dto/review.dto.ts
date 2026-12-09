import { ApiProperty } from '@nestjs/swagger';
import {
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import {
  DocumentStatus,
  DocumentType,
  VerificationStatus,
} from '../../../generated/prisma/client.js';

export class VerificationQueueQuery {
  @ApiProperty({ enum: VerificationStatus, required: false })
  @IsOptional()
  @IsEnum(VerificationStatus)
  status?: VerificationStatus;
}

export class DocumentDecisionDto {
  @ApiProperty({ enum: ['ACCEPT', 'REJECT'] })
  @IsIn(['ACCEPT', 'REJECT'])
  decision: 'ACCEPT' | 'REJECT';
  @ApiProperty({ required: false, description: 'Required to reject' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  reason?: string;
}

export class CompanionDecisionDto {
  @ApiProperty({ enum: ['VERIFY', 'REJECT', 'SUSPEND'] })
  @IsIn(['VERIFY', 'REJECT', 'SUSPEND'])
  decision: 'VERIFY' | 'REJECT' | 'SUSPEND';
  @ApiProperty({
    required: false,
    description: 'Required to reject or suspend',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  reason?: string;
}

export class QueueDocumentDto {
  @ApiProperty() id: string;
  @ApiProperty({ enum: DocumentType }) type: DocumentType;
  @ApiProperty({ enum: DocumentStatus }) status: DocumentStatus;
}

export class QueueItemDto {
  @ApiProperty() companionId: string;
  @ApiProperty() firstName: string;
  @ApiProperty() lastName: string;
  @ApiProperty() city: string;
  @ApiProperty({ enum: VerificationStatus }) status: VerificationStatus;
  @ApiProperty() submittedAt: Date;
  @ApiProperty({ type: [QueueDocumentDto] }) documents: QueueDocumentDto[];
  @ApiProperty({ nullable: true }) photoUrl: string | null;
}
