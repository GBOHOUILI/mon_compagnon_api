import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { adminAgent, createTestApp, resetDatabase, signUp } from './app.js';
import { familyCircle, seedPlans } from './fixtures.js';

describe('plans and subscriptions (e2e)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(app);
    await seedPlans(app);
  });
  afterAll(() => app.close());

  it('lists active plans publicly, cheapest first', async () => {
    const sa = await adminAgent(app, [], 'SUPER_ADMIN');
    const { body: old } = await sa.agent
      .post('/api/v1/admin/plans')
      .send({
        code: 'OLD_2025',
        name: 'Ancienne',
        priceXof: 10000,
        visitsIncluded: 2,
        visitMinutes: 90,
        companionFeeXof: 2000,
        wellbeingHistory: false,
      })
      .expect(201);
    await sa.agent
      .patch(`/api/v1/admin/plans/${old.id}`)
      .send({ active: false })
      .expect(200);
    const { body } = await request(app.getHttpServer())
      .get('/api/v1/plans')
      .expect(200);
    expect(body.map((p: { code: string }) => p.code)).toEqual([
      'STANDARD_2026',
      'PREMIUM_2026',
    ]);
    // What a companion earns is the margin: never shown outside the admin.
    expect(body[0]).toEqual({
      id: expect.any(String),
      code: 'STANDARD_2026',
      name: 'Standard',
      priceXof: 22000,
      visitsIncluded: 4,
      visitMinutes: 120,
      wellbeingHistory: false,
    });
  });

  it('never edits the price of a plan', async () => {
    const sa = await adminAgent(app, [], 'SUPER_ADMIN');
    const { body: plans } = await sa.agent.get('/api/v1/plans').expect(200);
    await sa.agent
      .patch(`/api/v1/admin/plans/${plans[0].id}`)
      .send({ priceXof: 1 })
      .expect(400);
    const ops = await adminAgent(app, ['OPS', 'FINANCE']);
    await ops.agent
      .post('/api/v1/admin/plans')
      .send({ code: 'X_2026' })
      .expect(403);
  });

  it('holder picks a plan, the pot activates it, usage starts at zero', async () => {
    const { holder, seniorId, add } = await familyCircle(app);
    const base = `/api/v1/seniors/${seniorId}/subscription`;
    const member = await add('MEMBER');
    await member.agent
      .put(base)
      .send({ planCode: 'STANDARD_2026' })
      .expect(403);
    const outsider = await signUp(app, 'FAMILY');
    await outsider.agent
      .put(base)
      .send({ planCode: 'STANDARD_2026' })
      .expect(404);

    const { body: sub } = await holder.agent
      .put(base)
      .send({ planCode: 'STANDARD_2026' })
      .expect(200);
    expect(sub).toMatchObject({
      status: 'PENDING',
      plan: { code: 'STANDARD_2026' },
    });
    expect(sub.plan.companionFeeXof).toBeUndefined();

    const finance = await adminAgent(app, ['FINANCE']);
    await finance.agent
      .post(`/api/v1/admin/seniors/${seniorId}/pot/manual`)
      .send({ amountXof: 22000, note: 'Espèces', idempotencyKey: randomUUID() })
      .expect(201);

    const { body } = await member.agent.get(base).expect(200);
    expect(body.plan.companionFeeXof).toBeUndefined();
    expect(body).toMatchObject({
      status: 'ACTIVE',
      visitsUsed: 0,
      visitsLeft: 4,
      credits: [],
    });
    expect(
      new Date(body.currentPeriodEnd) > new Date(body.currentPeriodStart),
    ).toBe(true);
    await holder.agent.put(base).send({ planCode: 'PREMIUM_2026' }).expect(409);
  });

  it('switches a pending plan and rejects unknown codes', async () => {
    const { holder, seniorId } = await familyCircle(app);
    const base = `/api/v1/seniors/${seniorId}/subscription`;
    await holder.agent
      .put(base)
      .send({ planCode: 'STANDARD_2026' })
      .expect(200);
    const { body } = await holder.agent
      .put(base)
      .send({ planCode: 'PREMIUM_2026' })
      .expect(200);
    expect(body.plan.code).toBe('PREMIUM_2026');
    await holder.agent.put(base).send({ planCode: 'GOLD' }).expect(404);
  });

  it('lists every plan to the super admin, inactive ones too', async () => {
    const sa = await adminAgent(app, [], 'SUPER_ADMIN');
    const { body: plans } = await sa.agent.get('/api/v1/plans').expect(200);
    await sa.agent
      .patch(`/api/v1/admin/plans/${plans[0].id}`)
      .send({ active: false })
      .expect(200);
    const { body } = await sa.agent.get('/api/v1/admin/plans').expect(200);
    expect(body.map((p: { code: string }) => p.code)).toEqual([
      'STANDARD_2026',
      'PREMIUM_2026',
    ]);
    expect(body[0].active).toBe(false);
    const ops = await adminAgent(app, ['OPS', 'FINANCE']);
    await ops.agent.get('/api/v1/admin/plans').expect(403);
  });

  it('lists subscriptions waiting for finance, with the senior and plan', async () => {
    const { holder, seniorId } = await familyCircle(app);
    await holder.agent
      .put(`/api/v1/seniors/${seniorId}/subscription`)
      .send({ planCode: 'STANDARD_2026' })
      .expect(200);
    const ops = await adminAgent(app, ['OPS']);
    await ops.agent
      .get('/api/v1/admin/subscriptions?status=PENDING')
      .expect(403);
    const finance = await adminAgent(app, ['FINANCE']);
    const { body } = await finance.agent
      .get('/api/v1/admin/subscriptions?status=PENDING')
      .expect(200);
    expect(body).toHaveLength(1);
    expect(body[0]).toMatchObject({
      status: 'PENDING',
      plan: { code: 'STANDARD_2026', priceXof: 22000 },
      senior: { id: seniorId },
    });
    expect(body[0].senior.firstName).toBeTruthy();
    await finance.agent
      .post(`/api/v1/admin/seniors/${seniorId}/pot/manual`)
      .send({ amountXof: 22000, note: 'Espèces', idempotencyKey: randomUUID() })
      .expect(201);
    const { body: after } = await finance.agent
      .get('/api/v1/admin/subscriptions?status=PENDING')
      .expect(200);
    expect(after).toHaveLength(0);
    await finance.agent
      .get('/api/v1/admin/subscriptions?status=NOPE')
      .expect(400);
  });

  it('answers null when there is no subscription', async () => {
    const { holder, seniorId } = await familyCircle(app);
    const res = await holder.agent
      .get(`/api/v1/seniors/${seniorId}/subscription`)
      .expect(200);
    expect(res.body).toEqual({});
  });
});
