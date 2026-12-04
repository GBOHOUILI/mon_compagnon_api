import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CLOCK, type Clock } from '../../core/common/clock.js';
import { FieldCipher } from '../../core/crypto/field-cipher.js';
import type { Visit, VisitStatus } from '../../generated/prisma/client.js';
import { CompanionsService } from '../companions/companions.service.js';
import { SettingsService } from '../settings/settings.service.js';
import type { ListVisitsQuery } from './dto/book-visit.dto.js';
import { type Mission, MissionsRepository } from './missions.repository.js';

// The companion needs the address only for a visit they are going to.
const ADDRESS_VISIBLE: VisitStatus[] = ['CONFIRMED', 'IN_PROGRESS'];

@Injectable()
export class MissionsService {
  constructor(
    private readonly missions: MissionsRepository,
    private readonly companions: CompanionsService,
    private readonly settings: SettingsService,
    private readonly cipher: FieldCipher,
    @Inject(CLOCK) private readonly now: Clock,
  ) {}

  async list(userId: string, query: ListVisitsQuery) {
    const { id } = await this.companions.require(userId);
    return (await this.missions.list(id, query)).map((m) => this.view(m));
  }

  async accept(visitId: string, userId: string) {
    await this.own(visitId, userId);
    return this.moved(
      await this.missions.transition(visitId, 'PLANNED', {
        status: 'CONFIRMED',
      }),
    );
  }

  async decline(visitId: string, userId: string, reason: string) {
    await this.own(visitId, userId);
    return this.moved(
      await this.missions.cancel(visitId, ['PLANNED'], {
        cancelledBy: userId,
        cancelReason: reason,
      }),
    );
  }

  async checkIn(visitId: string, userId: string) {
    const visit = await this.own(visitId, userId);
    const now = this.now();
    const early = await this.settings.get('checkInEarlyMinutes');
    const opens = visit.scheduledStart.getTime() - early * 60_000;
    if (
      visit.status !== 'CONFIRMED' ||
      now.getTime() < opens ||
      now > visit.scheduledEnd
    )
      throw new ConflictException('Check-in is not open for this visit');
    return this.moved(
      await this.missions.transition(visitId, 'CONFIRMED', {
        status: 'IN_PROGRESS',
        checkInAt: now,
      }),
    );
  }

  /** The caller's own visit; any other id is "not found". */
  async own(visitId: string, userId: string): Promise<Visit> {
    const { id } = await this.companions.require(userId);
    const visit = await this.missions.find(visitId, id);
    if (!visit) throw new NotFoundException('Visit not found');
    return visit;
  }

  private moved(visit: Visit | null): Visit {
    if (!visit)
      throw new ConflictException('Visit is not in the expected state');
    return visit;
  }

  private view({ senior, ...v }: Mission) {
    return {
      id: v.id,
      status: v.status,
      scheduledStart: v.scheduledStart,
      scheduledEnd: v.scheduledEnd,
      activity: v.activity,
      checkInAt: v.checkInAt,
      checkOutAt: v.checkOutAt,
      senior: {
        id: senior.id,
        firstName: senior.firstName,
        lastInitial: `${senior.lastName.charAt(0).toUpperCase()}.`,
        city: senior.city,
        district: senior.district,
        address:
          ADDRESS_VISIBLE.includes(v.status) && senior.addressEnc
            ? this.cipher.decrypt(senior.addressEnc)
            : null,
      },
    };
  }
}
