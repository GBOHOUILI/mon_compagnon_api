import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { CLOCK } from '../../core/common/clock.js';
import { type Env, pem } from '../../core/config/env.js';
import { AdminModule } from '../admin/admin.module.js';
import { ReferralsModule } from '../referrals/referrals.module.js';
import { UsersModule } from '../users/users.module.js';
import { AuthController } from './auth.controller.js';
import { AuthGuard } from './auth.guard.js';
import { AuthService } from './auth.service.js';
import { MfaController } from './mfa/mfa.controller.js';
import { MfaService } from './mfa/mfa.service.js';
import { OtpRepository } from './otp/otp.repository.js';
import { OTP_PEPPER, OtpService } from './otp/otp.service.js';
import {
  ConsoleSmsSender,
  MemorySmsSender,
  SMS_SENDER,
} from './otp/sms.sender.js';
import { AccessTokenService } from './tokens/access-token.service.js';
import { RefreshTokenRepository } from './tokens/refresh-token.repository.js';
import { RefreshTokenService } from './tokens/refresh-token.service.js';

const ISSUER = 'mon-compagnon-api';

@Module({
  imports: [
    UsersModule,
    AdminModule,
    ReferralsModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        privateKey: pem(config.get('JWT_PRIVATE_KEY', { infer: true })),
        publicKey: pem(config.get('JWT_PUBLIC_KEY', { infer: true })),
        signOptions: {
          algorithm: 'ES256',
          expiresIn: config.get('ACCESS_TOKEN_TTL_SECONDS', { infer: true }),
          issuer: ISSUER,
        },
        verifyOptions: { algorithms: ['ES256'], issuer: ISSUER },
      }),
    }),
  ],
  controllers: [AuthController, MfaController],
  providers: [
    AuthService,
    AccessTokenService,
    RefreshTokenService,
    RefreshTokenRepository,
    OtpService,
    MfaService,
    OtpRepository,
    { provide: CLOCK, useValue: () => new Date() },
    {
      provide: OTP_PEPPER,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        config.get('OTP_PEPPER', { infer: true }),
    },
    {
      provide: SMS_SENDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        config.get('SMS_PROVIDER', { infer: true }) === 'memory'
          ? new MemorySmsSender()
          : new ConsoleSmsSender(),
    },
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
  exports: [SMS_SENDER],
})
export class AuthModule {}
