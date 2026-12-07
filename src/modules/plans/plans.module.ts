import { BillingModule } from '../billing/billing.module.js';
import { Module } from '@nestjs/common';
import { CLOCK } from '../../core/common/clock.js';
import { ReferralsModule } from '../referrals/referrals.module.js';
import { SeniorsModule } from '../seniors/seniors.module.js';
import { PlansController } from './plans.controller.js';
import { PlansRepository } from './plans.repository.js';
import { PlansService } from './plans.service.js';
import { SubscriptionsRepository } from './subscriptions.repository.js';
import { SubscriptionsService } from './subscriptions.service.js';

@Module({
  imports: [SeniorsModule, BillingModule, ReferralsModule],
  controllers: [PlansController],
  providers: [
    PlansService,
    PlansRepository,
    SubscriptionsService,
    SubscriptionsRepository,
    { provide: CLOCK, useValue: () => new Date() },
  ],
  exports: [SubscriptionsService],
})
export class PlansModule {}
