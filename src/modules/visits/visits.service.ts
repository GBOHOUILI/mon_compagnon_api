import { reviewOpenUntil } from '../reviews/review.rules.js';
import { userPhotoUrl } from '../../core/common/photo-url.js';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { AuthUser } from '../../core/common/auth/current-user.decorator.js';
import { CLOCK, type Clock } from '../../core/common/clock.js';
import { FieldCipher } from '../../core/crypto/field-cipher.js';
import type { Visit } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { BillingScheduler } from '../billing/billing.scheduler.js';
import {
  CompanionsService,
  maskPhone,
} from '../companions/companions.service.js';
import { SubscriptionsService } from '../plans/subscriptions.service.js';
import { CircleAccess } from '../seniors/circle-access.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { fitsAvailability } from './booking.rules.js';
import { MissionsRepository } from './missions.repository.js';
import { MissionsService } from './missions.service.js';
import { PhotosService } from './photos.service.js';
import type { BookVisitDto, ListVisitsQuery } from './dto/book-visit.dto.js';
import {
  type VisitWithCompanion,
  VisitsRepository,
} from './visits.repository.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export function familyView(v: VisitWithCompanion) {
  const { companion, ...visit } = v;
  return {
    id: visit.id,
    status: visit.status,
    kind: visit.kind,
    scheduledStart: visit.scheduledStart,
    scheduledEnd: visit.scheduledEnd,
    activity: visit.activity,
    checkInAt: visit.checkInAt,
    checkOutAt: visit.checkOutAt,
    cancelReason: visit.cancelReason,
    lateCancelFeeXof: visit.lateCancelFeeXof,
    reviewOpenUntil: reviewOpenUntil(visit),
    companion: {
      id: companion.id,
      firstName: companion.user.firstName,
      lastInitial: `${companion.user.lastName.charAt(0).toUpperCase()}.`,
      phone: maskPhone(companion.user.phone),
      photoUrl: userPhotoUrl(companion.user),
    },
  };
}

import { NotificationsService } from '../notifications/notifications.service.js';

@Injectable()
export class VisitsService {
  private readonly logger = new Logger('Visits');

  constructor(
    private readonly visits: VisitsRepository,
    private readonly access: CircleAccess,
    private readonly subscriptions: SubscriptionsService,
    private readonly companions: CompanionsService,
    private readonly settings: SettingsService,
    private readonly missions: MissionsService,
    private readonly missionsRepo: MissionsRepository,
    private readonly audit: AuditService,
    private readonly cipher: FieldCipher,
    private readonly photos: PhotosService,
    private readonly notifications: NotificationsService,
    @Inject(CLOCK) private readonly now: Clock,
    scheduler: BillingScheduler,
  ) {
    scheduler.onSuspended(async (seniorId) => {
      await this.cancelFuture(seniorId, 'Formule suspendue faute de paiement');
    });
  }

  /** No fee: the family did not choose it. Extra visits give their money back. */
  async cancelFuture(seniorId: string, reason: string): Promise<number> {
    const visits = await this.visits.futureIds(seniorId, this.now());
    let cancelled = 0;
    // One visit that fails must not leave the others booked.
    for (const { id } of visits)
      try {
        if (
          await this.missionsRepo.cancel(id, ['PLANNED', 'CONFIRMED'], {
            cancelReason: reason,
          })
        )
          cancelled += 1;
      } catch (e) {
        this.logger.error(`cancel visit ${id}: ${(e as Error).message}`);
      }
    return cancelled;
  }

