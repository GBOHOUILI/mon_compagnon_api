import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AdminPermission } from '../src/generated/prisma/client.js';
import { AdminGrantsService } from '../src/modules/admin/admin-grants.service.js';
import { totpCode } from '../src/modules/auth/mfa/totp.js';
import {
  ADMIN_PASSWORD,
  createAdmin,
  createTestApp,
  resetDatabase,
} from './app.js';

describe('admin permissions (e2e)', () => {
  let app: INestApplication;
  let targetId: string;

  /** Signed-in admin with TOTP on, as a ready agent. */
  async function signedIn(email: string) {
    const agent = request.agent(app.getHttpServer());
    await agent
      .post('/api/v1/auth/login')
      .send({ email, password: ADMIN_PASSWORD })
      .expect(200);
    const { body } = await agent.post('/api/v1/auth/mfa/setup').expect(201);
    await agent
      .post('/api/v1/auth/mfa/enable')
      .send({ code: totpCode(body.secret, new Date()) })
      .expect(200);
    return agent;
  }

  beforeAll(async () => {
    app = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(app);
    targetId = (
      await createAdmin(app, {
        email: 'famille@example.com',
        phone: '+2290190000005',
        role: 'FAMILY',
      })
    ).id;
  });
  afterAll(() => app.close());

  it('an admin without SUPPORT cannot read a user', async () => {
    await createAdmin(app);
    const agent = await signedIn('equipe@example.com');
    await agent.get(`/api/v1/users/${targetId}`).expect(403);
  });

  it('revoking a permission applies on the next request', async () => {
    const admin = await createAdmin(app);
    const grants = app.get(AdminGrantsService);
    await grants.replace(admin.id, [AdminPermission.SUPPORT], admin.id);
    const agent = await signedIn('equipe@example.com');
    await agent.get(`/api/v1/users/${targetId}`).expect(200);
    await grants.replace(admin.id, [], admin.id);
    await agent.get(`/api/v1/users/${targetId}`).expect(403);
  });

  it('a super admin passes admin routes without grants', async () => {
    await createAdmin(app, {
      email: 'super@example.com',
      phone: '+2290190000099',
      role: 'SUPER_ADMIN',
    });
    const agent = await signedIn('super@example.com');
    await agent.get(`/api/v1/users/${targetId}`).expect(200);
  });
});
