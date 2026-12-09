import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { PrismaService } from '../src/core/prisma/prisma.service.js';
import type { MemorySmsSender } from '../src/modules/auth/otp/sms.sender.js';
import { SMS_SENDER } from '../src/modules/auth/otp/sms.sender.js';
import { BillingScheduler } from '../src/modules/billing/billing.scheduler.js';
import { BillingService } from '../src/modules/billing/billing.service.js';
import { adminAgent, createTestApp, resetDatabase } from './app.js';
import { familyCircle, seedPlans } from './fixtures.js';

const DAY = 86_400_000;
/** 02:00 and 10:00 in Bénin (UTC+1) on a given UTC day. */
const benin = (day: string, hour: number) =>
  new Date(`${day}T${String(hour - 1).padStart(2, '0')}:00:00Z`);

describe('billing fixes (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let sms: MemorySmsSender;
  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    sms = app.get<MemorySmsSender>(SMS_SENDER);
  });
  beforeEach(() => resetDatabase(app));
  afterAll(() => app.close());

  async function pending() {
    await seedPlans(app);
    const c = await familyCircle(app);
    await c.holder.agent
      .put(`/api/v1/seniors/${c.seniorId}/subscription`)
      .send({ planCode: 'STANDARD_2026' })
      .expect(200);
    return c;
  }

  it('records the cash once when the team sends the same entry twice', async () => {
    const c = await pending();
    const finance = await adminAgent(app, ['FINANCE']);
    const entry = {
      amountXof: 22000,
      note: 'Espèces',
      idempotencyKey: randomUUID(),
    };
    const url = `/api/v1/admin/seniors/${c.seniorId}/pot/manual`;
    const [a, b] = await Promise.all([
      finance.agent.post(url).send(entry),
      finance.agent.post(url).send(entry),
    ]);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(a.body.paymentId).toBe(b.body.paymentId);
    expect(await prisma.payment.count({ where: { provider: 'MANUAL' } })).toBe(
      1,
    );
    await finance.agent
      .post(url)
      .send({ ...entry, amountXof: 5000 })
      .expect(409);
  });

  it('audits a settled cycle once, however often it is settled', async () => {
    const c = await pending();
    const finance = await adminAgent(app, ['FINANCE']);
    await finance.agent
      .post(`/api/v1/admin/seniors/${c.seniorId}/pot/manual`)
      .send({ amountXof: 22000, note: 'Espèces', idempotencyKey: randomUUID() })
      .expect(201);
    const cycle = await prisma.billingCycle.findFirstOrThrow();
    expect(cycle.status).toBe('PAID');
    await app.get(BillingService).settle(cycle.id, new Date());
    expect(
      await prisma.auditLog.count({ where: { action: 'billing.settled' } }),
    ).toBe(1);
  });

  it('refuses a transaction made for another payment', async () => {
    const c = await pending();
    const open = async () =>
      (
        await c.holder.agent
          .post(`/api/v1/seniors/${c.seniorId}/pot/contributions`)
          .send({ amountXof: 5000, idempotencyKey: randomUUID() })
          .expect(201)
      ).body.paymentId as string;
    const mine = await open();
    const other = await open();
    const res = await c.holder.agent
      .post(`/api/v1/payments/${other}/confirm`)
      .send({ transactionId: `fake-SUCCESS-5000-${mine}` })
      .expect(409);
    expect(res.body.message).toBe('Transaction belongs to another payment');
    await c.holder.agent
      .post(`/api/v1/payments/${mine}/confirm`)
      .send({ transactionId: `fake-SUCCESS-5000-${mine}` })
      .expect(200);
  });

  it('sends pot reminders in the daytime only', async () => {
    await seedPlans(app);
    const c = await familyCircle(app);
    const plan = await prisma.plan.findUniqueOrThrow({
      where: { code: 'STANDARD_2026' },
    });
    const end = benin('2027-03-20', 10);
    await prisma.subscription.create({
      data: {
        seniorId: c.seniorId,
        circleId: c.circleId,
        planId: plan.id,
        status: 'ACTIVE',
        currentPeriodStart: new Date(end.getTime() - 30 * DAY),
        currentPeriodEnd: end,
      },
    });
    const scheduler = app.get(BillingScheduler);
    await scheduler.tick(benin('2027-03-10', 10));
    sms.sent.length = 0;
    // Seven days before, at night: nothing; the same morning: the reminder.
    await scheduler.tick(benin('2027-03-14', 2));
    expect(sms.sent).toHaveLength(0);
    await scheduler.tick(benin('2027-03-13', 23));
    expect(sms.sent).toHaveLength(0);
    await scheduler.tick(benin('2027-03-14', 9));
    expect(sms.sent.map((m) => m.to)).toEqual([c.holder.phone]);
  });
});
