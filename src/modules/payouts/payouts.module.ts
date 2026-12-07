import { Module } from '@nestjs/common';
import { CLOCK } from '../../core/common/clock.js';
import { AuthModule } from '../auth/auth.module.js';
import { LedgerModule } from '../ledger/ledger.module.js';
import { ReferralsModule } from '../referrals/referrals.module.js';
import { RewardsService } from '../referrals/rewards.service.js';
import { PayoutsController } from './payouts.controller.js';
import { PayoutsRepository } from './payouts.repository.js';
import { PayoutsService } from './payouts.service.js';

@Module({
  imports: [AuthModule, LedgerModule, ReferralsModule],
  controllers: [PayoutsController],
  providers: [
    PayoutsService,
    PayoutsRepository,
    { provide: CLOCK, useValue: () => new Date() },
  ],
  exports: [PayoutsService],
})
export class PayoutsModule {
  // Wired here, not in the referrals module: auth imports referrals and
  // payouts imports auth, so referrals cannot import payouts.
  constructor(payouts: PayoutsService, rewards: RewardsService) {
    payouts.onDrafted((payout, tx) => rewards.attachToPayoutIn(tx, payout));
    payouts.onSent((payout, tx) => rewards.paidWithPayoutIn(tx, payout));
  }
}
