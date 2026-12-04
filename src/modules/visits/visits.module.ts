import { Module } from '@nestjs/common';
import { CLOCK } from '../../core/common/clock.js';
import { CompanionsModule } from '../companions/companions.module.js';
import { PlansModule } from '../plans/plans.module.js';
import { SeniorsModule } from '../seniors/seniors.module.js';
import { MissionsController } from './missions.controller.js';
import { MissionsRepository } from './missions.repository.js';
import { MissionsService } from './missions.service.js';
import { VisitsController } from './visits.controller.js';
import { VisitsRepository } from './visits.repository.js';
import { VisitsService } from './visits.service.js';

@Module({
  imports: [SeniorsModule, PlansModule, CompanionsModule],
  controllers: [VisitsController, MissionsController],
  providers: [
    VisitsService,
    VisitsRepository,
    MissionsService,
    MissionsRepository,
    { provide: CLOCK, useValue: () => new Date() },
  ],
})
export class VisitsModule {}
