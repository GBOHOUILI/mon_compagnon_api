import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { LedgerService } from '../src/modules/ledger/ledger.service.js';
import { adminAgent, createTestApp, resetDatabase, signUp } from './app.js';
import { familyCircle, seedPlans } from './fixtures.js';

type Agent = Awaited<ReturnType<typeof signUp>>['agent'];
const DAY = 86_400_000;

describe('billing cycles (e2e)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createTestApp();
  });
  beforeEach(() => resetDatabase(app));
  afterAll(() => app.close());

  async function contribute(agent: Agent, seniorId: string, amountXof: number) {
    const { body } = await agent
      .post(`/api/v1/seniors/${seniorId}/pot/contributions`)
      .send({ amountXof, idempotencyKey: randomUUID() })
      .expect(201);
    await agent
      .post(`/api/v1/payments/${body.paymentId}/confirm`)
      .send({ transactionId: `fake-SUCCESS-${amountXof}` })
      .expect(200);
  }

  async function chosen() {
    await seedPlans(app);
    const c = await familyCircle(app);
    await c.holder.agent
      .put(`/api/v1/seniors/${c.seniorId}/subscription`)
      .send({ planCode: 'STANDARD_2026' })
      .expect(200);
    const sub = () =>
      c.prisma.subscription.findUniqueOrThrow({
        where: { seniorId: c.seniorId },
      });
    const cycles = async () =>
      c.prisma.billingCycle.findMany({
        where: { subscriptionId: (await sub()).id },
      });
    return { ...c, sub, cycles };
  }

  it('opens the first cycle when the holder chooses a plan', async () => {
    const { sub, cycles, holder, seniorId } = await chosen();
    expect((await sub()).status).toBe('PENDING');
    const [cycle] = await cycles();
    expect(cycle).toMatchObject({ amountDueXof: 22000, status: 'OPEN' });
    await holder.agent
      .put(`/api/v1/seniors/${seniorId}/subscription`)
      .send({ planCode: 'PREMIUM_2026' })
      .expect(200);
    const after = await cycles();
    expect(after).toHaveLength(1);
    expect(after[0].amountDueXof).toBeGreaterThan(22000);
    const { body } = await holder.agent
      .get(`/api/v1/seniors/${seniorId}/pot`)
      .expect(200);
    expect(body.cycle).toMatchObject({ missingXof: after[0].amountDueXof });
  });

  it('activates the plan when the pot covers the cycle', async () => {
    const { sub, cycles, holder, seniorId, circleId, prisma } = await chosen();
    await contribute(holder.agent, seniorId, 10000);
    expect((await sub()).status).toBe('PENDING');
    await contribute(holder.agent, seniorId, 12000);
    const active = await sub();
    expect(active.status).toBe('ACTIVE');
    const days =
      (active.currentPeriodEnd!.getTime() -
        active.currentPeriodStart!.getTime()) /
      DAY;
    expect(days).toBeGreaterThanOrEqual(28);
    expect(days).toBeLessThanOrEqual(31);
    expect((await cycles())[0].status).toBe('PAID');
    expect(await app.get(LedgerService).potBalance(circleId)).toBe(0);
    expect(
      await app.get(LedgerService).balance({ type: 'PLATFORM_REVENUE' }),
    ).toBe(22000);
    expect(
      await prisma.auditLog.count({ where: { action: 'billing.settled' } }),
    ).toBe(1);
  });

  it('settles from cash recorded by finance', async () => {
    const { sub, seniorId } = await chosen();
    const finance = await adminAgent(app, ['FINANCE']);
    await finance.agent
      .post(`/api/v1/admin/seniors/${seniorId}/pot/manual`)
      .send({ amountXof: 22000, note: 'Espèces', idempotencyKey: randomUUID() })
      .expect(201);
    expect((await sub()).status).toBe('ACTIVE');
  });

  it('no longer activates by hand', async () => {
    const { sub } = await chosen();
    const finance = await adminAgent(app, ['FINANCE']);
    await finance.agent
      .post(`/api/v1/admin/subscriptions/${(await sub()).id}/activate`)
      .expect(404);
  });
});
