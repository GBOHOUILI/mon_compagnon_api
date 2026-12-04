import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import { FieldCipher } from '../crypto/field-cipher.js';
import { FILE_STORAGE, LocalFileStorage } from './file-storage.js';

@Global()
@Module({
  providers: [
    {
      provide: FILE_STORAGE,
      inject: [ConfigService, FieldCipher],
      useFactory: (config: ConfigService<Env, true>, cipher: FieldCipher) =>
        new LocalFileStorage(
          config.get('STORAGE_DIR', { infer: true }),
          cipher,
        ),
    },
  ],
  exports: [FILE_STORAGE],
})
export class StorageModule {}