  async book(seniorId: string, userId: string, dto: BookVisitDto) {
    const { circleId } = await this.access.require(seniorId, userId, {
      roles: ['HOLDER', 'MEMBER'],
    });
    const usage = await this.subscriptions.usage(seniorId);
    const sub = usage?.subscription;
    if (
      !sub ||
      (sub.status !== 'ACTIVE' && sub.status !== 'HOLDER_CALLED') ||
      !sub.currentPeriodStart ||
      !sub.currentPeriodEnd
    )
      throw new ConflictException('No active subscription');
    const companion = await this.companions.bookable(dto.companionId);
    if (!companion) throw new NotFoundException('Companion not found');

    const now = this.now();
    const lead = await this.settings.get('visitMinLeadHours');
    const ahead = await this.settings.get('visitMaxAheadDays');
    if (dto.start.getTime() < now.getTime() + lead * HOUR)
      throw new BadRequestException(
        `A visit is booked at least ${lead} h ahead`,
      );
    if (dto.start.getTime() > now.getTime() + ahead * DAY)
      throw new BadRequestException(
        `A visit is booked at most ${ahead} days ahead`,
      );
    const end = new Date(dto.start.getTime() + sub.plan.visitMinutes * 60_000);
    if (!fitsAvailability(dto.start, end, companion.slots))
      throw new ConflictException('Outside companion availability');

    const platformFee = await this.settings.get('extraVisitPlatformFeeXof');
    const visit = await this.visits.book({
      seniorId,
      circleId,
      companionId: companion.id,
      subscriptionId: sub.id,
      requestedBy: userId,
      start: dto.start,
      end,
      activity: dto.activity,
      period: {
        start: sub.currentPeriodStart,
        end: sub.currentPeriodEnd,
        included: sub.plan.visitsIncluded,
      },
      extraPriceXof: sub.plan.companionFeeXof + platformFee,
      now,
    });
    await this.notifications.visitRequested(visit.id);
    return visit;
  }

  async cancel(visitId: string, user: AuthUser, reason: string) {
    if (user.role === 'COMPANION') {
      await this.missions.own(visitId, user.id);
      const visit = this.cancelled(
        await this.missionsRepo.cancel(visitId, ['PLANNED', 'CONFIRMED'], {
          cancelledBy: user.id,
          cancelReason: reason,
        }),
      );
      await this.notifications.visitCancelled(visitId, true);
      return visit;
    }
    const visit = await this.visits.findById(visitId);
    if (!visit) throw new NotFoundException('Visit not found');
    const { circleId } = await this.access
      .require(visit.seniorId, user.id, { roles: ['HOLDER', 'MEMBER'] })
      .catch((e: unknown) => {
        throw e instanceof NotFoundException
          ? new NotFoundException('Visit not found')
          : e;
      });
    const now = this.now();
    const lateHours = await this.settings.get('lateCancelHours');
    const late =
      visit.status === 'CONFIRMED' &&
      visit.scheduledStart.getTime() - now.getTime() < lateHours * HOUR;
    const base = { cancelledBy: user.id, cancelReason: reason };
    if (!late) {
      const cancelled = this.cancelled(
        await this.missionsRepo.cancel(visitId, ['PLANNED', 'CONFIRMED'], base),
      );
      await this.notifications.visitCancelled(visitId, false);
      return cancelled;
    }

    const creditDays = await this.settings.get('visitCreditDays');
    const result = await this.visits.cancelLate(
      visitId,
      {
        ...base,
        lateCancelFeeXof: await this.settings.get('lateCancelFeeXof'),
        lateCancelCompanionShareXof: await this.settings.get(
          'lateCancelCompanionShareXof',
        ),
      },
      circleId,
      visit.kind === 'INCLUDED'
        ? new Date(now.getTime() + creditDays * DAY)
        : null,
    );
    if (result)
      await this.audit.record({
        actorId: user.id,
        action: 'visit.cancelled.late',
        entity: 'visit',
        entityId: visitId,
        metadata: { feeXof: result.lateCancelFeeXof },
      });
    const cancelled = this.cancelled(result);
    await this.notifications.visitCancelled(visitId, false);
    return cancelled;
  }

  async report(visitId: string, userId: string) {
    const visit = await this.visits.findById(visitId);
    if (!visit) throw new NotFoundException('Visit not found');
    await this.access.require(visit.seniorId, userId).catch((e: unknown) => {
      throw e instanceof NotFoundException
        ? new NotFoundException('Visit not found')
        : e;
    });
    const report = await this.missionsRepo.report(visitId);
    if (!report) throw new NotFoundException('No report for this visit');
    await this.audit.record({
      actorId: userId,
      action: 'visit.report.read',
      entity: 'visit',
      entityId: visitId,
    });
    return {
      visitId,
      text: this.cipher.decrypt(report.textEnc),
      checkInAt: visit.checkInAt,
      checkOutAt: visit.checkOutAt,
      createdAt: report.createdAt,
      photos: await this.photos.listFor(visitId, visit.seniorId),
    };
  }

  private cancelled(visit: Visit | null): Visit {
    if (!visit) throw new ConflictException('Visit can no longer be cancelled');
    return visit;
  }

  async list(seniorId: string, userId: string, query: ListVisitsQuery) {
    await this.access.require(seniorId, userId);
    return (await this.visits.listForSenior(seniorId, query)).map(familyView);
  }
}
