import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/core/prisma/prisma.service.js';
import { createTestApp, resetDatabase, loginCode } from './app.js';

const PHONE = '+2290197000000';
const profile = { firstName: 'Koffi', lastName: 'A.', role: 'FAMILY' };

describe('phone sign-up and sign-in (e2e)', () => {
  let app: INestApplication;
  const post = (path: string, body: object) =>
    request(app.getHttpServer()).post(`/api/v1${path}`).send(body);

  beforeAll(async () => {
    app = await createTestApp();
  });
  beforeEach(() => resetDatabase(app));
  afterAll(() => app.close());

  it('request answers the same for known and unknown phones', async () => {
    const code = await loginCode(app, PHONE);
    await post('/auth/register', { ...profile, phone: PHONE, code }).expect(
      201,
    );
    const known = await post('/auth/otp/request', { phone: PHONE }).expect(202);
    const unknown = await post('/auth/otp/request', {
      phone: '+2290197000777',
    }).expect(202);
    expect(known.body).toEqual({ sent: true, channel: 'WHATSAPP', sms: true });
    expect(unknown.body).toEqual(known.body);
  });

  it('request refuses an invalid phone', async () => {
    await post('/auth/otp/request', { phone: 'abc' }).expect(400);
  });

  it('register → me with a phone code', async () => {
    const agent = request.agent(app.getHttpServer());
    const code = await loginCode(app, PHONE);
    const reg = await agent
      .post('/api/v1/auth/register')
      .send({ ...profile, phone: PHONE, code })
      .expect(201);
    expect(String(reg.headers['set-cookie'])).toMatch(/mc_access=/);
    const me = await agent.get('/api/v1/auth/me').expect(200);
    expect(me.body).toMatchObject({ phone: PHONE, email: null });
    const user = await app.get(PrismaService).user.findUnique({
      where: { phone: PHONE },
    });
    expect(user?.phoneVerifiedAt).toBeInstanceOf(Date);
  });

  it('register refuses a wrong code and creates no user', async () => {
    const code = await loginCode(app, PHONE);
    const wrong = code === '000000' ? '111111' : '000000';
    const res = await post('/auth/register', {
      ...profile,
      phone: PHONE,
      code: wrong,
    }).expect(401);
    expect(res.body.message).toBe('Invalid or expired code');
    expect(await app.get(PrismaService).user.count()).toBe(0);
  });

  it('register with a taken phone is 409 only after a valid code', async () => {
    await post('/auth/register', {
      ...profile,
      phone: PHONE,
      code: await loginCode(app, PHONE),
    }).expect(201);
    await post('/auth/register', {
      ...profile,
      phone: PHONE,
      code: '000000',
    }).expect(401);
    await post('/auth/register', {
      ...profile,
      phone: PHONE,
      code: await loginCode(app, PHONE),
    }).expect(409);
  });

  it('otp login opens a session', async () => {
    await post('/auth/register', {
      ...profile,
      phone: PHONE,
      code: await loginCode(app, PHONE),
    }).expect(201);
    const agent = request.agent(app.getHttpServer());
    const code = await loginCode(app, PHONE);
    const res = await agent
      .post('/api/v1/auth/otp/login')
      .send({ phone: PHONE, code, remember: true })
      .expect(200);
    expect(res.body.phone).toBe(PHONE);
    expect(String(res.headers['set-cookie'])).toMatch(/mc_refresh=.*Expires=/);
    await agent.get('/api/v1/auth/me').expect(200);
  });

  it('otp login for an unknown phone is 401, not 404', async () => {
    const code = await loginCode(app, PHONE);
    const res = await post('/auth/otp/login', { phone: PHONE, code }).expect(
      401,
    );
    expect(res.body.message).toBe('Invalid or expired code');
  });

  it('otp login refuses a suspended account', async () => {
    await post('/auth/register', {
      ...profile,
      phone: PHONE,
      code: await loginCode(app, PHONE),
    }).expect(201);
    await app.get(PrismaService).user.update({
      where: { phone: PHONE },
      data: { status: 'SUSPENDED' },
    });
    await post('/auth/otp/login', {
      phone: PHONE,
      code: await loginCode(app, PHONE),
    }).expect(403);
  });

  it('accepts local formats', async () => {
    await post('/auth/register', {
      ...profile,
      phone: '01 97 00 00 00',
      code: await loginCode(app, PHONE),
    }).expect(201);
    await request(app.getHttpServer())
      .post('/api/v1/auth/otp/request')
      .send({ phone: '01-97-00-00-00' })
      .expect(202);
    await post('/auth/otp/login', {
      phone: '+229 0197000000',
      code: await loginCode(app, PHONE),
    }).expect(200);
  });

  it('cannot self-register as ADMIN or SUPER_ADMIN', async () => {
    const code = await loginCode(app, PHONE);
    for (const role of ['ADMIN', 'SUPER_ADMIN'])
      await post('/auth/register', {
        ...profile,
        role,
        phone: PHONE,
        code,
      }).expect(400);
  });
});
