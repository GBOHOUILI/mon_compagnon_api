import { Module } from '@nestjs/common';
import { CLOCK } from '../../core/common/clock.js';
import { CompanionsModule } from '../companions/companions.module.js';
import { PlansModule } from '../plans/plans.module.js';
import { SeniorsModule } from '../seniors/seniors.module.js';
import { VisitsController } from './visits.controller.js';
import { VisitsRepository } from './visits.repository.js';
import { VisitsService } from './visits.service.js';

@Module({
  imports: [SeniorsModule, PlansModule, CompanionsModule],
  controllers: [VisitsController],
  providers: [
    VisitsService,
    VisitsRepository,
    { provide: CLOCK, useValue: () => new Date() },
  ],
})
export class VisitsModule {}
