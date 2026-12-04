import { ApiProperty } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import {
  DocumentStatus,
  DocumentType,
} from '../../../generated/prisma/client.js';

export class UploadDocumentDto {
  @ApiProperty({ enum: DocumentType }) @IsEnum(DocumentType) type: DocumentType;
}

export class DocumentResponseDto {
  @ApiProperty() id: string;
  @ApiProperty({ enum: DocumentType }) type: DocumentType;
  @ApiProperty({ enum: DocumentStatus }) status: DocumentStatus;
  @ApiProperty({ nullable: true }) rejectReason: string | null;
  @ApiProperty() createdAt: Date;
}
