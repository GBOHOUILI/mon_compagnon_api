import { plainToInstance, Type } from 'class-transformer';
import {
  IsIn,
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Min,
  MinLength,
  ValidateBy,
  ValidateIf,
  validateSync,
} from 'class-validator';

export class Env {
  @IsIn(['development', 'test', 'production'])
  NODE_ENV: 'development' | 'test' | 'production' = 'development';

  @Type(() => Number)
  @IsInt()
  @Min(1)
  PORT = 4000;

  @IsString()
  DATABASE_URL: string;

  /** Origin allowed by CORS (the Next.js front). */
  @IsUrl({ require_tld: false })
  FRONT_ORIGIN: string;

  /** Parent domain shared with the front in production, e.g. `.moncompagnon.bj`. */
  @IsOptional()
  @IsString()
  COOKIE_DOMAIN?: string;

  /** ES256 PEM keys; newlines may be written as `\n`. */
  @IsString()
  JWT_PRIVATE_KEY: string;

  @IsString()
  JWT_PUBLIC_KEY: string;

  @Type(() => Number)
  @IsInt()
  @Min(60)
  ACCESS_TOKEN_TTL_SECONDS = 900;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  REFRESH_TOKEN_TTL_DAYS = 30;

  /** Base64 of 32 random bytes: key of the encrypted columns. */
  @ValidateBy({
    name: 'is32BytesBase64',
    validator: {
      validate: (v: unknown) =>
        typeof v === 'string' && Buffer.from(v, 'base64').length === 32,
      defaultMessage: () => 'must be base64 of 32 bytes',
    },
  })
  DATA_ENCRYPTION_KEY: string;

  /** Secret mixed into SMS code hashes, so a database leak does not reveal codes. */
  @IsString()
  @MinLength(32)
  OTP_PEPPER: string;

  /** No real SMS provider is wired yet: production refuses to start until one is. */
  @ValidateBy({
    name: 'isUsableSmsProvider',
    validator: {
      validate: (v: unknown, args) =>
        ['console', 'memory'].includes(v as string) &&
        (args?.object as Env | undefined)?.NODE_ENV !== 'production',
      defaultMessage: () =>
        'must be console or memory, and no fake provider is allowed in production',
    },
  })
  SMS_PROVIDER: 'console' | 'memory';

  /** Local disk is one machine only: production (several pods) needs s3. */
  @ValidateBy({
    name: 'isUsableStorageProvider',
    validator: {
      validate: (v: unknown, args) =>
        v === 's3' ||
        (v === 'local' &&
          (args?.object as Env | undefined)?.NODE_ENV !== 'production'),
      defaultMessage: () =>
        'must be local or s3, and local storage is not allowed in production',
    },
  })
  STORAGE_PROVIDER: 'local' | 's3';

  @IsString()
  STORAGE_DIR = './storage';

  /** Empty for AWS; the provider's URL for Scaleway, OVH, SeaweedFS… */
  @IsOptional()
  @IsUrl({ require_tld: false })
  S3_ENDPOINT?: string;

  @ValidateIf((e: Env) => e.STORAGE_PROVIDER === 's3')
  @IsString()
  @MinLength(1)
  S3_BUCKET?: string;

  @ValidateIf((e: Env) => e.STORAGE_PROVIDER === 's3')
  @IsString()
  @MinLength(1)
  S3_REGION?: string;

  @ValidateIf((e: Env) => e.STORAGE_PROVIDER === 's3')
  @IsString()
  @MinLength(1)
  S3_ACCESS_KEY_ID?: string;

  @ValidateIf((e: Env) => e.STORAGE_PROVIDER === 's3')
  @IsString()
  @MinLength(1)
  S3_SECRET_ACCESS_KEY?: string;

  // Strings, not booleans: implicit conversion turns "false" into true.
  @IsIn(['true', 'false'])
  S3_FORCE_PATH_STYLE: 'true' | 'false' = 'false';

  /** Creates the bucket at start-up (in-cluster stores only). */
  @IsIn(['true', 'false'])
  S3_CREATE_BUCKET: 'true' | 'false' = 'false';

