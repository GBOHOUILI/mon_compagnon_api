import { Module } from '@nestjs/common';
import { CLOCK } from '../../core/common/clock.js';
import { AuthModule } from '../auth/auth.module.js';
import { LedgerModule } from '../ledger/ledger.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { SeniorsModule } from '../seniors/seniors.module.js';
import { BillingRepository } from './billing.repository.js';
import { PotController } from './pot.controller.js';
import { PotService } from './pot.service.js';

@Module({
  imports: [AuthModule, LedgerModule, PaymentsModule, SeniorsModule],
  controllers: [PotController],
  providers: [
    PotService,
    BillingRepository,
    { provide: CLOCK, useValue: () => new Date() },
  ],
})
export class BillingModule {}
