import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AdminGrantsService } from '../src/modules/admin/admin-grants.service.js';
import { totpCode } from '../src/modules/auth/mfa/totp.js';
import { AdminPermission } from '../src/generated/prisma/client.js';
import {
  ADMIN_PASSWORD,
  createAdmin,
  createTestApp,
  resetDatabase,
  loginCode,
} from './app.js';

const NEXT_STEP = 30_000;
const cookieNames = (res: request.Response) =>
  ([] as string[])
    .concat(res.headers['set-cookie'] ?? [])
    .map((c) => c.split('=')[0]);

describe('admin MFA (e2e)', () => {
  let app: INestApplication;
  let targetId: string;

  const login = (agent: ReturnType<typeof request.agent>) =>
    agent
      .post('/api/v1/auth/login')
      .send({ email: 'equipe@example.com', password: ADMIN_PASSWORD });

  /** Logs in an admin and turns TOTP on; returns the agent and the secret. */
  async function adminWithTotp() {
    const agent = request.agent(app.getHttpServer());
    await login(agent).expect(200);
    const { body } = await agent.post('/api/v1/auth/mfa/setup').expect(201);
    await agent
      .post('/api/v1/auth/mfa/enable')
      .send({ code: totpCode(body.secret, new Date()) })
      .expect(200);
    return { agent, secret: body.secret as string };
  }

  beforeAll(async () => {
    app = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(app);
    const admin = await createAdmin(app);
    // GET /users/:id is the SUPPORT route these tests use as "any admin route".
    await app
      .get(AdminGrantsService)
      .replace(admin.id, [AdminPermission.SUPPORT], admin.id);
    targetId = (
      await createAdmin(app, {
        email: 'other@example.com',
        phone: '+2290190000005',
        role: 'FAMILY',
      })
    ).id;
  });
  afterAll(() => app.close());

  it('admin without TOTP can only set it up', async () => {
    const agent = request.agent(app.getHttpServer());
    await login(agent).expect(200);
    await agent.get('/api/v1/auth/me').expect(200);
    const blocked = await agent.get(`/api/v1/users/${targetId}`).expect(403);
    expect(blocked.body.message).toBe('MFA required');
    const { body } = await agent.post('/api/v1/auth/mfa/setup').expect(201);
    expect(body.otpauthUri).toMatch(/^otpauth:\/\/totp\//);
    await agent
      .post('/api/v1/auth/mfa/enable')
      .send({ code: totpCode(body.secret, new Date()) })
      .expect(200);
    await agent.get(`/api/v1/users/${targetId}`).expect(200);
  });

  it('enable refuses a wrong code', async () => {
    const agent = request.agent(app.getHttpServer());
    await login(agent).expect(200);
    await agent.post('/api/v1/auth/mfa/setup').expect(201);
    await agent
      .post('/api/v1/auth/mfa/enable')
      .send({ code: '000000' })
      .expect(401);
    await agent.get(`/api/v1/users/${targetId}`).expect(403);
  });

  it('setup is refused once TOTP is enabled', async () => {
    const { agent } = await adminWithTotp();
    await agent.post('/api/v1/auth/mfa/setup').expect(409);
  });

  it('admin with TOTP gets a challenge, not a session', async () => {
    const { secret } = await adminWithTotp();
    const agent = request.agent(app.getHttpServer());
    const res = await login(agent).expect(200);
    expect(res.body).toEqual({ mfaRequired: true });
    expect(cookieNames(res)).toEqual(['mc_mfa']);
    await agent.get('/api/v1/auth/me').expect(401);
    const verified = await agent
      .post('/api/v1/auth/mfa/verify')
      .send({ code: totpCode(secret, new Date(Date.now() + NEXT_STEP)) })
      .expect(200);
    expect(cookieNames(verified)).toEqual(
      expect.arrayContaining(['mc_access', 'mc_refresh', 'mc_mfa']),
    );
    await agent.get(`/api/v1/users/${targetId}`).expect(200);
  });

  it('verify without a challenge is 401', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/mfa/verify')
      .send({ code: '123456' })
      .expect(401);
  });

  it('the MFA challenge is not an access token', async () => {
    await adminWithTotp();
    const res = await login(request.agent(app.getHttpServer())).expect(200);
    const challenge = String(res.headers['set-cookie']).match(
      /mc_mfa=([^;]+)/,
    )![1];
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', `mc_access=${challenge}`)
      .expect(401);
  });

  it('refresh keeps the verified flag', async () => {
    const { agent } = await adminWithTotp();
    await agent.post('/api/v1/auth/refresh').expect(200);
    await agent.get(`/api/v1/users/${targetId}`).expect(200);
  });

  it('refresh does not verify an unverified session', async () => {
    const agent = request.agent(app.getHttpServer());
    await login(agent).expect(200);
    await agent.post('/api/v1/auth/refresh').expect(200);
    await agent.get(`/api/v1/users/${targetId}`).expect(403);
  });

  it('a replayed TOTP code is refused', async () => {
    const { secret } = await adminWithTotp();
    const code = totpCode(secret, new Date(Date.now() + NEXT_STEP));
    const first = request.agent(app.getHttpServer());
    await login(first).expect(200);
    await first.post('/api/v1/auth/mfa/verify').send({ code }).expect(200);
    const second = request.agent(app.getHttpServer());
    await login(second).expect(200);
    await second.post('/api/v1/auth/mfa/verify').send({ code }).expect(401);
  });

  it('admins cannot sign in with an SMS code', async () => {
    const code = await loginCode(app, '+2290190000004');
    await request(app.getHttpServer())
      .post('/api/v1/auth/otp/login')
      .send({ phone: '+2290190000004', code })
      .expect(403);
  });

  it('family users are unaffected', async () => {
    const agent = request.agent(app.getHttpServer());
    await agent
      .post('/api/v1/auth/login')
      .send({ email: 'other@example.com', password: ADMIN_PASSWORD })
      .expect(200);
    await agent.get('/api/v1/auth/me').expect(200);
  });

  it('five wrong codes lock TOTP for the account, from any device', async () => {
    const { secret } = await adminWithTotp();
    for (let i = 0; i < 5; i++) {
      const agent = request.agent(app.getHttpServer());
      await login(agent).expect(200);
      await agent
        .post('/api/v1/auth/mfa/verify')
        .send({ code: '000000' })
        .expect(401);
    }
    const agent = request.agent(app.getHttpServer());
    await login(agent).expect(200);
    const res = await agent
      .post('/api/v1/auth/mfa/verify')
      .send({ code: totpCode(secret, new Date(Date.now() + NEXT_STEP)) })
      .expect(429);
    expect(res.body.message).toBe(
      'Too many wrong codes, try again in 15 minutes',
    );
  });
});
