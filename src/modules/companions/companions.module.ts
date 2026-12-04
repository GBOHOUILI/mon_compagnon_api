import { Module } from '@nestjs/common';
import { CompanionsController } from './companions.controller.js';
import { CompanionsRepository } from './companions.repository.js';
import { CompanionsService } from './companions.service.js';
import { DocumentsController } from './documents.controller.js';
import { DocumentsRepository } from './documents.repository.js';
import { DocumentsService } from './documents.service.js';
import { VerificationRepository } from './verification.repository.js';
import { VerificationService } from './verification.service.js';

@Module({
  controllers: [CompanionsController, DocumentsController],
  providers: [
    CompanionsService,
    CompanionsRepository,
    DocumentsService,
    DocumentsRepository,
    VerificationService,
    VerificationRepository,
  ],
  exports: [CompanionsService, VerificationService],
})
export class CompanionsModule {}
