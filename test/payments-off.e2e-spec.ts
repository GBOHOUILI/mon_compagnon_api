import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';

// The configuration is read when AppModule is first imported: set it before.
process.env.PAYMENT_PROVIDER = 'none';
const { createTestApp, resetDatabase } = await import('./app.js');
const { familyCircle } = await import('./fixtures.js');

describe('online payments switched off (e2e)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createTestApp();
  });
  beforeEach(() => resetDatabase(app));
  afterAll(async () => {
    await app.close();
    delete process.env.PAYMENT_PROVIDER;
  });

  it('refuses a contribution and records no payment', async () => {
    const { holder, seniorId, prisma } = await familyCircle(app);
    const { body } = await holder.agent
      .post(`/api/v1/seniors/${seniorId}/pot/contributions`)
      .send({ amountXof: 5000, idempotencyKey: randomUUID() })
      .expect(503);
    expect(body.message).toBe('Online payments are off');
    expect(await prisma.payment.count()).toBe(0);
  });
});
