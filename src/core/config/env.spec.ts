import { validateEnv } from './env.js';

const valid = {
  DATABASE_URL: 'postgresql://u:p@localhost:5433/db',
  FRONT_ORIGIN: 'http://localhost:3000',
  JWT_PRIVATE_KEY: 'private',
  JWT_PUBLIC_KEY: 'public',
  DATA_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
  OTP_PEPPER: 'p'.repeat(32),
  SMS_PROVIDER: 'console',
  STORAGE_PROVIDER: 'local',
};

describe('validateEnv', () => {
  it('applies defaults', () => {
    const env = validateEnv(valid);
    expect(env.PORT).toBe(4000);
    expect(env.NODE_ENV).toBe('development');
    expect(env.ACCESS_TOKEN_TTL_SECONDS).toBe(900);
    expect(env.REFRESH_TOKEN_TTL_DAYS).toBe(30);
  });

  it('trusts no proxy unless told how many sit in front', () => {
    expect(validateEnv(valid).TRUST_PROXY).toBe(0);
    expect(validateEnv({ ...valid, TRUST_PROXY: '1' }).TRUST_PROXY).toBe(1);
    expect(() => validateEnv({ ...valid, TRUST_PROXY: '-1' })).toThrow(
      /TRUST_PROXY/,
    );
  });

  it('can start in production with online payments switched off', () => {
    const env = validateEnv({
      ...valid,
      NODE_ENV: 'production',
      OTP_CHANNELS: 'email',
      MAIL_PROVIDER: 'brevo',
      MAIL_API_KEY: 'k',
      MAIL_FROM: 'notifications@zerotoone.bj',
      STORAGE_PROVIDER: 's3',
      S3_BUCKET: 'b',
      S3_REGION: 'r',
      S3_ACCESS_KEY_ID: 'a',
      S3_SECRET_ACCESS_KEY: 's',
      PAYMENT_PROVIDER: 'none',
    });
    expect(env.PAYMENT_PROVIDER).toBe('none');
  });

  it('converts numeric strings', () => {
    expect(validateEnv({ ...valid, PORT: '4100' }).PORT).toBe(4100);
  });

  it('refuses a missing variable and names it', () => {
    const { DATABASE_URL: _omit, ...rest } = valid;
    expect(() => validateEnv(rest)).toThrow(/DATABASE_URL/);
  });

  it('refuses an unknown NODE_ENV', () => {
    expect(() => validateEnv({ ...valid, NODE_ENV: 'staging' })).toThrow(
      /NODE_ENV/,
    );
  });

  it('refuses an encryption key that is not 32 bytes', () => {
    expect(() =>
      validateEnv({
        ...valid,
        DATA_ENCRYPTION_KEY: Buffer.alloc(16).toString('base64'),
      }),
    ).toThrow(/DATA_ENCRYPTION_KEY/);
  });

  it('refuses a short OTP pepper', () => {
    expect(() => validateEnv({ ...valid, OTP_PEPPER: 'short' })).toThrow(
      /OTP_PEPPER/,
    );
  });

  it('refuses a fake SMS provider in production', () => {
    expect(() => validateEnv({ ...valid, NODE_ENV: 'production' })).toThrow(
      /SMS_PROVIDER/,
    );
  });

  it('refuses local file storage in production', () => {
    expect(() => validateEnv({ ...valid, NODE_ENV: 'production' })).toThrow(
      /STORAGE_PROVIDER/,
    );
  });

  it('accepts S3 storage in production with its settings', () => {
    const s3 = {
      ...valid,
      NODE_ENV: 'production',
      SMS_PROVIDER: 'console',
      STORAGE_PROVIDER: 's3',
      S3_BUCKET: 'moncompagnon',
      S3_REGION: 'fr-par',
      S3_ACCESS_KEY_ID: 'id',
      S3_SECRET_ACCESS_KEY: 'secret',
    };
    expect(() => validateEnv(s3)).toThrow(/SMS_PROVIDER/);
    expect(() => validateEnv(s3)).not.toThrow(/STORAGE_PROVIDER|S3_/);
  });

  it('requires the bucket and keys with S3 storage', () => {
    expect(() => validateEnv({ ...valid, STORAGE_PROVIDER: 's3' })).toThrow(
      /S3_BUCKET/,
    );
  });

  it('defaults the storage directory', () => {
    expect(validateEnv(valid).STORAGE_DIR).toBe('./storage');
  });

  it('uses the fake payment provider by default, never in production', () => {
    expect(validateEnv(valid).PAYMENT_PROVIDER).toBe('fake');
    expect(() =>
      validateEnv({ ...valid, NODE_ENV: 'production', STORAGE_PROVIDER: 's3' }),
    ).toThrow(/PAYMENT_PROVIDER/);
  });

  it('needs the KkiaPay keys and webhook secret with kkiapay', () => {
    expect(() =>
      validateEnv({ ...valid, PAYMENT_PROVIDER: 'kkiapay' }),
    ).toThrow(/KKIAPAY_SECRET_KEY/);
    const env = validateEnv({
      ...valid,
      PAYMENT_PROVIDER: 'kkiapay',
      KKIAPAY_PUBLIC_KEY: 'pub',
      KKIAPAY_PRIVATE_KEY: 'priv',
      KKIAPAY_SECRET_KEY: 'sec',
      KKIAPAY_WEBHOOK_SECRET: 'hook',
    });
    expect(env.KKIAPAY_SANDBOX).toBe('true');
  });

  it('refuses the KkiaPay sandbox in production', () => {
    const kkiapay = {
      ...valid,
      NODE_ENV: 'production',
      STORAGE_PROVIDER: 's3',
      PAYMENT_PROVIDER: 'kkiapay',
      KKIAPAY_PUBLIC_KEY: 'pub',
      KKIAPAY_PRIVATE_KEY: 'priv',
      KKIAPAY_SECRET_KEY: 'sec',
      KKIAPAY_WEBHOOK_SECRET: 'hook',
    };
    expect(() => validateEnv(kkiapay)).toThrow(/KKIAPAY_SANDBOX/);
    expect(() =>
      validateEnv({ ...kkiapay, KKIAPAY_SANDBOX: 'false' }),
    ).not.toThrow(/KKIAPAY_SANDBOX/);
  });

  describe('login codes', () => {
    const prod = {
      ...valid,
      NODE_ENV: 'production',
      STORAGE_PROVIDER: 's3',
      S3_BUCKET: 'b',
      S3_REGION: 'r',
      S3_ACCESS_KEY_ID: 'k',
      S3_SECRET_ACCESS_KEY: 's',
      PAYMENT_PROVIDER: 'kkiapay',
      KKIAPAY_PUBLIC_KEY: 'a',
      KKIAPAY_PRIVATE_KEY: 'b',
      KKIAPAY_SECRET_KEY: 'c',
      KKIAPAY_WEBHOOK_SECRET: 'd',
      KKIAPAY_SANDBOX: 'false',
      MAIL_PROVIDER: 'brevo',
      MAIL_API_KEY: 'k',
      MAIL_FROM: 'a@b.bj',
    };
    const meta = {
      OTP_CHANNELS: 'whatsapp',
      WHATSAPP_PROVIDER: 'meta',
      WHATSAPP_PHONE_NUMBER_ID: '123',
      WHATSAPP_ACCESS_TOKEN: 'token',
      WHATSAPP_APP_SECRET: 'secret',
      WHATSAPP_VERIFY_TOKEN: 'verify',
    };

    it('sends by SMS by default, WhatsApp off', () => {
      const env = validateEnv(valid);
      expect(env.OTP_CHANNELS).toBe('sms');
      expect(env.WHATSAPP_PROVIDER).toBe('console');
      expect(env.WHATSAPP_TEMPLATE_LANG).toBe('fr');
    });

    it('accepts channels in order and refuses unknown or repeated ones', () => {
      expect(
        validateEnv({ ...valid, OTP_CHANNELS: 'whatsapp,sms' }).OTP_CHANNELS,
      ).toBe('whatsapp,sms');
      for (const bad of ['fax', 'sms,sms', '', 'whatsapp,'])
        expect(() => validateEnv({ ...valid, OTP_CHANNELS: bad })).toThrow(
          /OTP_CHANNELS/,
        );
    });

    it('starts in production with WhatsApp from Meta and no SMS', () => {
      expect(validateEnv({ ...prod, ...meta }).OTP_CHANNELS).toBe('whatsapp');
    });

    it('accepts e-mail codes, and e-mail alone in production', () => {
      expect(
        validateEnv({ ...valid, OTP_CHANNELS: 'whatsapp,email,sms' })
          .OTP_CHANNELS,
      ).toBe('whatsapp,email,sms');
      expect(validateEnv({ ...prod, OTP_CHANNELS: 'email' }).OTP_CHANNELS).toBe(
        'email',
      );
    });

    it('refuses SMS codes in production while no SMS provider is wired', () => {
      expect(() =>
        validateEnv({ ...prod, ...meta, OTP_CHANNELS: 'whatsapp,sms' }),
      ).toThrow(/OTP_CHANNELS/);
    });

    it('refuses a fake WhatsApp sender in production', () => {
      expect(() =>
        validateEnv({ ...prod, ...meta, WHATSAPP_PROVIDER: 'console' }),
      ).toThrow(/WHATSAPP_PROVIDER/);
    });

    it('needs the Meta number, token and secrets with meta', () => {
      for (const key of [
        'WHATSAPP_PHONE_NUMBER_ID',
        'WHATSAPP_ACCESS_TOKEN',
        'WHATSAPP_APP_SECRET',
        'WHATSAPP_VERIFY_TOKEN',
      ]) {
        const { [key as keyof typeof meta]: _omit, ...rest } = meta;
        expect(() => validateEnv({ ...valid, ...rest })).toThrow(
          new RegExp(key),
        );
      }
    });
  });
});
