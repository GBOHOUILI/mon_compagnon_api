import { Module } from '@nestjs/common';
import { CompanionsController } from './companions.controller.js';
import { CompanionsRepository } from './companions.repository.js';
import { CompanionsService } from './companions.service.js';

@Module({
  controllers: [CompanionsController],
  providers: [CompanionsService, CompanionsRepository],
  exports: [CompanionsService],
})
export class CompanionsModule {}
