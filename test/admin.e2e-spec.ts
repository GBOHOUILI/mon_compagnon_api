import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/core/prisma/prisma.service.js';
import { AdminPermission } from '../src/generated/prisma/client.js';
import { AdminGrantsService } from '../src/modules/admin/admin-grants.service.js';
import { totpCode } from '../src/modules/auth/mfa/totp.js';
import {
  ADMIN_PASSWORD,
  createAdmin,
  createTestApp,
  resetDatabase,
  loginCode,
} from './app.js';

const newAdmin = {
  email: 'finance@example.com',
  phone: '+2290190000010',
  firstName: 'Fiacre',
  lastName: 'D.',
  password: 'un-mot-de-passe-long',
  permissions: ['FINANCE'],
};

describe('admin management (e2e)', () => {
  let app: INestApplication;
  let superId: string;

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
    superId = (
      await createAdmin(app, {
        email: 'super@example.com',
        phone: '+2290190000099',
        role: 'SUPER_ADMIN',
      })
    ).id;
  });
  afterAll(() => app.close());

  it('super admin creates an admin with permissions, audited', async () => {
    const agent = await signedIn('super@example.com');
    const created = await agent
      .post('/api/v1/admin/admins')
      .send(newAdmin)
      .expect(201);
    expect(created.body).toMatchObject({
      email: 'finance@example.com',
      role: 'ADMIN',
      permissions: ['FINANCE'],
      mfaEnabled: false,
    });
    expect(created.body).not.toHaveProperty('passwordHash');
    const list = await agent.get('/api/v1/admin/admins').expect(200);
    expect(list.body.map((a: { email: string }) => a.email)).toEqual(
      expect.arrayContaining(['super@example.com', 'finance@example.com']),
    );
    const audit = await agent.get('/api/v1/admin/audit').expect(200);
    expect(audit.body.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: 'admin.create',
          actorId: superId,
          entity: 'user',
          entityId: created.body.id,
        }),
        expect.objectContaining({
          action: 'auth.mfa.enable',
          actorId: superId,
        }),
      ]),
    );
  });

  it('the new admin can sign in and must set up TOTP', async () => {
    const agent = await signedIn('super@example.com');
    await agent.post('/api/v1/admin/admins').send(newAdmin).expect(201);
    const admin = request.agent(app.getHttpServer());
    await admin
      .post('/api/v1/auth/login')
      .send({ email: newAdmin.email, password: newAdmin.password })
      .expect(200);
    await admin.get('/api/v1/admin/audit').expect(403);
  });

  it('API cannot create a SUPER_ADMIN', async () => {
    const agent = await signedIn('super@example.com');
    await agent
      .post('/api/v1/admin/admins')
      .send({ ...newAdmin, role: 'SUPER_ADMIN' })
      .expect(400);
  });

  it('super admin replaces permissions, audited', async () => {
    const agent = await signedIn('super@example.com');
    const { body } = await agent
      .post('/api/v1/admin/admins')
      .send(newAdmin)
      .expect(201);
    await agent
      .put(`/api/v1/admin/admins/${body.id}/permissions`)
      .send({ permissions: ['OPS', 'ADS'] })
      .expect(204);
    expect(await app.get(AdminGrantsService).list(body.id)).toEqual([
      'OPS',
      'ADS',
    ]);
    const audit = await agent
      .get(`/api/v1/admin/audit?entity=user&entityId=${body.id}`)
      .expect(200);
    expect(audit.body.items[0]).toMatchObject({
      action: 'admin.permissions.replace',
      metadata: { permissions: ['OPS', 'ADS'] },
    });
  });

  it('an ADMIN cannot create admins or read the audit', async () => {
    const admin = await createAdmin(app);
    await app
      .get(AdminGrantsService)
      .replace(admin.id, Object.values(AdminPermission), superId);
    const agent = await signedIn('equipe@example.com');
    await agent.post('/api/v1/admin/admins').send(newAdmin).expect(403);
    await agent.get('/api/v1/admin/audit').expect(403);
  });

  it('SUPPORT suspends a user and kills their sessions', async () => {
    const phone = '+2290197000000';
    const family = request.agent(app.getHttpServer());
    const reg = await family
      .post('/api/v1/auth/register')
      .send({
        phone,
        code: await loginCode(app, phone),
        firstName: 'Koffi',
        lastName: 'A.',
        role: 'FAMILY',
      })
      .expect(201);
    const support = await createAdmin(app);
    await app
      .get(AdminGrantsService)
      .replace(support.id, [AdminPermission.SUPPORT], superId);
    const agent = await signedIn('equipe@example.com');
    await agent
      .patch(`/api/v1/admin/users/${reg.body.id}/status`)
      .send({ status: 'SUSPENDED' })
      .expect(204);
    await family.post('/api/v1/auth/refresh').expect(401);
    const audit = await app.get(PrismaService).auditLog.findFirst({
      where: { action: 'user.status.change' },
    });
    expect(audit).toMatchObject({
      actorId: support.id,
      entityId: reg.body.id,
      metadata: { status: 'SUSPENDED' },
    });
  });

  it('an admin cannot change the status of another admin account', async () => {
    const support = await createAdmin(app);
    await app
      .get(AdminGrantsService)
      .replace(support.id, [AdminPermission.SUPPORT], superId);
    const agent = await signedIn('equipe@example.com');
    await agent
      .patch(`/api/v1/admin/users/${superId}/status`)
      .send({ status: 'SUSPENDED' })
      .expect(403);
  });

  it('the last active SUPER_ADMIN cannot be suspended', async () => {
    const agent = await signedIn('super@example.com');
    const res = await agent
      .patch(`/api/v1/admin/users/${superId}/status`)
      .send({ status: 'SUSPENDED' })
      .expect(409);
    expect(res.body.message).toBe('Cannot suspend the last super admin');
  });

  it('audit pages are 50 long, newest first', async () => {
    const prisma = app.get(PrismaService);
    await prisma.auditLog.createMany({
      data: Array.from({ length: 60 }, (_, i) => ({
        action: `test.${i}`,
        entity: 'none',
      })),
    });
    const agent = await signedIn('super@example.com');
    const first = await agent.get('/api/v1/admin/audit').expect(200);
    expect(first.body.items).toHaveLength(50);
    expect(first.body.items[0].action).toBe('auth.mfa.enable');
    const second = await agent
      .get(`/api/v1/admin/audit?cursor=${first.body.nextCursor}`)
      .expect(200);
    expect(second.body.items).toHaveLength(11);
    expect(second.body.nextCursor).toBeNull();
  });

  it('an invalid audit cursor is a 400, not a 500', async () => {
    const agent = await signedIn('super@example.com');
    await agent.get('/api/v1/admin/audit?cursor=abc').expect(400);
  });
});
