import { Module } from '@nestjs/common';
import { AdminModule } from '../admin/admin.module.js';
import { MessagesModule } from '../messages/messages.module.js';
import { SeniorsModule } from '../seniors/seniors.module.js';
import { UsersModule } from '../users/users.module.js';
import { ProfileController } from './profile.controller.js';
import { ProfileRepository } from './profile.repository.js';
import { ProfileService } from './profile.service.js';

@Module({
  imports: [SeniorsModule, MessagesModule, AdminModule, UsersModule],
  controllers: [ProfileController],
  providers: [ProfileService, ProfileRepository],
})
export class ProfileModule {}
