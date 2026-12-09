import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { normalizePhone } from '../src/core/common/phone.js';
import { PrismaService } from '../src/core/prisma/prisma.service.js';
import { createTestApp, resetDatabase, loginCode } from './app.js';

const family = {
  email: 'nadege@example.com',
  phone: '+2290197000001',
  password: 'motdepasse',
  firstName: 'Nadège',
  lastName: 'K.',
  role: 'FAMILY',
};

const cookieMap = (res: request.Response) =>
  Object.fromEntries(
    ([] as string[])
      .concat(res.headers['set-cookie'] ?? [])
      .map((c) => [c.split('=')[0], c]),
  );

describe('auth (e2e)', () => {
  let app: INestApplication;
  /** Adds a valid SMS code for the body's phone. */
  const withCode = async <T extends { phone?: string }>(body: T) => ({
    ...body,
    code: body.phone
      ? await loginCode(app, normalizePhone(body.phone) ?? body.phone)
      : '000000',
  });
  beforeAll(async () => {
    app = await createTestApp();
  });
  beforeEach(() => resetDatabase(app));
  afterAll(() => app.close());

  it('register → me → refresh → logout', async () => {
    const agent = request.agent(app.getHttpServer());
    const reg = await agent
      .post('/api/v1/auth/register')
      .send(await withCode(family))
      .expect(201);
    expect(reg.body).toMatchObject({
      email: 'nadege@example.com',
      role: 'FAMILY',
    });
    expect(reg.body).not.toHaveProperty('passwordHash');

    const cookies = cookieMap(reg);
    expect(cookies.mc_access).toMatch(/HttpOnly/);
    expect(cookies.mc_access).toMatch(/SameSite=Lax/);
    expect(cookies.mc_refresh).toMatch(/Path=\/api\/v1\/auth/);
    expect(cookies.mc_refresh).not.toMatch(/Expires=/);

    await agent.get('/api/v1/auth/me').expect(200);
    const refreshed = await agent.post('/api/v1/auth/refresh').expect(200);
    expect(cookieMap(refreshed).mc_refresh).toBeDefined();
    await agent.post('/api/v1/auth/logout').expect(204);
    await agent.post('/api/v1/auth/refresh').expect(401);
  });

  it('remember me sets a 30-day refresh cookie', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send(await withCode(family))
      .expect(201);
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: ' NADEGE@example.com',
        password: family.password,
        remember: true,
      })
      .expect(200);
    expect(cookieMap(res).mc_refresh).toMatch(/Expires=/);
  });

  it('refuses registering as ADMIN or with unknown fields', async () => {
    const server = app.getHttpServer();
    await request(server)
      .post('/api/v1/auth/register')
      .send({ ...family, role: 'ADMIN' })
      .expect(400);
    const res = await request(server)
      .post('/api/v1/auth/register')
      .send({ ...family, isAdmin: true })
      .expect(400);
    expect(res.body).toMatchObject({
      statusCode: 400,
      message: 'Validation failed',
    });
  });

  it('refuses a duplicate email with 409', async () => {
    const server = app.getHttpServer();
    await request(server)
      .post('/api/v1/auth/register')
      .send(await withCode(family))
      .expect(201);
    await request(server)
      .post('/api/v1/auth/register')
      .send(await withCode({ ...family, email: 'NADEGE@example.com' }))
      .expect(409);
  });

  it('answers 401 with the standard body for a missing or garbled session', async () => {
    const server = app.getHttpServer();
    const none = await request(server).get('/api/v1/auth/me').expect(401);
    expect(none.body).toMatchObject({ statusCode: 401, error: 'Unauthorized' });
    await request(server)
      .get('/api/v1/auth/me')
      .set('Cookie', 'mc_access=not.a.jwt')
      .expect(401);
  });

  it('forbids a non-admin from admin routes (403)', async () => {
    const agent = request.agent(app.getHttpServer());
    const reg = await agent
      .post('/api/v1/auth/register')
      .send(await withCode(family))
      .expect(201);
    await agent.get(`/api/v1/users/${reg.body.id}`).expect(403);
  });

  it('blocks a suspended account at login', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send(await withCode(family))
      .expect(201);
    await app.get(PrismaService).user.update({
      where: { email: family.email },
      data: { status: 'SUSPENDED' },
    });
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: family.email, password: family.password })
      .expect(403);
  });

  it('stores the phone in E.164 and derives the country', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send(await withCode({ ...family, phone: '01 97 00 00 01' }))
      .expect(201);
    expect(res.body).toMatchObject({
      phone: '+2290197000001',
      countryCode: 'BJ',
    });
  });

  it('keeps an explicit country and leaves foreign numbers without one', async () => {
    const server = app.getHttpServer();
    const paris = await request(server)
      .post('/api/v1/auth/register')
      .send(await withCode({ ...family, phone: '+33612345678' }))
      .expect(201);
    expect(paris.body.countryCode).toBeNull();
    const declared = await request(server)
      .post('/api/v1/auth/register')
      .send(
        await withCode({
          ...family,
          email: 'autre@example.com',
          phone: '+33612345679',
          countryCode: 'FR',
        }),
      )
      .expect(201);
    expect(declared.body.countryCode).toBe('FR');
  });

  it('requires a valid phone', async () => {
    const server = app.getHttpServer();
    const { phone: _omit, ...noPhone } = family;
    await request(server)
      .post('/api/v1/auth/register')
      .send(noPhone)
      .expect(400);
    await request(server)
      .post('/api/v1/auth/register')
      .send({ ...family, phone: 'abc' })
      .expect(400);
  });

  it('allows a phone-only account without email or password', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send(
        await withCode({
          phone: '+2290197000002',
          firstName: 'Koffi',
          lastName: 'A.',
          role: 'FAMILY',
        }),
      )
      .expect(201);
    expect(res.body.email).toBeNull();
  });

  it('requires a password when an email is given', async () => {
    const { password: _omit, ...noPassword } = family;
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send(noPassword)
      .expect(400);
  });

  it('refuses a duplicate phone with 409', async () => {
    const server = app.getHttpServer();
    await request(server)
      .post('/api/v1/auth/register')
      .send(await withCode(family))
      .expect(201);
    const res = await request(server)
      .post('/api/v1/auth/register')
      .send(await withCode({ ...family, email: 'autre@example.com' }))
      .expect(409);
    expect(res.body.message).toBe('Phone already registered');
  });

  it('rejects UPDATE and DELETE on the audit log', async () => {
    const prisma = app.get(PrismaService);
    await prisma.$executeRaw`INSERT INTO ops.audit_logs (action, entity) VALUES ('test', 'none')`;
    await expect(
      prisma.$executeRaw`UPDATE ops.audit_logs SET action = 'x'`,
    ).rejects.toThrow(/append-only/);
    await expect(
      prisma.$executeRaw`DELETE FROM ops.audit_logs`,
    ).rejects.toThrow(/append-only/);
  });
});
