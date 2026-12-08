import type { INestApplication } from '@nestjs/common';
import { adminAgent, createTestApp, resetDatabase, signUp } from './app.js';
import { bookingSetup, localSlot, visitInProgress } from './fixtures.js';

describe('admin overview (e2e)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createTestApp();
  });
  beforeEach(() => resetDatabase(app));
  afterAll(() => app.close());

  describe('users', () => {
    it('SUPPORT lists customers, never the team, and the read is audited', async () => {
      const s = await bookingSetup(app);
      const support = await adminAgent(app, ['SUPPORT']);
      const { body } = await support.agent
        .get('/api/v1/admin/users')
        .expect(200);
      expect(body.nextCursor).toBeNull();
      expect(body.items.map((u: { role: string }) => u.role).sort()).toEqual([
        'COMPANION',
        'FAMILY',
      ]);
      expect(body.items[0]).toEqual({
        id: expect.any(String),
        firstName: expect.any(String),
        lastName: 'Test',
        phone: expect.stringMatching(/^\+229/),
        role: expect.any(String),
        status: 'ACTIVE',
        createdAt: expect.any(String),
      });
      expect(
        await s.prisma.auditLog.count({
          where: { action: 'admin.users.read' },
        }),
      ).toBe(1);
    });

    it('filters by role, status and a name or phone fragment', async () => {
      const s = await bookingSetup(app);
      const support = await adminAgent(app, ['SUPPORT']);
      const ids = async (query: string) =>
        (
          await support.agent.get(`/api/v1/admin/users?${query}`).expect(200)
        ).body.items.map((u: { id: string }) => u.id);

      expect(await ids('role=FAMILY')).toEqual([s.holder.id]);
      expect(await ids('q=nad')).toEqual([s.holder.id]);
      expect(await ids(`q=${s.holder.phone.slice(-6)}`)).toEqual([s.holder.id]);
      expect(await ids('status=SUSPENDED')).toEqual([]);
      await support.agent
        .patch(`/api/v1/admin/users/${s.holder.id}/status`)
        .send({ status: 'SUSPENDED' })
        .expect(204);
      expect(await ids('status=SUSPENDED')).toEqual([s.holder.id]);
      await support.agent.get('/api/v1/admin/users?role=ADMIN').expect(400);
      await support.agent.get('/api/v1/admin/users?cursor=abc').expect(400);
    });

    it('pages 50 at a time, newest first, without a gap or a repeat', async () => {
      const prisma = (await bookingSetup(app)).prisma;
      const t0 = Date.now();
      await prisma.user.createMany({
        data: Array.from({ length: 58 }, (_, i) => ({
          phone: `+22901500000${String(i).padStart(2, '0')}`,
          firstName: `U${i}`,
          lastName: 'Page',
          role: 'FAMILY' as const,
          // Two accounts share each instant: paging must not skip either.
          createdAt: new Date(t0 + Math.floor(i / 2) * 1000 + 60_000),
        })),
      });
      const support = await adminAgent(app, ['SUPPORT']);
      const first = (await support.agent.get('/api/v1/admin/users').expect(200))
        .body;
      expect(first.items).toHaveLength(50);
      const second = (
        await support.agent
          .get(`/api/v1/admin/users?cursor=${first.nextCursor}`)
          .expect(200)
      ).body;
      expect(second.items).toHaveLength(10);
      expect(second.nextCursor).toBeNull();
      const all = [...first.items, ...second.items];
      expect(new Set(all.map((u: { id: string }) => u.id)).size).toBe(60);
      expect(all[0].lastName).toBe('Page');
    });

    it('is closed to other permissions and to customers', async () => {
      const ops = await adminAgent(app, ['OPS']);
      await ops.agent.get('/api/v1/admin/users').expect(403);
      const family = await signUp(app, 'FAMILY');
      await family.agent.get('/api/v1/admin/users').expect(403);
    });
  });

  describe('visits', () => {
    it('OPS lists visits with the people on them, filtered by status and dates', async () => {
      const s = await bookingSetup(app);
      const running = await visitInProgress(s, 2);
      const { body: planned } = await s.book(localSlot(5)).expect(201);
      const ops = await adminAgent(app, ['OPS']);
      const list = async (query = '') =>
        (await ops.agent.get(`/api/v1/admin/visits?${query}`).expect(200)).body;

      const all = await list();
      expect(all.nextCursor).toBeNull();
      expect(all.items.map((v: { id: string }) => v.id)).toEqual([
        planned.id,
        running.id,
      ]);
      expect(all.items[1]).toEqual({
        id: running.id,
        status: 'IN_PROGRESS',
        kind: expect.any(String),
        scheduledStart: expect.any(String),
        scheduledEnd: expect.any(String),
        senior: { firstName: 'Afiavi', lastName: 'Adjovi', city: 'Cotonou' },
        companion: { firstName: expect.any(String), lastName: 'Test' },
      });
      expect((await list('status=PLANNED')).items).toHaveLength(1);
      const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
      expect(
        (await list(`from=${tomorrow}`)).items.map((v: { id: string }) => v.id),
      ).toEqual([planned.id]);
      expect(
        (await list(`to=${tomorrow}`)).items.map((v: { id: string }) => v.id),
      ).toEqual([running.id]);
      await ops.agent.get('/api/v1/admin/visits?status=LATER').expect(400);
      await ops.agent.get('/api/v1/admin/visits?from=demain').expect(400);
    });

    it('is closed to other permissions', async () => {
      const support = await adminAgent(app, ['SUPPORT']);
      await support.agent.get('/api/v1/admin/visits').expect(403);
      await support.agent.get('/api/v1/admin/stats').expect(403);
    });
  });

  it('stats count what the team has to follow', async () => {
    const s = await bookingSetup(app);
    await visitInProgress(s, 2);
    await s.holder.agent
      .post(`/api/v1/seniors/${s.seniorId}/alerts`)
      .expect(201);
    await signUp(app, 'SENIOR');
    await s.prisma.user.update({
      where: { id: (await signUp(app, 'FAMILY')).id },
      data: { deletedAt: new Date() },
    });
    const ops = await adminAgent(app, ['OPS']);
    const { body } = await ops.agent.get('/api/v1/admin/stats').expect(200);
    expect(body).toEqual({
      users: { FAMILY: 1, SENIOR: 1, COMPANION: 1, AFFILIATE: 0 },
      seniors: 1,
      activeSubscriptions: 1,
      visitsThisMonth: { upcoming: 1, done: 0, cancelled: 0 },
      openAlerts: 1,
      pendingVerifications: 0,
    });
  });
});
