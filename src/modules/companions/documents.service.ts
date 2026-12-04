import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  FILE_STORAGE,
  type FileStorage,
} from '../../core/storage/file-storage.js';
import { detectFileType } from '../../core/storage/upload.js';
import type {
  DocumentType,
  VerificationDocument,
} from '../../generated/prisma/client.js';
import { CompanionsRepository } from './companions.repository.js';
import { DocumentsRepository } from './documents.repository.js';
import type { DocumentResponseDto } from './dto/upload-document.dto.js';

export interface UploadedFile {
  buffer: Buffer;
  size: number;
}

@Injectable()
export class DocumentsService {
  constructor(
    private readonly documents: DocumentsRepository,
    private readonly companions: CompanionsRepository,
    @Inject(FILE_STORAGE) private readonly storage: FileStorage,
  ) {}

  async upload(
    userId: string,
    type: DocumentType,
    file: UploadedFile | undefined,
  ): Promise<DocumentResponseDto> {
    if (!file) throw new BadRequestException('file is required');
    const contentType = detectFileType(file.buffer);
    if (!contentType)
      throw new BadRequestException('File must be a PDF, JPEG or PNG');
    const profile = await this.companions.findByUser(userId);
    if (!profile) throw new ConflictException('Create your profile first');

    const previous = await this.documents.findOfType(profile.id, type);
    const storageKey = `verification/${profile.id}/${randomUUID()}`;
    await this.storage.put(storageKey, file.buffer);
    let doc: VerificationDocument;
    try {
      doc = await this.documents.replace(
        {
          companionId: profile.id,
          type,
          storageKey,
          contentType,
          sizeBytes: file.size,
        },
        previous?.id ?? null,
      );
    } catch (e) {
      await this.storage.delete(storageKey);
      throw e;
    }
    if (previous) await this.storage.delete(previous.storageKey);
    return toResponse(doc);
  }

  async list(userId: string): Promise<DocumentResponseDto[]> {
    const profile = await this.companions.findByUser(userId);
    if (!profile) return [];
    return (await this.documents.list(profile.id)).map(toResponse);
  }
}

function toResponse(d: VerificationDocument): DocumentResponseDto {
  return {
    id: d.id,
    type: d.type,
    status: d.status,
    rejectReason: d.rejectReason,
    createdAt: d.createdAt,
  };
}
