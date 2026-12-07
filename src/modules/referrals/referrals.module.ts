import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module.js';
import { ReferralsController } from './referrals.controller.js';
import { ReferralsRepository } from './referrals.repository.js';
import { ReferralsService } from './referrals.service.js';
import { RewardsRepository } from './rewards.repository.js';
import { RewardsService } from './rewards.service.js';

@Module({
  imports: [UsersModule],
  controllers: [ReferralsController],
  providers: [
    ReferralsService,
    ReferralsRepository,
    RewardsService,
    RewardsRepository,
  ],
  exports: [ReferralsService, RewardsService],
})
export class ReferralsModule {}
