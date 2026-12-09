import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/core/prisma/prisma.service.js';
import {
  MAIL_SENDER,
  type MemoryMailSender,
} from '../src/modules/notifications/email/mail.sender.js';
import { createTestApp, resetDatabase, signUp } from './app.js';

const NEW_PHONE = '+2290197003344';

describe('login codes by e-mail (e2e)', () => {
  let app: INestApplication;
  let mail: MemoryMailSender;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  const codeTo = (to: string) =>
    mail.sent
      .filter((m) => m.to === to)
      .at(-1)
      ?.text.match(/\b\d{6}\b/)?.[0];
  beforeAll(async () => {
    app = await createTestApp();
    mail = app.get<MemoryMailSender>(MAIL_SENDER);
    prisma = app.get(PrismaService);
  });
  beforeEach(async () => {
    await resetDatabase(app);
    mail.sent.length = 0;
  });
  afterAll(() => app.close());

  const ask = (body: object) =>
    http()
      .post('/api/v1/auth/otp/request')
      .send({ channel: 'EMAIL', ...body })
      .expect(202);

  it('signs up with a code sent to the typed e-mail, which is then verified', async () => {
    const { body } = await ask({ phone: NEW_PHONE, email: 'awa@example.bj' });
    expect(body.channel).toBe('EMAIL');
    const code = codeTo('awa@example.bj')!;
    const account = {
      phone: NEW_PHONE,
      code,
      firstName: 'Awa',
      lastName: 'Test',
      role: 'FAMILY',
    };
    await http()
      .post('/api/v1/auth/register')
      .send({ ...account, email: 'autre@example.bj' })
      .expect(401);
    await http()
      .post('/api/v1/auth/register')
      .send({ ...account, email: 'Awa@Example.bj' })
      .expect(201);
    const user = await prisma.user.findUniqueOrThrow({
      where: { phone: NEW_PHONE },
    });
    expect(user.email).toBe('awa@example.bj');
    expect(user.emailVerifiedAt).not.toBeNull();
    expect(user.phoneVerifiedAt).toBeNull();
    expect(user.passwordHash).toBeNull();
  });

  it('signs in with a code sent to the account’s verified e-mail only', async () => {
    const { phone, id } = await signUp(app, 'FAMILY', 'Nadège');
    await prisma.user.update({
      where: { id },
      data: { email: 'nadege@example.bj', emailVerifiedAt: new Date() },
    });
    mail.sent.length = 0;
    await ask({ phone, email: 'intrus@example.com' });
    expect(mail.sent.map((m) => m.to)).toEqual(['nadege@example.bj']);
    await http()
      .post('/api/v1/auth/otp/login')
      .send({ phone, code: codeTo('nadege@example.bj') })
      .expect(200);
  });

  it('refuses a code mailed to an address the account no longer has', async () => {
    const { phone, id } = await signUp(app, 'FAMILY', 'Nadège');
    await prisma.user.update({
      where: { id },
      data: { email: 'nadege@example.bj', emailVerifiedAt: new Date() },
    });
    await ask({ phone });
    const code = codeTo('nadege@example.bj');
    await prisma.user.update({
      where: { id },
      data: { email: 'nouvelle@example.bj', emailVerifiedAt: null },
    });
    await http()
      .post('/api/v1/auth/otp/login')
      .send({ phone, code })
      .expect(401);
  });

  it('answers the same for an account without verified e-mail, and sends nothing', async () => {
    const { phone } = await signUp(app, 'FAMILY', 'Nadège');
    mail.sent.length = 0;
    const { body } = await ask({ phone, email: 'intrus@example.com' });
    expect(body).toEqual({ sent: true, channel: 'EMAIL', sms: true });
    expect(mail.sent).toHaveLength(0);
  });
});
