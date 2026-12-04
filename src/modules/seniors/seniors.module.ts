import { Module } from '@nestjs/common';
import { CircleAccess } from './circle-access.service.js';
import { SeniorsController } from './seniors.controller.js';
import { SeniorsRepository } from './seniors.repository.js';
import { SeniorsService } from './seniors.service.js';

@Module({
  controllers: [SeniorsController],
  providers: [SeniorsService, SeniorsRepository, CircleAccess],
  exports: [CircleAccess],
})
export class SeniorsModule {}
