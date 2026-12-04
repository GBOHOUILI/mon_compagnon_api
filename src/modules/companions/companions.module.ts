import { Module } from '@nestjs/common';
import { CompanionsController } from './companions.controller.js';
import { CompanionsRepository } from './companions.repository.js';
import { CompanionsService } from './companions.service.js';
import { DocumentsController } from './documents.controller.js';
import { DocumentsRepository } from './documents.repository.js';
import { DocumentsService } from './documents.service.js';

@Module({
  controllers: [CompanionsController, DocumentsController],
  providers: [
    CompanionsService,
    CompanionsRepository,
    DocumentsService,
    DocumentsRepository,
  ],
  exports: [CompanionsService],
})
export class CompanionsModule {}
