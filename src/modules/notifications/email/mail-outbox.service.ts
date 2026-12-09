import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { beninDayStart } from '../../../core/common/benin-time.js';
import type { Env } from '../../../core/config/env.js';
import type { Notification } from '../../../generated/prisma/client.js';
import { SettingsService } from '../../settings/settings.service.js';
import { ALERT_KINDS, CATEGORY } from './email.categories.js';
import { EmailRepository } from './email.repository.js';
import { MAIL_SENDER, type MailSender } from './mail.sender.js';
import { notificationMail } from './mail.templates.js';
import { UnsubscribeToken } from './unsubscribe.token.js';

const BATCH = 50;
const MAX_ATTEMPTS = 5;
const HOUR = 3_600_000;

/** Sends the e-mail copies of bell lines that are due, within the daily quota. */
@Injectable()
export class MailOutbox {
  private readonly logger = new Logger('MailOutbox');

  constructor(
    private readonly repo: EmailRepository,
    private readonly settings: SettingsService,
    private readonly config: ConfigService<Env, true>,
    private readonly unsubscribe: UnsubscribeToken,
    @Inject(MAIL_SENDER) private readonly mailer: MailSender,
  ) {}

  /** Returns how many e-mails left. */
  async deliver(now: Date): Promise<number> {
    const quota = await this.settings.get('emailDailyQuota');
    const left = Math.min(
      BATCH,
      quota - (await this.repo.sentSince(beninDayStart(now))),
    );
    if (left <= 0) return 0;
    // Alerts first: when the quota runs short, the rest waits for tomorrow.
    const alerts = await this.repo.due(now, { in: ALERT_KINDS }, left);
    const others = await this.repo.due(
      now,
      { notIn: ALERT_KINDS },
      left - alerts.length,
    );
    let sent = 0;
    for (const row of [...alerts, ...others])
      if (await this.one(row, now)) sent += 1;
    return sent;
  }

  private async one(row: Notification, now: Date): Promise<boolean> {
    const user = await this.repo.user(row.userId);
    const category = CATEGORY[row.kind];
    const skip =
      category === undefined ||
      !user.email ||
      !user.emailVerifiedAt ||
      user.deletedAt !== null ||
      (category !== null && user.mutedEmail.includes(category)) ||
      // A message read in the meantime, or one already mailed this hour.
      (row.kind === 'MESSAGE' &&
        (row.readAt !== null ||
          (await this.repo.messageMailedSince(
            row.userId,
            row.seniorId,
            new Date(now.getTime() - HOUR),
          ))));
    if (skip) {
      await this.repo.settle(row.id, { emailStatus: 'SKIPPED' });
      return false;
    }
    const front = this.config.get('FRONT_ORIGIN', { infer: true });
    try {
      await this.mailer.send(
        notificationMail({
          to: user.email!,
          firstName: user.firstName,
          title: row.title,
          url: `${front}${row.link}`,
          unsubscribeUrl: category
            ? `${front}/desabonnement?t=${this.unsubscribe.sign(user.id, category)}`
            : null,
        }),
      );
    } catch (e) {
      const attempts = row.emailAttempts + 1;
      this.logger.warn(
        `notification ${row.id}, try ${attempts}: ${(e as Error).message}`,
      );
      await this.repo.settle(row.id, {
        emailAttempts: attempts,
        emailStatus: attempts >= MAX_ATTEMPTS ? 'FAILED' : 'PENDING',
        emailDueAt: new Date(now.getTime() + attempts * 5 * 60_000),
      });
      return false;
    }
    await this.repo.settle(row.id, { emailStatus: 'SENT', emailSentAt: now });
    return true;
  }
}
