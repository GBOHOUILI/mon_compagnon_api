import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { CLOCK } from '../../core/common/clock.js';
import { type Env, otpChannels, pem } from '../../core/config/env.js';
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
  OTP_CHANNELS,
  type OtpChannel,
  SmsOtpChannel,
  EmailOtpChannel,
} from './otp/otp.channels.js';
import {
  MAIL_SENDER,
  type MailSender,
} from '../notifications/email/mail.sender.js';
import {
  ConsoleSmsSender,
  MemorySmsSender,
  SMS_SENDER,
  type SmsSender,
} from './otp/sms.sender.js';
import {
  ConsoleWhatsAppChannel,
  MemoryWhatsAppChannel,
  MetaWhatsAppChannel,
  WHATSAPP_CHANNEL,
} from './otp/whatsapp.channel.js';
import { WhatsAppWebhookController } from './otp/whatsapp-webhook.controller.js';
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
  controllers: [AuthController, MfaController, WhatsAppWebhookController],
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
    {
      provide: WHATSAPP_CHANNEL,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => {
        const provider = config.get('WHATSAPP_PROVIDER', { infer: true });
        if (provider === 'memory') return new MemoryWhatsAppChannel();
        if (provider === 'console') return new ConsoleWhatsAppChannel();
        return new MetaWhatsAppChannel({
          phoneNumberId: config.get('WHATSAPP_PHONE_NUMBER_ID', {
            infer: true,
          })!,
          accessToken: config.get('WHATSAPP_ACCESS_TOKEN', { infer: true })!,
          template: config.get('WHATSAPP_TEMPLATE', { infer: true }),
          language: config.get('WHATSAPP_TEMPLATE_LANG', { infer: true }),
        });
      },
    },
    {
      provide: OTP_CHANNELS,
      inject: [ConfigService, SMS_SENDER, WHATSAPP_CHANNEL, MAIL_SENDER],
      useFactory: (
        config: ConfigService<Env, true>,
        sms: SmsSender,
        whatsapp: OtpChannel,
        mail: MailSender,
      ): OtpChannel[] =>
        otpChannels(config.get('OTP_CHANNELS', { infer: true })).map((c) =>
          c === 'whatsapp'
            ? whatsapp
            : c === 'email'
              ? new EmailOtpChannel(mail)
              : new SmsOtpChannel(sms),
        ),
    },
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
  exports: [SMS_SENDER, WHATSAPP_CHANNEL],
})
export class AuthModule {}