  /** fake: dev and tests only; production needs a real provider. */
  @ValidateBy({
    name: 'isUsablePaymentProvider',
    validator: {
      validate: (v: unknown, args) =>
        v === 'kkiapay' ||
        (v === 'fake' &&
          (args?.object as Env | undefined)?.NODE_ENV !== 'production'),
      defaultMessage: () =>
        'must be fake or kkiapay, and the fake provider is not allowed in production',
    },
  })
  PAYMENT_PROVIDER: 'fake' | 'kkiapay' = 'fake';

  @ValidateIf((e: Env) => e.PAYMENT_PROVIDER === 'kkiapay')
  @IsString()
  @MinLength(1)
  KKIAPAY_PUBLIC_KEY?: string;

  @ValidateIf((e: Env) => e.PAYMENT_PROVIDER === 'kkiapay')
  @IsString()
  @MinLength(1)
  KKIAPAY_PRIVATE_KEY?: string;

  @ValidateIf((e: Env) => e.PAYMENT_PROVIDER === 'kkiapay')
  @IsString()
  @MinLength(1)
  KKIAPAY_SECRET_KEY?: string;

  /** The "hash secret" set with the webhook in the KkiaPay dashboard. */
  @ValidateIf((e: Env) => e.PAYMENT_PROVIDER === 'kkiapay')
  @IsString()
  @MinLength(1)
  KKIAPAY_WEBHOOK_SECRET?: string;

  /** Sandbox money is not real: production must say false. */
  @ValidateBy({
    name: 'isRealPaymentsInProduction',
    validator: {
      validate: (v: unknown, args) => {
        const env = args?.object as Env | undefined;
        const live =
          env?.NODE_ENV === 'production' && env.PAYMENT_PROVIDER === 'kkiapay';
        return v === 'false' || (v === 'true' && !live);
      },
      defaultMessage: () => 'must be true or false, and false in production',
    },
  })
  KKIAPAY_SANDBOX: 'true' | 'false' = 'true';

  /** E-mail sending: console and memory print or keep, brevo sends. */
  @ValidateBy({
    name: 'isUsableMailProvider',
    validator: {
      validate: (v: unknown, args) =>
        v === 'brevo' ||
        (['console', 'memory'].includes(v as string) &&
          (args?.object as Env | undefined)?.NODE_ENV !== 'production'),
      defaultMessage: () =>
        'must be console, memory or brevo, and brevo in production',
    },
  })
  MAIL_PROVIDER: 'console' | 'memory' | 'brevo' = 'console';

  @ValidateIf((e: Env) => e.MAIL_PROVIDER === 'brevo')
  @IsString()
  @MinLength(1)
  MAIL_API_KEY?: string;

  /** Sender address, on a domain with SPF and DKIM set up at the provider. */
  @ValidateIf((e: Env) => e.MAIL_PROVIDER === 'brevo')
  @IsEmail()
  MAIL_FROM?: string;

  @IsString()
  MAIL_FROM_NAME = 'Mon Compagnon';

  /** Team mailbox told of every emergency raised by a circle. */
  @IsOptional()
  @IsEmail()
  TEAM_ALERT_EMAIL?: string;

  /** Scheduled work (pg-boss); off in tests, which call the scheduler directly. */
  @IsIn(['true', 'false'])
  JOBS_ENABLED: 'true' | 'false' = 'true';
}

export function validateEnv(raw: Record<string, unknown>): Env {
  const env = plainToInstance(Env, raw, { enableImplicitConversion: true });
  const errors = validateSync(env);
  if (errors.length > 0) {
    const lines = errors.map(
      (e) =>
        ` - ${e.property}: ${Object.values(e.constraints ?? {}).join(', ')}`,
    );
    throw new Error(`Invalid environment:\n${lines.join('\n')}`);
  }
  return env;
}

/** Turns `\n` escapes from a one-line .env value back into a PEM. */
export const pem = (value: string) => value.replace(/\\n/g, '\n');
