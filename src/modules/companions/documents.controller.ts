import {
  Body,
  Controller,
  Get,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import {
  type AuthUser,
  CurrentUser,
} from '../../core/common/auth/current-user.decorator.js';
import { Roles } from '../../core/common/auth/roles.decorator.js';
import { MAX_UPLOAD_BYTES } from '../../core/storage/upload.js';
import { DocumentType, Role } from '../../generated/prisma/client.js';
import {
  DocumentsService,
  type UploadedFile as File,
} from './documents.service.js';
import {
  DocumentResponseDto,
  UploadDocumentDto,
} from './dto/upload-document.dto.js';

@ApiTags('companions')
@Roles(Role.COMPANION)
@Controller('companions/me/documents')
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  @Post()
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['type', 'file'],
      properties: {
        type: { type: 'string', enum: Object.values(DocumentType) },
        file: {
          type: 'string',
          format: 'binary',
          description: 'PDF, JPEG or PNG, 5 MB max',
        },
      },
    },
  })
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
    }),
  )
  upload(
    @Body() dto: UploadDocumentDto,
    @UploadedFile() file: File | undefined,
    @CurrentUser() user: AuthUser,
  ): Promise<DocumentResponseDto> {
    return this.documents.upload(user.id, dto.type, file);
  }

  @Get()
  list(@CurrentUser() user: AuthUser): Promise<DocumentResponseDto[]> {
    return this.documents.list(user.id);
  }
}
