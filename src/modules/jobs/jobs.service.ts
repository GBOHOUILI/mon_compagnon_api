import {
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PgBoss } from 'pg-boss';
import type { Env } from '../../core/config/env.js';
import { BillingScheduler } from '../billing/billing.scheduler.js';
import { MailOutbox } from '../notifications/email/mail-outbox.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PayoutsService } from '../payouts/payouts.service.js';
import { RewardsService } from '../referrals/rewards.service.js';

const BILLING_TICK = 'billing-tick';
const PAYOUTS_WEEKLY = 'payouts-weekly';
const REWARDS_TICK = 'rewards-tick';
const NOTIFICATIONS_PURGE = 'notifications-purge';
const MAIL_OUTBOX = 'mail-outbox';

/** Scheduled work on pg-boss: the queue lives in Postgres, no Redis. */
@Injectable()
export class JobsService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger('Jobs');
  private boss?: PgBoss;

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly billing: BillingScheduler,
    private readonly payouts: PayoutsService,
    private readonly rewards: RewardsService,
    private readonly notifications: NotificationsService,
    private readonly outbox: MailOutbox,
  ) {}

  async onModuleInit() {
    if (this.config.get('JOBS_ENABLED', { infer: true }) !== 'true') return;
    this.boss = new PgBoss(this.config.get('DATABASE_URL', { infer: true }));
    this.boss.on('error', (e: Error) => this.logger.error(e.message));
    await this.boss.start();
    await this.boss.createQueue(BILLING_TICK);
    await this.boss.schedule(BILLING_TICK, '*/15 * * * *');
    await this.boss.work(BILLING_TICK, () => this.billing.tick(new Date()));
    this.logger.log('billing tick scheduled every 15 minutes');
    await this.boss.createQueue(REWARDS_TICK);
    await this.boss.schedule(REWARDS_TICK, '*/15 * * * *');
    await this.boss.work(REWARDS_TICK, () => this.rewards.tick(new Date()));
    // Monday 06:00 in Bénin (UTC+1, no daylight saving).
    await this.boss.createQueue(PAYOUTS_WEEKLY);
    await this.boss.schedule(PAYOUTS_WEEKLY, '0 5 * * 1');
    await this.boss.work(PAYOUTS_WEEKLY, async () => {
      await this.payouts.generate();
    });
    // Every night at 03:00 in Bénin.
    await this.boss.createQueue(NOTIFICATIONS_PURGE);
    await this.boss.schedule(NOTIFICATIONS_PURGE, '0 2 * * *');
    await this.boss.work(NOTIFICATIONS_PURGE, async () => {
      await this.notifications.purge(new Date());
    });
    await this.boss.createQueue(MAIL_OUTBOX);
    await this.boss.schedule(MAIL_OUTBOX, '* * * * *');
    await this.boss.work(MAIL_OUTBOX, async () => {
      await this.outbox.deliver(new Date());
    });
  }

  async onApplicationShutdown() {
    await this.boss?.stop();
  }
}
