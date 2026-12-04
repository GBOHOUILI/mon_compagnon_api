import { plainToInstance, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Min,
  MinLength,
  ValidateBy,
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

  /** Only local disk exists yet: production refuses to start until an object store is wired. */
  @ValidateBy({
    name: 'isUsableStorageProvider',
    validator: {
      validate: (v: unknown, args) =>
        v === 'local' &&
        (args?.object as Env | undefined)?.NODE_ENV !== 'production',
      defaultMessage: () =>
        'must be local, and local storage is not allowed in production',
    },
  })
  STORAGE_PROVIDER: 'local';

  @IsString()
  STORAGE_DIR = './storage';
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
