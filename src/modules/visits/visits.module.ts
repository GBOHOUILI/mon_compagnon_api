import { Module } from '@nestjs/common';
import { CLOCK } from '../../core/common/clock.js';
import { BillingModule } from '../billing/billing.module.js';
import { CompanionsModule } from '../companions/companions.module.js';
import { ConsentsModule } from '../consents/consents.module.js';
import { ConsentsService } from '../consents/consents.service.js';
import { LedgerModule } from '../ledger/ledger.module.js';
import { WellbeingModule } from '../wellbeing/wellbeing.module.js';
import { PlansModule } from '../plans/plans.module.js';
import { SeniorsModule } from '../seniors/seniors.module.js';
import { MissionsController } from './missions.controller.js';
import { MissionsRepository } from './missions.repository.js';
import { MissionsService } from './missions.service.js';
import { PhotosController } from './photos.controller.js';
import { PhotosRepository } from './photos.repository.js';
import { PhotosService } from './photos.service.js';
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
  controllers: [
    VisitsController,
    MissionsController,
    VisitActionsController,
    PhotosController,
  ],
  providers: [
    VisitsService,
    VisitsRepository,
    MissionsService,
    MissionsRepository,
    PhotosService,
    PhotosRepository,
    { provide: CLOCK, useValue: () => new Date() },
  ],
})
export class VisitsModule {
  // Wired here: visits imports consents, so consents cannot import visits.
  constructor(consents: ConsentsService, photos: PhotosService) {
    consents.onRevoked(async (seniorId, type) => {
      if (type === 'PHOTOS') await photos.deleteForSenior(seniorId);
    });
  }
}
