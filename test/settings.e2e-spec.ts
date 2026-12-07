import type { INestApplication } from '@nestjs/common';
import { PrismaService } from '../src/core/prisma/prisma.service.js';
import { adminAgent, createTestApp, resetDatabase } from './app.js';

describe('platform settings (e2e)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createTestApp();
  });
  beforeEach(() => resetDatabase(app));
  afterAll(() => app.close());

  it('lets the super admin read and change a setting', async () => {
    const sa = await adminAgent(app, [], 'SUPER_ADMIN');
    const before = await sa.agent.get('/api/v1/admin/settings').expect(200);
    expect(before.body.lateCancelFeeXof).toBe(2500);
    expect(before.body.lateCancelHours).toBe(24);
    await sa.agent
      .put('/api/v1/admin/settings')
      .send({ lateCancelFeeXof: 3000 })
      .expect(200);
    const after = await sa.agent.get('/api/v1/admin/settings').expect(200);
    expect(after.body.lateCancelFeeXof).toBe(3000);
    expect(after.body.visitCreditDays).toBe(90);
    const audit = await app
      .get(PrismaService)
      .auditLog.findFirst({ where: { action: 'settings.updated' } });
    expect(audit?.actorId).toBe(sa.id);
  });

  it('exposes the payout and reward settings, off by default', async () => {
    const sa = await adminAgent(app, [], 'SUPER_ADMIN');
    const before = await sa.agent.get('/api/v1/admin/settings').expect(200);
    expect(before.body.payoutMinXof).toBe(2000);
    expect(before.body.extraVisitPlatformFeeXof).toBe(5000);
    expect(before.body.rewardAutoApproveMaxXof).toBe(0);
    await sa.agent
      .put('/api/v1/admin/settings')
      .send({ payoutMinXof: 5000, rewardAutoApproveMaxXof: 2000 })
      .expect(200);
    const after = await sa.agent.get('/api/v1/admin/settings').expect(200);
    expect(after.body.payoutMinXof).toBe(5000);
    expect(after.body.rewardAutoApproveMaxXof).toBe(2000);
  });

  it('refuses admins, even with every permission', async () => {
    const admin = await adminAgent(app, [
      'OPS',
      'FINANCE',
      'ADS',
      'MODERATION',
      'SUPPORT',
      'MARKETING',
    ]);
    await admin.agent.get('/api/v1/admin/settings').expect(403);
    await admin.agent
      .put('/api/v1/admin/settings')
      .send({ lateCancelFeeXof: 0 })
      .expect(403);
  });

  it('rejects unknown keys and negative values', async () => {
    const sa = await adminAgent(app, [], 'SUPER_ADMIN');
    await sa.agent
      .put('/api/v1/admin/settings')
      .send({ visitPriceXof: 1 })
      .expect(400);
    await sa.agent
      .put('/api/v1/admin/settings')
      .send({ lateCancelHours: -1 })
      .expect(400);
  });
});
