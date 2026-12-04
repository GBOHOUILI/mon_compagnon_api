import { Module } from '@nestjs/common';
import { CLOCK } from '../../core/common/clock.js';
import { CircleAccess } from './circle-access.service.js';
import { CircleController } from './circle.controller.js';
import { CircleRepository } from './circle.repository.js';
import { CircleService } from './circle.service.js';
import { InvitationsController } from './invitations.controller.js';
import { InvitationsRepository } from './invitations.repository.js';
import { InvitationsService } from './invitations.service.js';
import { MedicationsController } from './medications.controller.js';
import { MedicationsRepository } from './medications.repository.js';
import { MedicationsService } from './medications.service.js';
import { SeniorsController } from './seniors.controller.js';
import { SeniorsRepository } from './seniors.repository.js';
import { SeniorsService } from './seniors.service.js';

@Module({
  controllers: [
    SeniorsController,
    CircleController,
    InvitationsController,
    MedicationsController,
  ],
  providers: [
    SeniorsService,
    SeniorsRepository,
    CircleAccess,
    CircleService,
    CircleRepository,
    InvitationsService,
    InvitationsRepository,
    MedicationsService,
    MedicationsRepository,
    { provide: CLOCK, useValue: () => new Date() },
  ],
  exports: [CircleAccess],
})
export class SeniorsModule {}
