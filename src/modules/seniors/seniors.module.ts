import { Module } from '@nestjs/common';
import { CircleAccess } from './circle-access.service.js';
import { CircleController } from './circle.controller.js';
import { CircleRepository } from './circle.repository.js';
import { CircleService } from './circle.service.js';
import { SeniorsController } from './seniors.controller.js';
import { SeniorsRepository } from './seniors.repository.js';
import { SeniorsService } from './seniors.service.js';

@Module({
  controllers: [SeniorsController, CircleController],
  providers: [
    SeniorsService,
    SeniorsRepository,
    CircleAccess,
    CircleService,
    CircleRepository,
  ],
  exports: [CircleAccess],
})
export class SeniorsModule {}
