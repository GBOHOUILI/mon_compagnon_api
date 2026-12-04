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

  it('defaults the storage directory', () => {
    expect(validateEnv(valid).STORAGE_DIR).toBe('./storage');
  });
});
