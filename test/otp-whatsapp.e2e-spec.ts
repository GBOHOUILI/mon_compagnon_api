import { createHmac } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { MemorySmsSender } from '../src/modules/auth/otp/sms.sender.js';
import { SMS_SENDER } from '../src/modules/auth/otp/sms.sender.js';
import { OtpService } from '../src/modules/auth/otp/otp.service.js';
import {
  type MemoryWhatsAppChannel,
  WHATSAPP_CHANNEL,
} from '../src/modules/auth/otp/whatsapp.channel.js';
import { createTestApp, resetDatabase } from './app.js';

const PHONE = '+2290197001122';
const HOOK = '/api/v1/auth/otp/whatsapp/webhook';

/** What Meta posts when a message could not be delivered. */
const failure = (id: string) =>
  JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'waba',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              statuses: [
                {
                  id,
                  status: 'failed',
                  recipient_id: PHONE.slice(1),
                  errors: [{ code: 131026, title: 'Message undeliverable' }],
                },
              ],
            },
          },
        ],
      },
    ],
  });

const sign = (body: string, secret = process.env.WHATSAPP_APP_SECRET!) =>
  `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;

describe('login codes by WhatsApp (e2e)', () => {
  let app: INestApplication;
  let whatsapp: MemoryWhatsAppChannel;
  let sms: MemorySmsSender;
  const http = () => request(app.getHttpServer());
  beforeAll(async () => {
    app = await createTestApp();
    whatsapp = app.get<MemoryWhatsAppChannel>(WHATSAPP_CHANNEL);
    sms = app.get<MemorySmsSender>(SMS_SENDER);
  });
  beforeEach(async () => {
    await resetDatabase(app);
    whatsapp.sent.length = 0;
    whatsapp.failing = false;
    sms.sent.length = 0;
  });
  afterAll(() => app.close());

  it('sends by WhatsApp and says SMS is there as a fallback', async () => {
    const { body } = await http()
      .post('/api/v1/auth/otp/request')
      .send({ phone: PHONE })
      .expect(202);
    expect(body).toEqual({ sent: true, channel: 'WHATSAPP', sms: true });
    expect(whatsapp.lastCodeFor(PHONE)).toMatch(/^\d{6}$/);
  });

  it('sends by SMS when the person asks for it', async () => {
    const { body } = await http()
      .post('/api/v1/auth/otp/request')
      .send({ phone: PHONE, channel: 'SMS' })
      .expect(202);
    expect(body.channel).toBe('SMS');
    expect(sms.lastCodeFor(PHONE)).toMatch(/^\d{6}$/);
    await http()
      .post('/api/v1/auth/otp/request')
      .send({ phone: PHONE, channel: 'PIGEON' })
      .expect(400);
  });

  it('answers Meta’s subscription check with the right token only', async () => {
    const res = await http()
      .get(HOOK)
      .query({
        'hub.mode': 'subscribe',
        'hub.verify_token': process.env.WHATSAPP_VERIFY_TOKEN,
        'hub.challenge': '1158201444',
      })
      .expect(200);
    expect(res.text).toBe('1158201444');
    await http()
      .get(HOOK)
      .query({
        'hub.mode': 'subscribe',
        'hub.verify_token': 'wrong',
        'hub.challenge': '1',
      })
      .expect(403);
  });

  it('sends a new code by SMS when Meta reports the WhatsApp one failed', async () => {
    await http().post('/api/v1/auth/otp/request').send({ phone: PHONE });
    const body = failure(whatsapp.sent[0].id);
    await http()
      .post(HOOK)
      .set('content-type', 'application/json')
      .set('x-hub-signature-256', sign(body, 'not-the-secret'))
      .send(body)
      .expect(401);
    expect(sms.sent).toHaveLength(0);
    await http()
      .post(HOOK)
      .set('content-type', 'application/json')
      .set('x-hub-signature-256', sign(body))
      .send(body)
      .expect(200);
    const code = sms.lastCodeFor(PHONE)!;
    expect(code).toMatch(/^\d{6}$/);
    expect(await app.get(OtpService).verify(PHONE, code)).toBe(true);
  });

  it('accepts and ignores what it does not handle', async () => {
    const body = JSON.stringify({ object: 'whatsapp_business_account' });
    await http()
      .post(HOOK)
      .set('content-type', 'application/json')
      .set('x-hub-signature-256', sign(body))
      .send(body)
      .expect(200);
  });
});
