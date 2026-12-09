import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { FieldCipher } from '../../core/crypto/field-cipher.js';
import type {
  AlertRule,
  AlertStatus,
  WellbeingAlert,
} from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { SubscriptionsService } from '../plans/subscriptions.service.js';
import { CircleAccess } from '../seniors/circle-access.service.js';
import { WellbeingRepository } from './wellbeing.repository.js';

const HISTORY = 20;
// Safety before revenue: URGENT reaches every family, whatever the plan.
const ALWAYS: AlertRule[] = ['URGENT'];
const ALL: AlertRule[] = ['URGENT', 'TWO_DROPS', 'SHARP_DROP'];

const alertView = (a: WellbeingAlert) => ({
  id: a.id,
  seniorId: a.seniorId,
  rule: a.rule,
  indicator: a.indicator,
  origin: a.origin,
  status: a.status,
  resolutionNote: a.resolutionNote,
  createdAt: a.createdAt,
});

import { NotificationsService } from '../notifications/notifications.service.js';

@Injectable()
export class WellbeingService {
  constructor(
    private readonly wellbeing: WellbeingRepository,
    private readonly access: CircleAccess,
    private readonly subscriptions: SubscriptionsService,
    private readonly cipher: FieldCipher,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  async checks(seniorId: string, userId: string) {
    await this.allowed(seniorId, userId);
    const history = await this.subscriptions.hasWellbeingHistory(seniorId);
    const rows = await this.wellbeing.lastChecks(
      seniorId,
      history ? HISTORY : 1,
    );
    await this.audit.record({
      actorId: userId,
      action: 'health.wellbeing.read',
      entity: 'senior',
      entityId: seniorId,
    });
    return {
      history,
      checks: rows.map(({ noteEnc, ...c }) => ({
        visitId: c.visitId,
        createdAt: c.createdAt,
        appetite: c.appetite,
        mood: c.mood,
        mobility: c.mobility,
        memory: c.memory,
        home: c.home,
        medsStock: c.medsStock,
        urgent: c.urgent,
        note: noteEnc ? this.cipher.decrypt(noteEnc) : null,
      })),
    };
  }

  async alerts(seniorId: string, userId: string) {
    await this.allowed(seniorId, userId);
    return (
      await this.wellbeing.alertsForSenior(
        seniorId,
        await this.rulesFor(seniorId),
      )
    ).map(alertView);
  }

  /** Open to the whole circle, the senior included: asking for help needs no right. */
  async raise(seniorId: string, userId: string) {
    const { role } = await this.access.require(seniorId, userId);
    const open = await this.wellbeing.openRaised(seniorId);
    if (open) return alertView(open);
    const alert = await this.wellbeing.raise(
      seniorId,
      role === 'SENIOR' ? 'SENIOR' : 'FAMILY',
      userId,
    );
    await this.audit.record({
      actorId: userId,
      action: 'alert.raised',
      entity: 'senior',
      entityId: seniorId,
    });
    await this.notifications.urgentRaised(seniorId, userId);
    return alertView(alert);
  }

  async acknowledge(alertId: string, userId: string) {
    const alert = await this.wellbeing.findAlert(alertId);
    const notFound = new NotFoundException('Alert not found');
    if (!alert) throw notFound;
    await this.allowed(alert.seniorId, userId).catch((e: unknown) => {
      throw e instanceof NotFoundException ? notFound : e;
    });
    if (!(await this.rulesFor(alert.seniorId)).includes(alert.rule))
      throw notFound;
    return alertView(
      this.moved(
        await this.wellbeing.handle(alertId, ['OPEN'], 'ACKNOWLEDGED', userId),
      ),
    );
  }

  async all(status?: AlertStatus) {
    const alerts = await this.wellbeing.alerts(status);
    const seniors = await this.wellbeing.seniorNames([
      ...new Set(alerts.map((a) => a.seniorId)),
    ]);
    const byId = new Map(seniors.map(({ id, ...name }) => [id, name]));
    return alerts.map((a) => ({
      ...alertView(a),
      senior: byId.get(a.seniorId) ?? null,
    }));
  }

  async resolve(alertId: string, actorId: string, note: string) {
    if (!(await this.wellbeing.findAlert(alertId)))
      throw new NotFoundException('Alert not found');
    return alertView(
      this.moved(
        await this.wellbeing.handle(
          alertId,
          ['OPEN', 'ACKNOWLEDGED'],
          'RESOLVED',
          actorId,
          note,
        ),
      ),
    );
  }

  private async rulesFor(seniorId: string): Promise<AlertRule[]> {
    return (await this.subscriptions.hasWellbeingHistory(seniorId))
      ? ALL
      : ALWAYS;
  }

  private async allowed(seniorId: string, userId: string) {
    const m = await this.access.require(seniorId, userId);
    if (!m.canSeeWellbeing)
      throw new ForbiddenException('Not allowed to see the wellbeing signal');
  }

  private moved(alert: WellbeingAlert | null): WellbeingAlert {
    if (!alert) throw new ConflictException('Alert already handled');
    return alert;
  }
}
