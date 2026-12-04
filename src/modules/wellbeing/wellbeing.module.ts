import { Module } from '@nestjs/common';
import { PlansModule } from '../plans/plans.module.js';
import { SeniorsModule } from '../seniors/seniors.module.js';
import { WellbeingController } from './wellbeing.controller.js';
import { WellbeingRepository } from './wellbeing.repository.js';
import { WellbeingService } from './wellbeing.service.js';

@Module({
  imports: [SeniorsModule, PlansModule],
  controllers: [WellbeingController],
  providers: [WellbeingService, WellbeingRepository],
  exports: [WellbeingRepository],
})
export class WellbeingModule {}
