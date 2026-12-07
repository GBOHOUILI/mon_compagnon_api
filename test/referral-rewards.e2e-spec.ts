import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { FieldCipher } from '../src/core/crypto/field-cipher.js';
import { PrismaService } from '../src/core/prisma/prisma.service.js';
import { LedgerService } from '../src/modules/ledger/ledger.service.js';
import { PayoutsService } from '../src/modules/payouts/payouts.service.js';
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

  it('ignores payments and visits made before the referral', async () => {
    await program({ referredRole: 'SENIOR' });
    const sponsor = await register();
    // A circle that paid and was visited before its senior ever signed up.
    const family = await withSenior(await register());
    await pay(family);
    await visitDone(family, await verifiedCompanion(app));
    const senior = await register('SENIOR', await sponsor.code());
    await prisma.seniorProfile.update({
      where: { id: family.seniorId },
      data: { userId: senior.id },
    });
    await rewards.tick(new Date());
    expect((await referralOf(senior.id)).status).toBe('PENDING');
  });

  it('pays no commission on months paid before the referral', async () => {
    await program({
      referrerRole: 'AFFILIATE',
      referredRole: 'SENIOR',
      rewardKind: 'CASH',
      referrerRewardXof: 0,
      commissionPercent: 10,
      commissionMonths: 2,
    });
    const affiliate = await register('AFFILIATE');
    const family = await withSenior(await register());
    await pay(family);
    const companion = await verifiedCompanion(app);
    await visitDone(family, companion);
    const senior = await register('SENIOR', await affiliate.code());
    await prisma.seniorProfile.update({
      where: { id: family.seniorId },
      data: { userId: senior.id },
    });
    const sub = await prisma.subscription.findUniqueOrThrow({
      where: { seniorId: family.seniorId },
    });
    const settledAt = new Date();
    await prisma.billingCycle.create({
      data: {
        subscriptionId: sub.id,
        amountDueXof: 22000,
        dueAt: settledAt,
        status: 'PAID',
        settledAt,
      },
    });
    await visitDone(family, companion);
    await rewards.tick(new Date());
    const referral = await referralOf(senior.id);
    expect(referral.status).toBe('QUALIFIED');
    expect(referral.rewards).toHaveLength(1);
    expect(referral.rewards[0].availableAt).toEqual(
      new Date(settledAt.getTime() + 14 * DAY),
    );
  });

  it('pays a family commission as pot credit', async () => {
    await program({ commissionPercent: 10, commissionMonths: 1 });
    await autoApprove(5000);
    const sponsor = await register();
    const own = await withSenior(sponsor);
    const { referred } = await qualifiedFamily(sponsor);
    await rewards.tick(new Date());
    expect(await rewardOf(referred.id)).toMatchObject({
      type: 'COMMISSION',
      kind: 'CREDIT',
      amountXof: 2200,
    });
    await rewards.tick(in15Days());
    expect((await rewardOf(referred.id)).status).toBe('PAID');
    expect(await pot(own.circleId)).toBe(2200);
  });

  it('leaves a referral without program alone', async () => {
    const sponsor = await register();
    const { referred } = await qualifiedFamily(sponsor);
    await rewards.tick(new Date());
    const referral = await referralOf(referred.id);
    expect(referral.status).toBe('PENDING');
    expect(referral.rewards).toEqual([]);
  });

  const pot = (circleId: string) => app.get(LedgerService).potBalance(circleId);
  const in15Days = () => new Date(Date.now() + 15 * DAY);
  const rewardOf = async (referredId: string) =>
    (await referralOf(referredId)).rewards[0];

  async function autoApprove(maxXof: number) {
    const sa = await adminAgent(app, [], 'SUPER_ADMIN');
    await sa.agent
      .put('/api/v1/admin/settings')
      .send({ rewardAutoApproveMaxXof: maxXof })
      .expect(200);
  }

  it('releases a credit only once held long enough and approved', async () => {
    await program();
    const sponsor = await register();
    const own = await withSenior(sponsor);
    const { referred } = await qualifiedFamily(sponsor);
    const now = new Date();
    await rewards.tick(now);
    const later = new Date(now.getTime() + 15 * DAY);
    await rewards.tick(later);
    expect((await rewardOf(referred.id)).status).toBe('HELD');
    expect(await pot(own.circleId)).toBe(0);
    const { body: me } = await sponsor.agent
      .get('/api/v1/referrals/me')
      .expect(200);
    expect(me.referrals[0].reward).toEqual({ status: 'HELD', amountXof: 2000 });

    const mk = await adminAgent(app, ['MARKETING']);
    const { body: held } = await mk.agent
      .get('/api/v1/admin/referral-rewards')
      .query({ status: 'HELD' })
      .expect(200);
    expect(held).toHaveLength(1);
    expect(held[0]).toMatchObject({
      type: 'REFERRER',
      kind: 'CREDIT',
      amountXof: 2000,
      status: 'HELD',
      approved: false,
      beneficiary: { lastName: 'Test', role: 'FAMILY' },
      referred: { lastName: 'Test' },
    });
    expect(held[0].program.code).toMatch(/^PROG_/);
    await mk.agent
      .post(`/api/v1/admin/referral-rewards/${held[0].id}/approve`)
      .expect(200);
    expect(
      await prisma.auditLog.count({ where: { action: 'reward.approved' } }),
    ).toBe(1);

    await rewards.tick(new Date(now.getTime() + 13 * DAY));
    expect((await rewardOf(referred.id)).status).toBe('HELD');
    expect(await pot(own.circleId)).toBe(0);

    await rewards.tick(later);
    await rewards.tick(later);
    const reward = await rewardOf(referred.id);
    expect(reward.status).toBe('PAID');
    expect(reward.ledgerTransactionId).toBeTruthy();
    expect(await pot(own.circleId)).toBe(2000);
    expect(
      await app.get(LedgerService).balance({ type: 'MARKETING_EXPENSE' }),
    ).toBe(-2000);
    expect((await referralOf(referred.id)).status).toBe('REWARDED');
  });

  it('releases small rewards without approval under the threshold', async () => {
    await program();
    await autoApprove(5000);
    const sponsor = await register();
    const own = await withSenior(sponsor);
    const { referred } = await qualifiedFamily(sponsor);
    await rewards.tick(new Date());
    await rewards.tick(in15Days());
    expect((await rewardOf(referred.id)).status).toBe('PAID');
    expect(await pot(own.circleId)).toBe(2000);
  });

  it('adds a companion bonus to the debt and pays it with the payout', async () => {
    await program({
      referrerRole: 'COMPANION',
      referredRole: 'COMPANION',
      rewardKind: 'CASH',
      referrerRewardXof: 3000,
      qualifyRule: 'COMPANION_VISITS',
    });
    await autoApprove(5000);
    const sponsor = await register('COMPANION');
    const sponsorProfile = await prisma.companionProfile.create({
      data: {
        userId: sponsor.id,
        city: 'Cotonou',
        languages: ['fr'],
        momoNumberEnc: app.get(FieldCipher).encrypt('+2290197000001'),
        momoOperator: 'MTN',
      },
    });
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
    const family = await withSenior(await register());
    await pay(family);
    await visitDone(family, { ...referred, companionId: profile.id });
    await rewards.tick(new Date());
    await rewards.tick(in15Days());
    expect((await rewardOf(referred.id)).status).toBe('AVAILABLE');
    const debt = {
      type: 'COMPANION_PAYABLE' as const,
      ownerId: sponsorProfile.id,
    };
    expect(await app.get(LedgerService).balance(debt)).toBe(3000);

    await app.get(PayoutsService).generate();
    const draft = await prisma.payout.findFirstOrThrow({
      where: { payeeId: sponsor.id },
    });
    expect(draft.amountXof).toBe(3000);
    expect((await rewardOf(referred.id)).payoutId).toBe(draft.id);

    const finance = await adminAgent(app, ['FINANCE']);
    const { body: list } = await finance.agent
      .get('/api/v1/admin/payouts')
      .expect(200);
    expect(list[0].lines).toEqual([
      expect.objectContaining({ kind: 'REFERRAL_REWARD', amountXof: 3000 }),
    ]);
    await finance.agent
      .post(`/api/v1/admin/payouts/${draft.id}/approve`)
      .expect(200);
    expect((await rewardOf(referred.id)).status).toBe('AVAILABLE');
    await finance.agent
      .post(`/api/v1/admin/payouts/${draft.id}/sent`)
      .send({ operatorRef: 'MTN-77' })
      .expect(200);
    expect((await rewardOf(referred.id)).status).toBe('PAID');
    expect(await app.get(LedgerService).balance(debt)).toBe(0);
  });

  it('owes a released commission to the affiliate', async () => {
    await program({
      referrerRole: 'AFFILIATE',
      rewardKind: 'CASH',
      referrerRewardXof: 0,
      commissionPercent: 10,
      commissionMonths: 2,
    });
    await autoApprove(5000);
    const affiliate = await register('AFFILIATE');
    const { referred } = await qualifiedFamily(affiliate);
    await rewards.tick(new Date());
    const mine = async () =>
      (await affiliate.agent.get('/api/v1/referrals/me').expect(200)).body;
    expect((await mine()).commissions).toEqual({
      heldXof: 2200,
      availableXof: 0,
      paidXof: 0,
    });
    await rewards.tick(in15Days());
    expect((await rewardOf(referred.id)).status).toBe('AVAILABLE');
    expect(
      await app
        .get(LedgerService)
        .balance({ type: 'AFFILIATE_PAYABLE', ownerId: affiliate.id }),
    ).toBe(2200);
    expect((await mine()).commissions).toEqual({
      heldXof: 0,
      availableXof: 2200,
      paidXof: 0,
    });
    expect((await referralOf(referred.id)).status).toBe('REWARDED');
  });

  it('keeps a credit held until its beneficiary has a circle', async () => {
    await program();
    await autoApprove(5000);
    const sponsor = await register();
    const { referred } = await qualifiedFamily(sponsor);
    await rewards.tick(new Date());
    await rewards.tick(in15Days());
    expect((await rewardOf(referred.id)).status).toBe('HELD');
    const own = await withSenior(sponsor);
    await rewards.tick(in15Days());
    expect((await rewardOf(referred.id)).status).toBe('PAID');
    expect(await pot(own.circleId)).toBe(2000);
  });

  it('lets marketing cancel a held reward, never a paid one', async () => {
    await program();
    const sponsor = await register();
    const own = await withSenior(sponsor);
    const first = await qualifiedFamily(sponsor);
    const second = await qualifiedFamily(sponsor);
    await rewards.tick(new Date());
    const mk = await adminAgent(app, ['MARKETING']);
    const act = (id: string, action: string, body: object = {}) =>
      mk.agent
        .post(`/api/v1/admin/referral-rewards/${id}/${action}`)
        .send(body);
    const a = await rewardOf(first.referred.id);
    const b = await rewardOf(second.referred.id);

    await act(a.id, 'cancel').expect(400);
    await act(a.id, 'cancel', { reason: 'Même famille' }).expect(200);
    expect(await rewardOf(first.referred.id)).toMatchObject({
      status: 'CANCELLED',
      cancelReason: 'Même famille',
    });
    expect(
      await prisma.auditLog.count({ where: { action: 'reward.cancelled' } }),
    ).toBe(1);
    await act(a.id, 'approve').expect(409);

    await act(b.id, 'approve').expect(200);
    await rewards.tick(in15Days());
    expect(await pot(own.circleId)).toBe(2000);
    const res = await act(b.id, 'cancel', { reason: 'Trop tard' }).expect(409);
    expect(res.body.message).toBe('Reward can no longer be cancelled');

    const ops = await adminAgent(app, ['OPS', 'FINANCE']);
    await ops.agent.get('/api/v1/admin/referral-rewards').expect(403);
    await ops.agent
      .post(`/api/v1/admin/referral-rewards/${b.id}/approve`)
      .expect(403);
    await ops.agent
      .post(`/api/v1/admin/referral-rewards/${b.id}/cancel`)
      .send({ reason: 'x' })
      .expect(403);
  });

  it('credits the welcome discount when the referred chooses a first plan', async () => {
    await program({ referredDiscountXof: 3000 });
    const sponsor = await register();
    const referred = await register('FAMILY', await sponsor.code());
    const family = await withSenior(referred);
    expect(await pot(family.circleId)).toBe(3000);
    const { body } = await referred.agent
      .get(`/api/v1/seniors/${family.seniorId}/pot`)
      .expect(200);
    expect(body.cycle.missingXof).toBe(19000);

    await referred.agent
      .put(`/api/v1/seniors/${family.seniorId}/subscription`)
      .send({ planCode: 'PREMIUM_2026' })
      .expect(200);
    expect(await pot(family.circleId)).toBe(3000);
    const welcome = await prisma.referralReward.findMany({
      where: { type: 'WELCOME' },
    });
    expect(welcome).toHaveLength(1);
    expect(welcome[0]).toMatchObject({
      kind: 'CREDIT',
      status: 'PAID',
      amountXof: 3000,
      beneficiaryId: referred.id,
    });

    const alone = await withSenior(await register());
    expect(await pot(alone.circleId)).toBe(0);
  });
});
