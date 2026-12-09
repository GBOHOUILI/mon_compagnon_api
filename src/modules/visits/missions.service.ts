import { seniorPhotoUrl } from '../../core/common/photo-url.js';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CLOCK, type Clock } from '../../core/common/clock.js';
import { FieldCipher } from '../../core/crypto/field-cipher.js';
import type { Visit, VisitStatus } from '../../generated/prisma/client.js';
import { ConsentsService } from '../consents/consents.service.js';
import { CompanionsService } from '../companions/companions.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { evaluateAlerts } from '../wellbeing/alert.rules.js';
import { WellbeingRepository } from '../wellbeing/wellbeing.repository.js';
import type { CompleteVisitDto } from './dto/complete-visit.dto.js';
import type { ListVisitsQuery } from './dto/book-visit.dto.js';
import { type Mission, MissionsRepository } from './missions.repository.js';
import { PhotosRepository } from './photos.repository.js';

// The companion needs the address only for a visit they are going to.
const ADDRESS_VISIBLE: VisitStatus[] = ['CONFIRMED', 'IN_PROGRESS'];

import { NotificationsService } from '../notifications/notifications.service.js';

@Injectable()
export class MissionsService {
  constructor(
    private readonly missions: MissionsRepository,
    private readonly companions: CompanionsService,
    private readonly settings: SettingsService,
    private readonly cipher: FieldCipher,
    private readonly consents: ConsentsService,
    private readonly wellbeing: WellbeingRepository,
    private readonly photos: PhotosRepository,
    private readonly notifications: NotificationsService,
    @Inject(CLOCK) private readonly now: Clock,
  ) {}

  async list(userId: string, query: ListVisitsQuery) {
    const { id } = await this.companions.require(userId);
    const rows = await this.missions.list(id, query);
    const seniors = [...new Set(rows.map((m) => m.seniorId))];
    const wellbeing = new Set<string>();
    const photoConsent = new Set<string>();
    for (const s of seniors) {
      if (await this.consents.isActive(s, 'WELLBEING')) wellbeing.add(s);
      if (await this.consents.isActive(s, 'PHOTOS')) photoConsent.add(s);
    }
    // Only a visit in progress can still gain or lose a photo.
    const sent = await this.photos.list(
      rows
        .filter(
          (m) => m.status === 'IN_PROGRESS' && photoConsent.has(m.seniorId),
        )
        .map((m) => m.id),
    );
    const early = (await this.settings.get('checkInEarlyMinutes')) * 60_000;
    return rows.map((m) => ({
      ...this.view(m),
      wellbeingCheck: wellbeing.has(m.seniorId),
      photoConsent: photoConsent.has(m.seniorId),
      photos: sent.filter((p) => p.visitId === m.id).map(({ id }) => ({ id })),
      checkInFrom: new Date(m.scheduledStart.getTime() - early),
    }));
  }

  async accept(visitId: string, userId: string) {
    await this.own(visitId, userId);
    const visit = this.moved(
      await this.missions.transition(visitId, 'PLANNED', {
        status: 'CONFIRMED',
      }),
    );
    await this.notifications.visitAnswered(visitId, true);
    return visit;
  }

  async decline(visitId: string, userId: string, reason: string) {
    await this.own(visitId, userId);
    const visit = this.moved(
      await this.missions.cancel(visitId, ['PLANNED'], {
        cancelledBy: userId,
        cancelReason: reason,
      }),
    );
    await this.notifications.visitAnswered(visitId, false);
    return visit;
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

  async complete(visitId: string, userId: string, dto: CompleteVisitDto) {
    const visit = await this.own(visitId, userId);
    if (visit.status !== 'IN_PROGRESS')
      throw new ConflictException('Visit is not in progress');
    const consented = await this.consents.isActive(visit.seniorId, 'WELLBEING');
    if (consented && !dto.wellbeing)
      throw new BadRequestException('Wellbeing check required');
    if (!consented && dto.wellbeing)
      throw new BadRequestException('No wellbeing consent');
    const w = dto.wellbeing;
    const check = w
      ? {
          appetite: w.appetite,
          mood: w.mood,
          mobility: w.mobility,
          memory: w.memory,
          home: w.home,
          medsStock: w.medsStock,
          urgent: w.urgent,
          noteEnc: w.note ? this.cipher.encrypt(w.note) : null,
        }
      : null;
    const alerts = check
      ? evaluateAlerts(
          check,
          await this.wellbeing.lastChecks(visit.seniorId, 2),
        )
      : [];
    const done = this.moved(
      await this.missions.complete({
        visitId,
        seniorId: visit.seniorId,
        checkOutAt: this.now(),
        reportEnc: this.cipher.encrypt(dto.report),
        check,
        alerts,
      }),
    );
    await this.notifications.visitDone(visitId, alerts.length > 0);
    return done;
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
        photoUrl: seniorPhotoUrl(senior),
      },
    };
  }
}
