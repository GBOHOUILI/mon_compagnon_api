import { Module } from '@nestjs/common';
import { BillingModule } from '../billing/billing.module.js';
import { JobsService } from './jobs.service.js';

@Module({
  imports: [BillingModule],
  providers: [JobsService],
})
export class JobsModule {}
