import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module.js';
import { AdminController } from './admin.controller.js';
import { AdminService } from './admin.service.js';
import { AdminGrantsRepository } from './admin-grants.repository.js';
import { AdminGrantsService } from './admin-grants.service.js';

@Module({
  imports: [UsersModule],
  controllers: [AdminController],
  providers: [AdminGrantsService, AdminGrantsRepository, AdminService],
  exports: [AdminGrantsService],
})
export class AdminModule {}
