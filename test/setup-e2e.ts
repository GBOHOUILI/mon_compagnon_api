import 'reflect-metadata';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { privateKey, publicKey } = generateKeyPairSync('ec', {
  namedCurve: 'P-256',
});
Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_URL:
    process.env.TEST_DATABASE_URL ??
    'postgresql://moncompagnon:moncompagnon@localhost:5443/moncompagnon_test',
  FRONT_ORIGIN: 'http://localhost:3000',
  JWT_PRIVATE_KEY: privateKey
    .export({ format: 'pem', type: 'pkcs8' })
    .toString(),
  JWT_PUBLIC_KEY: publicKey.export({ format: 'pem', type: 'spki' }).toString(),
  DATA_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  OTP_PEPPER: randomBytes(32).toString('hex'),
  SMS_PROVIDER: 'memory',
  // Every channel on: WhatsApp first, e-mail and SMS asked for by name.
  OTP_CHANNELS: 'whatsapp,email,sms',
  WHATSAPP_PROVIDER: 'memory',
  WHATSAPP_APP_SECRET: 'test-wa-secret',
  WHATSAPP_VERIFY_TOKEN: 'test-wa-verify',
  MAIL_PROVIDER: 'memory',
  STORAGE_PROVIDER: 'local',
  STORAGE_DIR: mkdtempSync(join(tmpdir(), 'mc-e2e-storage-')),
  PAYMENT_PROVIDER: 'fake',
  KKIAPAY_WEBHOOK_SECRET: 'test-hook-secret',
  JOBS_ENABLED: 'false',
});
