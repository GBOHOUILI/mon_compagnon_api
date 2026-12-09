import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../core/config/env.js';
import { EmailController } from './email/email.controller.js';
import { EmailRepository } from './email/email.repository.js';
import { EmailService } from './email/email.service.js';
import { MailOutbox } from './email/mail-outbox.service.js';
import {
  BrevoMailSender,
  ConsoleMailSender,
  MAIL_SENDER,
  MemoryMailSender,
} from './email/mail.sender.js';
import { UnsubscribeToken } from './email/unsubscribe.token.js';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsRepository } from './notifications.repository.js';
import { NotificationsService } from './notifications.service.js';

// Global: every domain reports its events here without import cycles.
@Global()
@Module({
  controllers: [NotificationsController, EmailController],
  providers: [
    NotificationsService,
    NotificationsRepository,
    EmailService,
    EmailRepository,
    MailOutbox,
    {
      provide: MAIL_SENDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => {
        const provider = config.get('MAIL_PROVIDER', { infer: true });
        if (provider === 'memory') return new MemoryMailSender();
        if (provider === 'brevo')
          return new BrevoMailSender(
            config.get('MAIL_API_KEY', { infer: true })!,
            {
              email: config.get('MAIL_FROM', { infer: true })!,
              name: config.get('MAIL_FROM_NAME', { infer: true }),
            },
          );
        return new ConsoleMailSender();
      },
    },
    {
      provide: UnsubscribeToken,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        new UnsubscribeToken(config.get('OTP_PEPPER', { infer: true })),
    },
  ],
  // MAIL_SENDER: login codes go out at once, not through the outbox.
  exports: [NotificationsService, MailOutbox, MAIL_SENDER],
})
export class NotificationsModule {}
