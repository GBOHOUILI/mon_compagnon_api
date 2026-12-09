import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type { MemorySmsSender } from '../src/modules/auth/otp/sms.sender.js';
import { SMS_SENDER } from '../src/modules/auth/otp/sms.sender.js';
import { adminAgent, createTestApp, resetDatabase, signUp } from './app.js';
import { familyCircle } from './fixtures.js';

type Agent = Awaited<ReturnType<typeof signUp>>['agent'];

describe('family pot (e2e)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createTestApp();
  });
  beforeEach(() => resetDatabase(app));
  afterAll(() => app.close());

  /** Opens a contribution and pays it with the fake provider. */
  async function contribute(agent: Agent, seniorId: string, amountXof: number) {
    const { body } = await agent
      .post(`/api/v1/seniors/${seniorId}/pot/contributions`)
      .send({ amountXof, idempotencyKey: randomUUID() })
      .expect(201);
    expect(body.checkout).toEqual({ provider: 'FAKE' });
    await agent
      .post(`/api/v1/payments/${body.paymentId}/confirm`)
      .send({ transactionId: `fake-SUCCESS-${amountXof}` })
      .expect(200);
  }

  it('shows what each member put in', async () => {
    const { holder, seniorId } = await familyCircle(app);
    await contribute(holder.agent, seniorId, 5000);
    const { body } = await holder.agent
      .get(`/api/v1/seniors/${seniorId}/pot`)
      .expect(200);
    expect(body.balanceXof).toBe(5000);
    expect(body.cycle).toBeNull();
    expect(body.payments).toEqual([
      expect.objectContaining({
        firstName: 'Nadège',
        amountXof: 5000,
        provider: 'FAKE',
      }),
    ]);
    const outsider = await signUp(app, 'FAMILY');
    await outsider.agent.get(`/api/v1/seniors/${seniorId}/pot`).expect(404);
    await outsider.agent
      .post(`/api/v1/seniors/${seniorId}/pot/contributions`)
      .send({ amountXof: 1000, idempotencyKey: randomUUID() })
      .expect(404);
  });

  it('keeps the senior within the monthly cap set by the family', async () => {
    const { seniorId, add, prisma, holder } = await familyCircle(app);
    const member = await add('MEMBER');
    const senior = await add('SENIOR', 'SENIOR');
    const ask = (amountXof: number) =>
      senior.agent
        .post(`/api/v1/seniors/${seniorId}/pot/contributions`)
        .send({ amountXof, idempotencyKey: randomUUID() });
    await ask(1000).expect(403);
    await prisma.seniorProfile.update({
      where: { id: seniorId },
      data: { monthlySpendCapXof: 10000 },
    });
    const sms = app.get<MemorySmsSender>(SMS_SENDER);
    sms.sent.length = 0;
    await contribute(senior.agent, seniorId, 8000);
    expect(sms.sent.map((m) => m.to).sort()).toEqual(
      [holder.phone, member.phone].sort(),
    );
    expect(sms.sent[0].text).toBe(
      'Mon Compagnon : Afiavi a versé 8000 FCFA dans sa cagnotte.',
    );
    const before = await prisma.payment.count();
    await ask(3000).expect(409);
    // A payment opened but not yet confirmed counts too.
    await ask(1000).expect(201);
    await ask(1500).expect(409);
    expect(await prisma.payment.count()).toBe(before + 1);
  });

  it('lets finance record cash', async () => {
    const { holder, seniorId } = await familyCircle(app);
    const ops = await adminAgent(app, ['OPS']);
    await ops.agent
      .post(`/api/v1/admin/seniors/${seniorId}/pot/manual`)
      .send({
        amountXof: 22000,
        note: 'Espèces reçues à Cotonou',
        idempotencyKey: randomUUID(),
      })
      .expect(403);
    const finance = await adminAgent(app, ['FINANCE']);
    await finance.agent
      .post(`/api/v1/admin/seniors/${seniorId}/pot/manual`)
      .send({
        amountXof: 22000,
        note: 'Espèces reçues à Cotonou',
        idempotencyKey: randomUUID(),
      })
      .expect(201);
    const { body } = await holder.agent
      .get(`/api/v1/seniors/${seniorId}/pot`)
      .expect(200);
    expect(body.balanceXof).toBe(22000);
    expect(body.payments[0]).toMatchObject({
      provider: 'MANUAL',
      amountXof: 22000,
    });
  });

  it('refuses tiny or invalid amounts', async () => {
    const { holder, seniorId } = await familyCircle(app);
    await holder.agent
      .post(`/api/v1/seniors/${seniorId}/pot/contributions`)
      .send({ amountXof: 50, idempotencyKey: randomUUID() })
      .expect(400);
    await holder.agent
      .post(`/api/v1/seniors/${seniorId}/pot/contributions`)
      .send({ amountXof: 1000, idempotencyKey: 'nope' })
      .expect(400);
  });
});
