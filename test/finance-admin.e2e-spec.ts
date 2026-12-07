import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { adminAgent, createTestApp, resetDatabase } from './app.js';
import {
  familyCircle,
  seedPlans,
  verifiedCompanion,
  visitInProgress,
} from './fixtures.js';

describe('finance figures (e2e)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createTestApp();
  });
  beforeEach(() => resetDatabase(app));
  afterAll(() => app.close());

  it('shows finance the payments received and where the money stands', async () => {
    await seedPlans(app);
    const circle = await familyCircle(app);
    const { holder, seniorId } = circle;
    await holder.agent
      .put(`/api/v1/seniors/${seniorId}/subscription`)
      .send({ planCode: 'STANDARD_2026' })
      .expect(200);
    const { body: opened } = await holder.agent
      .post(`/api/v1/seniors/${seniorId}/pot/contributions`)
      .send({ amountXof: 22000, idempotencyKey: randomUUID() })
      .expect(201);
    await holder.agent
      .post(`/api/v1/payments/${opened.paymentId}/confirm`)
      .send({ transactionId: 'fake-SUCCESS-22000' })
      .expect(200);
    const companion = await verifiedCompanion(app);
    const book = (start: string) =>
      holder.agent
        .post(`/api/v1/seniors/${seniorId}/visits`)
        .send({ companionId: companion.companionId, start });
    const visit = await visitInProgress({ ...circle, companion, book });
    await companion.agent
      .post(`/api/v1/visits/${visit.id}/complete`)
      .send({ report: 'Promenade au marché, bonne humeur, repas pris.' })
      .expect(200);

    const finance = await adminAgent(app, ['FINANCE']);
    const { body: summary } = await finance.agent
      .get('/api/v1/admin/finance/summary')
      .expect(200);
    expect(summary).toEqual({
      revenueMonthXof: 19500,
      companionDebtXof: 2500,
      affiliateDebtXof: 0,
      potsXof: 0,
      payoutsToSend: 0,
    });

    const { body: payments } = await finance.agent
      .get('/api/v1/admin/payments')
      .expect(200);
    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({
      amountXof: 22000,
      provider: 'FAKE',
      payer: { firstName: 'Nadège', lastName: 'Test' },
      senior: { firstName: 'Afiavi', lastName: 'Adjovi' },
    });
    expect(payments[0].confirmedAt).toBeTruthy();

    const ops = await adminAgent(app, ['OPS', 'MARKETING']);
    await ops.agent.get('/api/v1/admin/finance/summary').expect(403);
    await ops.agent.get('/api/v1/admin/payments').expect(403);
    await holder.agent.get('/api/v1/admin/payments').expect(403);
  });
});
