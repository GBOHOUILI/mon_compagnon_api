import { Module } from '@nestjs/common';
import { WellbeingRepository } from './wellbeing.repository.js';

@Module({
  providers: [WellbeingRepository],
  exports: [WellbeingRepository],
})
export class WellbeingModule {}
