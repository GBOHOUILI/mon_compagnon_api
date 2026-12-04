import { Module } from '@nestjs/common';
import { AdminGrantsRepository } from './admin-grants.repository.js';
import { AdminGrantsService } from './admin-grants.service.js';

@Module({
  providers: [AdminGrantsService, AdminGrantsRepository],
  exports: [AdminGrantsService],
})
export class AdminModule {}
