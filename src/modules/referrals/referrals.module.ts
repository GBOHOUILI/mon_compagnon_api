import { Module } from '@nestjs/common';
import { CLOCK } from '../../core/common/clock.js';
import { LedgerModule } from '../ledger/ledger.module.js';
import { UsersModule } from '../users/users.module.js';
import { ReferralsController } from './referrals.controller.js';
import { ReferralsRepository } from './referrals.repository.js';
import { ReferralsService } from './referrals.service.js';
import { RewardsController } from './rewards.controller.js';
import { RewardsRepository } from './rewards.repository.js';
import { RewardsService } from './rewards.service.js';

@Module({
  imports: [UsersModule, LedgerModule],
  controllers: [ReferralsController, RewardsController],
  providers: [
    ReferralsService,
    ReferralsRepository,
    RewardsService,
    RewardsRepository,
    { provide: CLOCK, useValue: () => new Date() },
  ],
  exports: [ReferralsService, RewardsService],
})
export class ReferralsModule {}
