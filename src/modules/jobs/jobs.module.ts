import { Module } from '@nestjs/common';
import { BillingModule } from '../billing/billing.module.js';
import { PayoutsModule } from '../payouts/payouts.module.js';
import { JobsService } from './jobs.service.js';

@Module({
  imports: [BillingModule, PayoutsModule],
  providers: [JobsService],
})
export class JobsModule {}
