import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../core/config/env.js';
import { LedgerModule } from '../ledger/ledger.module.js';
import { AdminPaymentsController } from './admin-payments.controller.js';
import { PaymentsController } from './payments.controller.js';
import { PaymentsRepository } from './payments.repository.js';
import { PaymentsService } from './payments.service.js';
import { FakeProvider } from './providers/fake.provider.js';
import { KkiapayProvider } from './providers/kkiapay.provider.js';
import { PAYMENT_PROVIDER } from './providers/payment.provider.js';

@Module({
  imports: [LedgerModule],
  controllers: [PaymentsController, AdminPaymentsController],
  providers: [
    PaymentsService,
    PaymentsRepository,
    {
      provide: PAYMENT_PROVIDER,
      inject: [ConfigService],
      // null: online payments switched off.
      useFactory: (config: ConfigService<Env, true>) =>
        config.get('PAYMENT_PROVIDER', { infer: true }) === 'none'
          ? null
          : config.get('PAYMENT_PROVIDER', { infer: true }) === 'kkiapay'
            ? new KkiapayProvider({
                publicKey:
                  config.get('KKIAPAY_PUBLIC_KEY', { infer: true }) ?? '',
                privateKey:
                  config.get('KKIAPAY_PRIVATE_KEY', { infer: true }) ?? '',
                secretKey:
                  config.get('KKIAPAY_SECRET_KEY', { infer: true }) ?? '',
                sandbox:
                  config.get('KKIAPAY_SANDBOX', { infer: true }) === 'true',
              })
            : new FakeProvider(),
    },
  ],
  exports: [PaymentsService],
})
export class PaymentsModule {}
