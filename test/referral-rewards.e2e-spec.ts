import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/core/prisma/prisma.service.js';
import { RewardsService } from '../src/modules/referrals/rewards.service.js';
import { adminAgent, createTestApp, resetDatabase, smsCode } from './app.js';
import { localSlot, seedPlans, verifiedCompanion } from './fixtures.js';

const DAY = 86_400_000;
const REPORT = 'Promenade au marché, bonne humeur, repas pris en entier.';

type Role = 'FAMILY' | 'SENIOR' | 'COMPANION' | 'AFFILIATE';
let n = 0;

describe('referral rewards (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let rewards: RewardsService;
  let days: number;
  let paid: number;
  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    rewards = app.get(RewardsService);
  });
  beforeEach(async () => {
    await resetDatabase(app);
    await seedPlans(app);
    days = 1;
    paid = 0;
  });
  afterAll(() => app.close());

  async function register(role: Role = 'FAMILY', referralCode?: string) {
    n += 1;
    const phone = `+22901${String(40000000 + n).padStart(8, '0')}`;
    const agent = request.agent(app.getHttpServer());
    const res = await agent
      .post('/api/v1/auth/register')
      .send({
        phone,
        code: await smsCode(app, phone),
        firstName: `Ami${n}`,
        lastName: 'Test',
        role,
        referralCode,
      })
      .expect(201);
    const id = res.body.id as string;
    const code = async () =>
      (await agent.get('/api/v1/referrals/me').expect(200)).body.code as string;
    return { agent, id, phone, code };
  }
  type Account = Awaited<ReturnType<typeof register>>;

  async function program(over: object = {}) {
    const mk = await adminAgent(app, ['MARKETING']);
    n += 1;
    await mk.agent
      .post('/api/v1/admin/referral-programs')
      .send({
        code: `PROG_${n}`,
        referrerRole: 'FAMILY',
        referredRole: 'FAMILY',
        rewardKind: 'CREDIT',
        referrerRewardXof: 2000,
        qualifyRule: 'FIRST_PAID_VISIT',
        monthlyCapPerReferrer: 5,
        ...over,
      })
      .expect(201);
  }

  /** The account becomes the holder of a circle with a chosen Standard plan. */
  async function withSenior(holder: Account) {
    const { body: senior } = await holder.agent
      .post('/api/v1/seniors')
      .send({ firstName: 'Afiavi', lastName: 'Adjovi', city: 'Cotonou' })
      .expect(201);
    const seniorId = senior.id as string;
    await holder.agent
      .put(`/api/v1/seniors/${seniorId}/subscription`)
      .send({ planCode: 'STANDARD_2026' })
      .expect(200);
    const circle = await prisma.careCircle.findUniqueOrThrow({
      where: { seniorId },
    });
    return { holder, seniorId, circleId: circle.id };
  }
  type Family = Awaited<ReturnType<typeof withSenior>>;

  // The fake provider's reference is `fake-SUCCESS-<amount>` and a reference
  // pays once: each payment of a test gets its own amount.
  async function pay(f: Family) {
    paid += 1;
    const amountXof = 22000 + paid;
    const { body } = await f.holder.agent
      .post(`/api/v1/seniors/${f.seniorId}/pot/contributions`)
      .send({ amountXof, idempotencyKey: randomUUID() })
      .expect(201);
    await f.holder.agent
      .post(`/api/v1/payments/${body.paymentId}/confirm`)
      .send({ transactionId: `fake-SUCCESS-${amountXof}` })
      .expect(200);
  }

  type Companion = Awaited<ReturnType<typeof verifiedCompanion>>;

  async function visitDone(f: Family, companion: Companion) {
    days += 1;
    const { body: visit } = await f.holder.agent
      .post(`/api/v1/seniors/${f.seniorId}/visits`)
      .send({ companionId: companion.companionId, start: localSlot(days) })
      .expect(201);
    await companion.agent.post(`/api/v1/visits/${visit.id}/accept`).expect(200);
    const start = new Date(Date.now() - 10 * 60_000 - days * 1000);
    await prisma.visit.update({
      where: { id: visit.id },
      data: {
        scheduledStart: start,
        scheduledEnd: new Date(start.getTime() + 7.2e6),
      },
    });
    await companion.agent
      .post(`/api/v1/visits/${visit.id}/check-in`)
      .expect(200);
    await companion.agent
      .post(`/api/v1/visits/${visit.id}/complete`)
      .send({ report: REPORT })
      .expect(200);
  }

  const referralOf = (referredId: string) =>
    prisma.referral.findUniqueOrThrow({
      where: { referredId },
      include: { rewards: true },
    });

  /** A sponsor, and a family they brought that paid and had a visit. */
  async function qualifiedFamily(sponsor: Account) {
    const referred = await register('FAMILY', await sponsor.code());
    const family = await withSenior(referred);
    await pay(family);
    await visitDone(family, await verifiedCompanion(app));
    return { referred, family };
  }

  it('qualifies a family after its first payment and first visit', async () => {
    await program();
    const sponsor = await register();
    const referred = await register('FAMILY', await sponsor.code());
    const now = new Date();
    await rewards.tick(now);
    expect((await referralOf(referred.id)).status).toBe('PENDING');

    const family = await withSenior(referred);
    await pay(family);
    await rewards.tick(now);
    expect((await referralOf(referred.id)).status).toBe('PENDING');

    await visitDone(family, await verifiedCompanion(app));
    await rewards.tick(now);
    const referral = await referralOf(referred.id);
    expect(referral.status).toBe('QUALIFIED');
    expect(referral.qualifiedAt).toEqual(now);
    expect(referral.rewards).toHaveLength(1);
    expect(referral.rewards[0]).toMatchObject({
      type: 'REFERRER',
      kind: 'CREDIT',
      amountXof: 2000,
      status: 'HELD',
      beneficiaryId: sponsor.id,
      sourceId: referral.id,
      availableAt: new Date(now.getTime() + 14 * DAY),
    });
    expect(
      await prisma.auditLog.count({ where: { action: 'referral.qualified' } }),
    ).toBe(1);
  });

  it('creates one reward when the tick runs twice at once', async () => {
    await program();
    const sponsor = await register();
    const { referred } = await qualifiedFamily(sponsor);
    const now = new Date();
    await Promise.all([rewards.tick(now), rewards.tick(now)]);
    await rewards.tick(now);
    expect((await referralOf(referred.id)).rewards).toHaveLength(1);
    expect(
      await prisma.auditLog.count({ where: { action: 'referral.qualified' } }),
    ).toBe(1);
  });

  it('rejects a sponsor who sits in the referred circle', async () => {
    await program();
    const sponsor = await register();
    const { referred, family } = await qualifiedFamily(sponsor);
    await prisma.circleMember.create({
      data: { circleId: family.circleId, userId: sponsor.id, role: 'MEMBER' },
    });
    await rewards.tick(new Date());
    const referral = await referralOf(referred.id);
    expect(referral).toMatchObject({
      status: 'REJECTED',
      rejectReason: 'Same circle',
    });
    expect(referral.rewards).toEqual([]);
    expect(
      await prisma.auditLog.count({ where: { action: 'referral.rejected' } }),
    ).toBe(1);
  });

  it('stops at the monthly cap of the sponsor', async () => {
    await program({ monthlyCapPerReferrer: 1 });
    const sponsor = await register();
    const first = await qualifiedFamily(sponsor);
    await rewards.tick(new Date());
    const second = await qualifiedFamily(sponsor);
    await rewards.tick(new Date());
    expect((await referralOf(first.referred.id)).status).toBe('QUALIFIED');
    expect(await referralOf(second.referred.id)).toMatchObject({
      status: 'REJECTED',
      rejectReason: 'Monthly cap reached',
    });
  });

  it('qualifies a companion after the visits the program asks for', async () => {
    await program({
      referrerRole: 'COMPANION',
      referredRole: 'COMPANION',
      rewardKind: 'CASH',
      referrerRewardXof: 3000,
      qualifyRule: 'COMPANION_VISITS',
      qualifyCount: 2,
    });
    const sponsor = await register('COMPANION');
    const referred = await register('COMPANION', await sponsor.code());
    const profile = await prisma.companionProfile.create({
      data: {
        userId: referred.id,
        city: 'Cotonou',
        languages: ['fr'],
        verificationStatus: 'VERIFIED',
        verifiedAt: new Date(),
        availability: {
          create: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
            weekday,
            startMin: 7 * 60,
            endMin: 19 * 60,
          })),
        },
      },
    });
    const companion = { ...referred, companionId: profile.id };
    const family = await withSenior(await register());
    await pay(family);
    await visitDone(family, companion);
    await rewards.tick(new Date());
    expect((await referralOf(referred.id)).status).toBe('PENDING');

    await visitDone(family, companion);
    await rewards.tick(new Date());
    const referral = await referralOf(referred.id);
    expect(referral.status).toBe('QUALIFIED');
    expect(referral.rewards[0]).toMatchObject({
      type: 'REFERRER',
      kind: 'CASH',
      amountXof: 3000,
      beneficiaryId: sponsor.id,
    });
  });

  it('earns an affiliate a commission per paid month, a set number of times', async () => {
    await program({
      referrerRole: 'AFFILIATE',
      rewardKind: 'CASH',
      referrerRewardXof: 0,
      commissionPercent: 10,
      commissionMonths: 2,
    });
    const affiliate = await register('AFFILIATE');
    const { referred, family } = await qualifiedFamily(affiliate);
    const now = new Date();
    await rewards.tick(now);
    await rewards.tick(now);
    let referral = await referralOf(referred.id);
    expect(referral.status).toBe('QUALIFIED');
    expect(referral.rewards).toHaveLength(1);
    const [cycle] = await prisma.billingCycle.findMany();
    expect(referral.rewards[0]).toMatchObject({
      type: 'COMMISSION',
      kind: 'CASH',
      amountXof: 2200,
      status: 'HELD',
      beneficiaryId: affiliate.id,
      sourceId: cycle.id,
      availableAt: new Date(cycle.settledAt!.getTime() + 14 * DAY),
    });

    const sub = await prisma.subscription.findUniqueOrThrow({
      where: { seniorId: family.seniorId },
    });
    const paidCycle = (monthsLater: number) =>
      prisma.billingCycle.create({
        data: {
          subscriptionId: sub.id,
          amountDueXof: 22000,
          dueAt: new Date(now.getTime() + monthsLater * 30 * DAY),
          status: 'PAID',
          settledAt: new Date(now.getTime() + monthsLater * 1000),
          createdAt: new Date(now.getTime() + monthsLater * 1000),
        },
      });
    await paidCycle(1);
    await rewards.tick(now);
    await paidCycle(2);
    await rewards.tick(now);
    referral = await referralOf(referred.id);
    expect(referral.rewards.map((r) => r.amountXof)).toEqual([2200, 2200]);
  });

  it('leaves a referral without program alone', async () => {
    const sponsor = await register();
    const { referred } = await qualifiedFamily(sponsor);
    await rewards.tick(new Date());
    const referral = await referralOf(referred.id);
    expect(referral.status).toBe('PENDING');
    expect(referral.rewards).toEqual([]);
  });
});
