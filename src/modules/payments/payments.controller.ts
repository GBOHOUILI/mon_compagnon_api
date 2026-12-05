import { createHash, timingSafeEqual } from 'node:crypto';
import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import type { Env } from '../../core/config/env.js';
import {
  type AuthUser,
  CurrentUser,
} from '../../core/common/auth/current-user.decorator.js';
import { Public } from '../../core/common/auth/public.decorator.js';
import type { Payment } from '../../generated/prisma/client.js';
import { ConfirmPaymentDto } from './dto/confirm-payment.dto.js';
import { PaymentsService } from './payments.service.js';

export const paymentView = (p: Payment) => ({
  id: p.id,
  status: p.status,
  amountXof: p.amountXof,
  provider: p.provider,
  failureReason: p.failureReason,
  createdAt: p.createdAt,
  confirmedAt: p.confirmedAt,
});

// Hashing first gives equal lengths, which timingSafeEqual requires.
const sameSecret = (a: string, b: string) =>
  timingSafeEqual(
    createHash('sha256').update(a).digest(),
    createHash('sha256').update(b).digest(),
  );

@ApiTags('payments')
@Controller('payments')
export class PaymentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /** 202 while the provider cannot say yet: the webhook will finish it. */
  @Post(':id/confirm')
  async confirm(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ConfirmPaymentDto,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { payment, pending } = await this.payments.confirmByPayer(
      id,
      user.id,
      dto.transactionId,
    );
    res.status(pending ? 202 : 200);
    return paymentView(payment);
  }

  @Public()
  @Post('kkiapay/webhook')
  @HttpCode(200)
  async kkiapay(
    @Headers('x-kkiapay-secret') secret: string | undefined,
    @Body() body: Record<string, unknown>,
  ) {
    const expected = this.config.get('KKIAPAY_WEBHOOK_SECRET', { infer: true });
    if (!expected || !secret || !sameSecret(secret, expected))
      throw new UnauthorizedException('Bad webhook secret');
    const outcome = await this.payments.confirmFromWebhook(
      body.partnerId,
      body.transactionId,
    );
    if (outcome === 'retry')
      throw new ServiceUnavailableException('Not verified yet');
    return { received: true };
  }
}
