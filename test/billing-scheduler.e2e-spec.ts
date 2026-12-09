import { vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { BillingScheduler } from '../src/modules/billing/billing.scheduler.js';
import { LedgerService } from '../src/modules/ledger/ledger.service.js';
import { PAYMENT_PROVIDER } from '../src/modules/payments/providers/payment.provider.js';
import { createTestApp, resetDatabase, signUp } from './app.js';
import {
  bell,
  clearBell,
  familyCircle,
  localSlot,
  seedPlans,
  verifiedCompanion,
} from './fixtures.js';

type Agent = Awaited<ReturnType<typeof signUp>>['agent'];
const DAY = 86_400_000;

describe('billing scheduler (e2e)', () => {
  let app: INestApplication;
  let scheduler: BillingScheduler;
  beforeAll(async () => {
    app = await createTestApp();
    scheduler = app.get(BillingScheduler);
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

  /** Holder + one member, Standard plan active until `periodEnd`. */
  async function running(periodEnd: Date) {
    await seedPlans(app);
    const c = await familyCircle(app);
    const member = await c.add('MEMBER');
    const plan = await c.prisma.plan.findUniqueOrThrow({
      where: { code: 'STANDARD_2026' },
    });
    const sub = await c.prisma.subscription.create({
      data: {
        seniorId: c.seniorId,
        circleId: c.circleId,
        planId: plan.id,
        status: 'ACTIVE',
        currentPeriodStart: new Date(periodEnd.getTime() - 30 * DAY),
        currentPeriodEnd: periodEnd,
      },
    });
    const cycles = () =>
      c.prisma.billingCycle.findMany({ where: { subscriptionId: sub.id } });
    const status = async () =>
      (await c.prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } }))
        .status;
    await clearBell(app);
    return { ...c, member, sub, cycles, status };
  }

  it('opens the next cycle once, billingLeadDays before the end', async () => {
    const now = new Date();
    const { cycles } = await running(new Date(now.getTime() + 11 * DAY));
    await scheduler.tick(now);
    expect(await cycles()).toHaveLength(0);
    const later = new Date(now.getTime() + DAY);
    await Promise.all([scheduler.tick(later), scheduler.tick(later)]);
    await scheduler.tick(later);
    const [cycle, ...rest] = await cycles();
    expect(rest).toHaveLength(0);
    expect(cycle).toMatchObject({ amountDueXof: 22000, status: 'OPEN' });
  });

  it('reminds the members who still owe their share at J-7, J-3, J-1', async () => {
    // 10:00 in Bénin: reminders only go out in the daytime.
    const now = new Date();
    now.setUTCHours(9, 0, 0, 0);
    const end = new Date(now.getTime() + 10 * DAY);
    const { holder, member, seniorId } = await running(end);
    await scheduler.tick(now);
    const j7 = new Date(end.getTime() - 7 * DAY);
    await Promise.all([scheduler.tick(j7), scheduler.tick(j7)]);
    const told = await bell(app, 'POT_REMINDER');
    expect(told.map((m) => m.to).sort()).toEqual(
      [holder.phone, member.phone].sort(),
    );
    expect(told[0].title).toMatch(
      /^Il manque 22000 FCFA dans la cagnotte de Afiavi pour le \d{2}\/\d{2}\/\d{4}\. Votre part : 11000 FCFA$/,
    );
    expect(told[0].link).toBe('/proche/paiements');
    await scheduler.tick(j7);
    expect(await bell(app, 'POT_REMINDER')).toHaveLength(2);

    await contribute(member.agent, seniorId, 11000);
    await clearBell(app);
    await scheduler.tick(new Date(end.getTime() - 3 * DAY));
    const later = await bell(app, 'POT_REMINDER');
    expect(later.map((m) => m.to)).toEqual([holder.phone]);
    expect(later[0].title).toContain('Il manque 11000 FCFA');
  });

  it('calls the holder when the pot is short, then the pot can still finish', async () => {
    const now = new Date();
    const c = await running(new Date(now.getTime() - 3_600_000));
    await contribute(c.holder.agent, c.seniorId, 10000);
    await scheduler.tick(now);
    expect(await c.status()).toBe('HOLDER_CALLED');
    const [cycle] = await c.cycles();
    expect(cycle.status).toBe('HOLDER_CALLED');
    expect(cycle.holderDeadlineAt!.getTime() - cycle.dueAt.getTime()).toBe(
      5 * DAY,
    );
    const called = await bell(app, 'HOLDER_CALLED');
    expect(called.map((m) => m.to)).toEqual([c.holder.phone]);
    expect(called[0].title).toMatch(
      /^La cagnotte de Afiavi n'a pas suffi\. Il reste 12000 FCFA à payer avant le \d{2}\/\d{2}\/\d{4}, sinon les visites seront suspendues$/,
    );
    expect(
      await c.prisma.auditLog.count({
        where: { action: 'billing.holder_called' },
      }),
    ).toBe(1);

    const companion = await verifiedCompanion(app);
    await c.holder.agent
      .post(`/api/v1/seniors/${c.seniorId}/visits`)
      .send({ companionId: companion.companionId, start: localSlot(2) })
      .expect(201);

    await contribute(c.holder.agent, c.seniorId, 12000);
    expect(await c.status()).toBe('ACTIVE');
    expect((await c.cycles())[0].status).toBe('PAID');
  });

  it('suspends after the grace period and cancels the visits to come', async () => {
    const now = new Date();
    const c = await running(new Date(now.getTime() - 3_600_000));
    await contribute(c.holder.agent, c.seniorId, 10000);
    await scheduler.tick(now);
    const companion = await verifiedCompanion(app);
    const { body: visit } = await c.holder.agent
      .post(`/api/v1/seniors/${c.seniorId}/visits`)
      .send({ companionId: companion.companionId, start: localSlot(2) })
      .expect(201);
    const late = new Date(now.getTime() + 6 * DAY);
    await Promise.all([scheduler.tick(late), scheduler.tick(late)]);
    expect(await c.status()).toBe('SUSPENDED');
    expect((await c.cycles())[0].status).toBe('DEFAULTED');
    const cancelled = await c.prisma.visit.findUniqueOrThrow({
      where: { id: visit.id },
    });
    expect(cancelled.status).toBe('CANCELLED');
    expect(cancelled.lateCancelFeeXof).toBeNull();
    expect(await app.get(LedgerService).potBalance(c.circleId)).toBe(10000);
    const suspended = await bell(app, 'PLAN_SUSPENDED');
    expect(suspended.map((m) => m.to).sort()).toEqual(
      [c.holder.phone, c.member.phone].sort(),
    );
    expect(suspended[0].title).toBe(
      "La formule de Afiavi est suspendue faute de paiement. L'argent versé reste dans la cagnotte",
    );
    expect(
      await c.prisma.auditLog.count({ where: { action: 'billing.suspended' } }),
    ).toBe(1);
  });

  it('leaves a freshly chosen plan waiting for money, never calls the holder', async () => {
    await seedPlans(app);
    const c = await familyCircle(app);
    await c.holder.agent
      .put(`/api/v1/seniors/${c.seniorId}/subscription`)
      .send({ planCode: 'STANDARD_2026' })
      .expect(200);
    await clearBell(app);
    await scheduler.tick(new Date(Date.now() + 10 * DAY));
    const sub = await c.prisma.subscription.findUniqueOrThrow({
      where: { seniorId: c.seniorId },
    });
    expect(sub.status).toBe('PENDING');
    expect(await bell(app, 'POT_REMINDER')).toHaveLength(0);
    expect(await bell(app, 'HOLDER_CALLED')).toHaveLength(0);
    const companion = await verifiedCompanion(app);
    await c.holder.agent
      .post(`/api/v1/seniors/${c.seniorId}/visits`)
      .send({ companionId: companion.companionId, start: localSlot(2) })
      .expect(409);
  });

  it('checks again a payment the provider could not answer', async () => {
    const c = await running(new Date(Date.now() + 20 * DAY));
    const { body } = await c.holder.agent
      .post(`/api/v1/seniors/${c.seniorId}/pot/contributions`)
      .send({ amountXof: 5000, idempotencyKey: randomUUID() })
      .expect(201);
    await c.holder.agent
      .post(`/api/v1/payments/${body.paymentId}/confirm`)
      .send({ transactionId: 'fake-UNKNOWN-5000' })
      .expect(202);
    const provider = app.get<{ verify: (id: string) => Promise<unknown> }>(
      PAYMENT_PROVIDER,
    );
    const spy = vi.spyOn(provider, 'verify').mockResolvedValue({
      status: 'SUCCESS',
      amountXof: 5000,
      feesXof: 0,
      feePaidBy: 'customer',
    });
    await scheduler.tick(new Date());
    expect(spy).toHaveBeenCalledWith('fake-UNKNOWN-5000');
    spy.mockRestore();
    expect(await app.get(LedgerService).potBalance(c.circleId)).toBe(5000);
  });

  it('lets a suspended family start again by choosing a plan', async () => {
    const now = new Date();
    const c = await running(new Date(now.getTime() - 3_600_000));
    await scheduler.tick(now);
    await scheduler.tick(new Date(now.getTime() + 6 * DAY));
    expect(await c.status()).toBe('SUSPENDED');
    await c.holder.agent
      .put(`/api/v1/seniors/${c.seniorId}/subscription`)
      .send({ planCode: 'STANDARD_2026' })
      .expect(200);
    expect(await c.status()).toBe('PENDING');
    await contribute(c.holder.agent, c.seniorId, 22000);
    expect(await c.status()).toBe('ACTIVE');
  });
});
