import {
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Post,
  Query,
  type RawBodyRequest,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request } from 'express';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { Public } from '../../../core/common/auth/public.decorator.js';
import type { Env } from '../../../core/config/env.js';
import { OtpService } from './otp.service.js';

// Hashed first so lengths always match.
const same = (a: string, b: string) =>
  timingSafeEqual(
    createHash('sha256').update(a).digest(),
    createHash('sha256').update(b).digest(),
  );

type StatusReport = {
  entry?: {
    changes?: {
      value?: { statuses?: { id?: unknown; status?: unknown }[] };
    }[];
  }[];
};

/** Ids of the messages Meta says it could not deliver. */
function failedIds(body: unknown): string[] {
  return ((body as StatusReport | null)?.entry ?? [])
    .flatMap((e) => e.changes ?? [])
    .flatMap((c) => c.value?.statuses ?? [])
    .filter((s) => s.status === 'failed' && typeof s.id === 'string')
    .map((s) => s.id as string);
}

/** Meta's delivery reports for login codes sent by WhatsApp. */
@ApiExcludeController()
@Public()
@SkipThrottle()
@Controller('auth/otp/whatsapp/webhook')
export class WhatsAppWebhookController {
  constructor(
    private readonly otp: OtpService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /** Meta checks the URL once, when the webhook is set up. */
  @Get()
  subscribe(
    @Query('hub.mode') mode?: string,
    @Query('hub.verify_token') token?: string,
    @Query('hub.challenge') challenge?: string,
  ) {
    const expected = this.config.get('WHATSAPP_VERIFY_TOKEN', { infer: true });
    if (mode !== 'subscribe' || !expected || !token || !same(token, expected))
      throw new ForbiddenException('Bad verify token');
    return challenge ?? '';
  }

  @Post()
  @HttpCode(200)
  async report(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-hub-signature-256') signature?: string,
  ) {
    const secret = this.config.get('WHATSAPP_APP_SECRET', { infer: true });
    if (!secret || !signature || !req.rawBody)
      throw new UnauthorizedException('Bad signature');
    const expected = `sha256=${createHmac('sha256', secret).update(req.rawBody).digest('hex')}`;
    if (!same(signature, expected))
      throw new UnauthorizedException('Bad signature');
    for (const id of failedIds(req.body)) await this.otp.deliveryFailed(id);
    return { received: true };
  }
}
