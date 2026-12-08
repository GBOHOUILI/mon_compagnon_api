import { Module } from '@nestjs/common';
import { CompanionsModule } from '../companions/companions.module.js';
import { UsersModule } from '../users/users.module.js';
import { AdminController } from './admin.controller.js';
import { AdminService } from './admin.service.js';
import { OverviewController } from './overview.controller.js';
import { OverviewRepository } from './overview.repository.js';
import { OverviewService } from './overview.service.js';
import { VerificationsController } from './verifications.controller.js';
import { AdminGrantsRepository } from './admin-grants.repository.js';
import { AdminGrantsService } from './admin-grants.service.js';

@Module({
  imports: [UsersModule, CompanionsModule],
  controllers: [AdminController, OverviewController, VerificationsController],
  providers: [
    AdminGrantsService,
    AdminGrantsRepository,
    AdminService,
    OverviewService,
    OverviewRepository,
  ],
  exports: [AdminGrantsService],
})
export class AdminModule {}
