import { Module } from '@nestjs/common';
import { CLOCK } from '../../core/common/clock.js';
import { BillingModule } from '../billing/billing.module.js';
import { CompanionsModule } from '../companions/companions.module.js';
import { ConsentsModule } from '../consents/consents.module.js';
import { LedgerModule } from '../ledger/ledger.module.js';
import { WellbeingModule } from '../wellbeing/wellbeing.module.js';
import { PlansModule } from '../plans/plans.module.js';
import { SeniorsModule } from '../seniors/seniors.module.js';
import { MissionsController } from './missions.controller.js';
import { MissionsRepository } from './missions.repository.js';
import { MissionsService } from './missions.service.js';
import { VisitActionsController } from './visit-actions.controller.js';
import { VisitsController } from './visits.controller.js';
import { VisitsRepository } from './visits.repository.js';
import { VisitsService } from './visits.service.js';

@Module({
  imports: [
    SeniorsModule,
    PlansModule,
    CompanionsModule,
    ConsentsModule,
    WellbeingModule,
    LedgerModule,
    BillingModule,
  ],
  controllers: [VisitsController, MissionsController, VisitActionsController],
  providers: [
    VisitsService,
    VisitsRepository,
    MissionsService,
    MissionsRepository,
    { provide: CLOCK, useValue: () => new Date() },
  ],
})
export class VisitsModule {}
