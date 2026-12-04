import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import { FieldCipher } from '../crypto/field-cipher.js';
import { FILE_STORAGE, LocalFileStorage } from './file-storage.js';
import { S3FileStorage } from './s3-file-storage.js';

@Global()
@Module({
  providers: [
    {
      provide: FILE_STORAGE,
      inject: [ConfigService, FieldCipher],
      useFactory: async (
        config: ConfigService<Env, true>,
        cipher: FieldCipher,
      ) => {
        const get = <K extends keyof Env>(key: K) =>
          config.get(key, { infer: true }) as Env[K];
        if (get('STORAGE_PROVIDER') === 'local')
          return new LocalFileStorage(get('STORAGE_DIR'), cipher);
        const storage = new S3FileStorage(
          {
            endpoint: get('S3_ENDPOINT') || undefined,
            region: get('S3_REGION')!,
            bucket: get('S3_BUCKET')!,
            accessKeyId: get('S3_ACCESS_KEY_ID')!,
            secretAccessKey: get('S3_SECRET_ACCESS_KEY')!,
            forcePathStyle: get('S3_FORCE_PATH_STYLE') === 'true',
          },
          cipher,
        );
        if (get('S3_CREATE_BUCKET') === 'true') await storage.ensureBucket();
        return storage;
      },
    },
  ],
  exports: [FILE_STORAGE],
})
export class StorageModule {}
