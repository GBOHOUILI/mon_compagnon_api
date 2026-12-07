import { Module } from '@nestjs/common';
import { CLOCK } from '../../core/common/clock.js';
import { AuthModule } from '../auth/auth.module.js';
import { LedgerModule } from '../ledger/ledger.module.js';
import { PayoutsController } from './payouts.controller.js';
import { PayoutsRepository } from './payouts.repository.js';
import { PayoutsService } from './payouts.service.js';

@Module({
  imports: [AuthModule, LedgerModule],
  controllers: [PayoutsController],
  providers: [
    PayoutsService,
    PayoutsRepository,
    { provide: CLOCK, useValue: () => new Date() },
  ],
  exports: [PayoutsService],
})
export class PayoutsModule {}
