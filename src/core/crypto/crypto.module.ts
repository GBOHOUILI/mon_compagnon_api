import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import { FieldCipher } from './field-cipher.js';

@Global()
@Module({
  providers: [
    {
      provide: FieldCipher,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        new FieldCipher(config.get('DATA_ENCRYPTION_KEY', { infer: true })),
    },
  ],
  exports: [FieldCipher],
})
export class CryptoModule {}
