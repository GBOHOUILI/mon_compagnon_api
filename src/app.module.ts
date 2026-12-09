import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { type Env, validateEnv } from './core/config/env.js';
import { CryptoModule } from './core/crypto/crypto.module.js';
import { StorageModule } from './core/storage/storage.module.js';
import { PrismaModule } from './core/prisma/prisma.module.js';
import { AdminModule } from './modules/admin/admin.module.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { CompanionsModule } from './modules/companions/companions.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { SeniorsModule } from './modules/seniors/seniors.module.js';
import { ReviewsModule } from './modules/reviews/reviews.module.js';
import { ProfileModule } from './modules/profile/profile.module.js';
import { PublicModule } from './modules/public/public.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { MessagesModule } from './modules/messages/messages.module.js';
import { SurveysModule } from './modules/surveys/surveys.module.js';
import { UsersModule } from './modules/users/users.module.js';

import { ConsentsModule } from './modules/consents/consents.module.js';
import { PlansModule } from './modules/plans/plans.module.js';
import { WellbeingModule } from './modules/wellbeing/wellbeing.module.js';
import { LedgerModule } from './modules/ledger/ledger.module.js';
import { PaymentsModule } from './modules/payments/payments.module.js';
import { BillingModule } from './modules/billing/billing.module.js';
import { PayoutsModule } from './modules/payouts/payouts.module.js';
import { JobsModule } from './modules/jobs/jobs.module.js';
import { VisitsModule } from './modules/visits/visits.module.js';
import { SettingsModule } from './modules/settings/settings.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        throttlers: [{ ttl: 60_000, limit: 100 }],
        // The e2e suite logs in many times a minute.
        skipIf: () => config.get('NODE_ENV', { infer: true }) === 'test',
      }),
    }),
    PrismaModule,
    CryptoModule,
    StorageModule,
    HealthModule,
    AuditModule,
    SettingsModule,
    UsersModule,
    AdminModule,
    AuthModule,
    SeniorsModule,
    CompanionsModule,
    PlansModule,
    ConsentsModule,
    VisitsModule,
    WellbeingModule,
    LedgerModule,
    PaymentsModule,
    BillingModule,
    PayoutsModule,
    JobsModule,
    SurveysModule,
    MessagesModule,
    ProfileModule,
    PublicModule,
    NotificationsModule,
    ReviewsModule,
  ],
  // Registered before AuthModule's guard: throttling runs first.
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
