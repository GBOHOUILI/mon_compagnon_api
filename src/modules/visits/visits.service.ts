import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CLOCK, type Clock } from '../../core/common/clock.js';
import {
  CompanionsService,
  maskPhone,
} from '../companions/companions.service.js';
import { SubscriptionsService } from '../plans/subscriptions.service.js';
import { CircleAccess } from '../seniors/circle-access.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { fitsAvailability } from './booking.rules.js';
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
    companion: {
      id: companion.id,
      firstName: companion.user.firstName,
      lastInitial: `${companion.user.lastName.charAt(0).toUpperCase()}.`,
      phone: maskPhone(companion.user.phone),
    },
  };
}

@Injectable()
export class VisitsService {
  constructor(
    private readonly visits: VisitsRepository,
    private readonly access: CircleAccess,
    private readonly subscriptions: SubscriptionsService,
    private readonly companions: CompanionsService,
    private readonly settings: SettingsService,
    @Inject(CLOCK) private readonly now: Clock,
  ) {}

  async book(seniorId: string, userId: string, dto: BookVisitDto) {
    const { circleId } = await this.access.require(seniorId, userId, {
      roles: ['HOLDER', 'MEMBER'],
    });
    const usage = await this.subscriptions.usage(seniorId);
    const sub = usage?.subscription;
    if (
      !sub ||
      sub.status !== 'ACTIVE' ||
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
      now,
    });
    if (!visit) throw new ConflictException('No visit left this period');
    return visit;
  }

  async list(seniorId: string, userId: string, query: ListVisitsQuery) {
    await this.access.require(seniorId, userId);
    return (await this.visits.listForSenior(seniorId, query)).map(familyView);
  }
}
