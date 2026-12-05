import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { LedgerService } from '../src/modules/ledger/ledger.service.js';
import { PaymentsService } from '../src/modules/payments/payments.service.js';
import { createTestApp, resetDatabase, signUp } from './app.js';
import { familyCircle } from './fixtures.js';

describe('payments (e2e)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createTestApp();
  });
  beforeEach(() => resetDatabase(app));
  afterAll(() => app.close());

  async function setup(amountXof = 5000) {
    const circle = await familyCircle(app);
    const payment = await app.get(PaymentsService).open({
      payerId: circle.holder.id,
      circleId: circle.circleId,
      amountXof,
      idempotencyKey: randomUUID(),
    });
    const confirm = (transactionId: string, agent = circle.holder.agent) =>
      agent
        .post(`/api/v1/payments/${payment.id}/confirm`)
        .send({ transactionId });
    const pot = () => app.get(LedgerService).potBalance(circle.circleId);
    return { ...circle, payment, confirm, pot };
  }

  const webhook = (body: object, secret = 'test-hook-secret') =>
    request(app.getHttpServer())
      .post('/api/v1/payments/kkiapay/webhook')
      .set('x-kkiapay-secret', secret)
      .send(body);

  it('counts a payment once the provider confirms it', async () => {
    const { confirm, pot } = await setup();
    const { body } = await confirm('fake-SUCCESS-5000').expect(200);
    expect(body).toMatchObject({ status: 'SUCCEEDED', amountXof: 5000 });
    expect(await pot()).toBe(5000);
    await confirm('fake-SUCCESS-5000').expect(200);
    expect(await pot()).toBe(5000);
  });

  it('counts once when the browser and the webhook arrive together', async () => {
    const { confirm, pot, payment } = await setup();
    const [a, b] = await Promise.all([
      confirm('fake-SUCCESS-5000'),
      webhook({ transactionId: 'fake-SUCCESS-5000', partnerId: payment.id }),
    ]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(await pot()).toBe(5000);
  });

  it('refuses a smaller amount or a failed transaction', async () => {
    const { confirm, pot } = await setup();
    const { body } = await confirm('fake-SUCCESS-1000').expect(200);
    expect(body.status).toBe('FAILED');
    expect(await pot()).toBe(0);
    await confirm('fake-SUCCESS-5000').expect(409);
  });

  it('uses one provider transaction for one payment only', async () => {
    const first = await setup();
    await first.confirm('fake-SUCCESS-5000').expect(200);
    const second = await app.get(PaymentsService).open({
      payerId: first.holder.id,
      circleId: first.circleId,
      amountXof: 5000,
      idempotencyKey: randomUUID(),
    });
    await first.holder.agent
      .post(`/api/v1/payments/${second.id}/confirm`)
      .send({ transactionId: 'fake-SUCCESS-5000' })
      .expect(409);
    expect(await first.pot()).toBe(5000);
  });

  it('ignores a webhook with a bad secret', async () => {
    const { payment, pot } = await setup();
    await webhook(
      { transactionId: 'fake-SUCCESS-5000', partnerId: payment.id },
      'wrong',
    ).expect(401);
    expect(await pot()).toBe(0);
    await webhook({ transactionId: 'x', partnerId: randomUUID() }).expect(200);
  });

  it('lets only the payer confirm', async () => {
    const { confirm } = await setup();
    const other = await signUp(app, 'FAMILY');
    await confirm('fake-SUCCESS-5000', other.agent).expect(404);
  });

  it('returns the same payment for the same idempotency key', async () => {
    const { holder, circleId } = await familyCircle(app);
    const payments = app.get(PaymentsService);
    const key = randomUUID();
    const input = {
      payerId: holder.id,
      circleId,
      amountXof: 3000,
      idempotencyKey: key,
    };
    const a = await payments.open(input);
    const b = await payments.open(input);
    expect(b.id).toBe(a.id);
    await expect(payments.open({ ...input, amountXof: 4000 })).rejects.toThrow(
      'Idempotency key reused',
    );
  });

  it('asks KkiaPay to send the webhook again while the answer is unknown', async () => {
    const { payment } = await setup();
    await webhook({
      transactionId: 'fake-UNKNOWN-5000',
      partnerId: payment.id,
    }).expect(503);
  });
});
