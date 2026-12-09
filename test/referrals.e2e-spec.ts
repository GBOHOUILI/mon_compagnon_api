import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/core/prisma/prisma.service.js';
import { ReferralsService } from '../src/modules/referrals/referrals.service.js';
import {
  adminAgent,
  createTestApp,
  resetDatabase,
  signUp,
  loginCode,
} from './app.js';

let n = 0;
async function register(
  app: INestApplication,
  referralCode?: string,
  role: 'FAMILY' | 'SENIOR' | 'COMPANION' | 'AFFILIATE' = 'FAMILY',
) {
  n += 1;
  const phone = `+22901${String(50000000 + n).padStart(8, '0')}`;
  const agent = request.agent(app.getHttpServer());
  const res = await agent
    .post('/api/v1/auth/register')
    .send({
      phone,
      code: await loginCode(app, phone),
      firstName: `Ami${n}`,
      lastName: 'Test',
      role,
      referralCode,
    })
    .expect(201);
  return { agent, id: res.body.id as string };
}

describe('referrals (e2e)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createTestApp();
  });
  beforeEach(() => resetDatabase(app));
  afterAll(() => app.close());

  it('gives every account a code and lists who it brought', async () => {
    const a = await signUp(app, 'FAMILY', 'Nadège');
    const { body: me } = await a.agent.get('/api/v1/referrals/me').expect(200);
    expect(me.code).toMatch(/^NADEGE\d{2}$/);
    expect(me.link).toBe(`http://localhost:3000/?ref=${me.code}`);
    const again = await a.agent.get('/api/v1/referrals/me').expect(200);
    expect(again.body.code).toBe(me.code);

    // Typed by hand: lower case, spaces around. Companions are not referred.
    await register(app, `  ${me.code.toLowerCase()} `);
    await register(app, me.code, 'COMPANION');
    await register(app, me.code, 'AFFILIATE');
    const { body } = await a.agent.get('/api/v1/referrals/me').expect(200);
    expect(body.referrals).toEqual([
      expect.objectContaining({
        role: 'FAMILY',
        status: 'PENDING',
        lastInitial: 'T.',
      }),
    ]);
  });

  it('keeps the first sponsor forever and refuses self-referral', async () => {
    const a = await signUp(app, 'FAMILY');
    const codeA = (await a.agent.get('/api/v1/referrals/me')).body.code;
    const b = await register(app, codeA);
    const codeB = (await b.agent.get('/api/v1/referrals/me')).body.code;
    const c = await register(app, codeB);
    const referrals = app.get(ReferralsService);
    await referrals.attach(c.id, codeA);
    await referrals.attach(a.id, codeA);
    const prisma = app.get(PrismaService);
    const sponsorOfC = await prisma.referral.findUniqueOrThrow({
      where: { referredId: c.id },
    });
    expect(sponsorOfC.referrerId).toBe(b.id);
    expect(await prisma.referral.count({ where: { referredId: a.id } })).toBe(
      0,
    );
  });

  it('never blocks a sign-up with an unknown code', async () => {
    const x = await register(app, 'NOPE-1234');
    expect(
      await app
        .get(PrismaService)
        .referral.count({ where: { referredId: x.id } }),
    ).toBe(0);
  });

  it('lets partners sign up and share their code', async () => {
    const p = await register(app, undefined, 'AFFILIATE');
    const { body } = await p.agent.get('/api/v1/referrals/me').expect(200);
    expect(body.code).toMatch(/^AMI/);
  });

  it('campaign codes need MARKETING and have no owner', async () => {
    const ops = await adminAgent(app, ['OPS']);
    await ops.agent
      .post('/api/v1/admin/referral-codes')
      .send({ code: 'EGLISE-AKPAKPA', label: 'Paroisse Akpakpa' })
      .expect(403);
    const mk = await adminAgent(app, ['MARKETING']);
    await mk.agent
      .post('/api/v1/admin/referral-codes')
      .send({ code: 'EGLISE-AKPAKPA', label: 'Paroisse Akpakpa' })
      .expect(201);
    await mk.agent
      .post('/api/v1/admin/referral-codes')
      .send({ code: 'EGLISE-AKPAKPA', label: 'Doublon' })
      .expect(409);
    const x = await register(app, 'eglise-akpakpa');
    const r = await app
      .get(PrismaService)
      .referral.findUniqueOrThrow({ where: { referredId: x.id } });
    expect(r.referrerId).toBeNull();
    const { body } = await mk.agent
      .get('/api/v1/admin/referral-codes')
      .expect(200);
    expect(body).toEqual([
      expect.objectContaining({
        code: 'EGLISE-AKPAKPA',
        referrals: 1,
        active: true,
      }),
    ]);
    await mk.agent
      .patch(`/api/v1/admin/referral-codes/${body[0].id}`)
      .send({ active: false })
      .expect(200);
    const y = await register(app, 'EGLISE-AKPAKPA');
    expect(
      await app
        .get(PrismaService)
        .referral.count({ where: { referredId: y.id } }),
    ).toBe(0);
  });

  it('keeps one active program per referrer → referred pair', async () => {
    const mk = await adminAgent(app, ['MARKETING']);
    const program = (code: string, referredRole = 'FAMILY') =>
      mk.agent
        .post('/api/v1/admin/referral-programs')
        .send({
          code,
          referrerRole: 'FAMILY',
          referredRole,
          rewardKind: 'CREDIT',
          referrerRewardXof: 2000,
          qualifyRule: 'FIRST_PAYMENT',
          monthlyCapPerReferrer: 5,
        })
        .expect(201);
    const { body: first } = await program('FAMILY_FAMILY_A');
    await program('FAMILY_SENIOR_A', 'SENIOR');
    await program('FAMILY_FAMILY_B');
    const active = async () => {
      const { body } = await mk.agent
        .get('/api/v1/admin/referral-programs')
        .expect(200);
      return body
        .filter((p: { active: boolean }) => p.active)
        .map((p: { code: string }) => p.code)
        .sort();
    };
    expect(await active()).toEqual(['FAMILY_FAMILY_B', 'FAMILY_SENIOR_A']);

    await mk.agent
      .patch(`/api/v1/admin/referral-programs/${first.id}`)
      .send({ active: true })
      .expect(200);
    expect(await active()).toEqual(['FAMILY_FAMILY_A', 'FAMILY_SENIOR_A']);

    await mk.agent
      .patch(`/api/v1/admin/referral-programs/${first.id}`)
      .send({ active: false })
      .expect(200);
    expect(await active()).toEqual(['FAMILY_SENIOR_A']);
  });

  it('programs are created, listed and switched off, never edited', async () => {
    const mk = await adminAgent(app, ['MARKETING']);
    const { body: prog } = await mk.agent
      .post('/api/v1/admin/referral-programs')
      .send({
        code: 'FAMILY_FAMILY_2026',
        referrerRole: 'FAMILY',
        referredRole: 'FAMILY',
        rewardKind: 'CREDIT',
        referrerRewardXof: 5000,
        referredDiscountXof: 5000,
        qualifyRule: 'FIRST_PAYMENT',
        monthlyCapPerReferrer: 5,
      })
      .expect(201);
    expect(prog).toMatchObject({ holdDays: 14, qualifyCount: 1, active: true });
    const { body: promo } = await mk.agent
      .post('/api/v1/admin/referral-programs')
      .send({
        code: 'PROMO_FAMILY_TEST',
        referrerRole: 'AFFILIATE',
        referredRole: 'FAMILY',
        rewardKind: 'CASH',
        commissionPercent: 10,
        commissionMonths: 3,
        referredDiscountPercent: 10,
        qualifyRule: 'FIRST_PAYMENT',
        monthlyCapPerReferrer: 0,
      })
      .expect(201);
    expect(promo).toMatchObject({
      referredDiscountPercent: 10,
      qualifyRule: 'FIRST_PAYMENT',
    });
    await mk.agent
      .patch(`/api/v1/admin/referral-programs/${prog.id}`)
      .send({ referrerRewardXof: 1 })
      .expect(400);
    await mk.agent
      .patch(`/api/v1/admin/referral-programs/${prog.id}`)
      .send({ active: false })
      .expect(200);
    const { body } = await mk.agent
      .get('/api/v1/admin/referral-programs')
      .expect(200);
    expect(body.find((p: { id: string }) => p.id === prog.id).active).toBe(
      false,
    );
  });

  it('keeps on each referral the program active at sign-up', async () => {
    const prisma = app.get(PrismaService);
    const a = await signUp(app, 'FAMILY');
    const codeA = (await a.agent.get('/api/v1/referrals/me')).body.code;
    const before = await register(app, codeA);
    const mk = await adminAgent(app, ['MARKETING']);
    const { body: program } = await mk.agent
      .post('/api/v1/admin/referral-programs')
      .send({
        code: 'FAMILY_FAMILY_A',
        referrerRole: 'FAMILY',
        referredRole: 'FAMILY',
        rewardKind: 'CREDIT',
        referrerRewardXof: 2000,
        qualifyRule: 'FIRST_PAYMENT',
        monthlyCapPerReferrer: 5,
      })
      .expect(201);
    const after = await register(app, codeA);
    await mk.agent
      .patch(`/api/v1/admin/referral-programs/${program.id}`)
      .send({ active: false })
      .expect(200);
    const programOf = async (id: string) =>
      (await prisma.referral.findUniqueOrThrow({ where: { referredId: id } }))
        .programId;
    expect(await programOf(before.id)).toBeNull();
    expect(await programOf(after.id)).toBe(program.id);
  });

  const promo = (over: object = {}) => ({
    code: 'PROMO_FAMILY_2026',
    referrerRole: 'AFFILIATE',
    referredRole: 'FAMILY',
    rewardKind: 'CASH',
    commissionPercent: 10,
    commissionMonths: 3,
    referredDiscountPercent: 10,
    qualifyRule: 'FIRST_PAYMENT',
    monthlyCapPerReferrer: 0,
    ...over,
  });

  it('applies the promo program to any sponsor without a program of their own', async () => {
    const prisma = app.get(PrismaService);
    const mk = await adminAgent(app, ['MARKETING']);
    const create = (body: object) =>
      mk.agent.post('/api/v1/admin/referral-programs').send(body);
    const { body: general } = await create(promo()).expect(201);
    const { body: families } = await create(
      promo({ code: 'FAMILY_FAMILY_X', referrerRole: 'FAMILY' }),
    ).expect(201);
    const programOf = async (id: string) =>
      (await prisma.referral.findUniqueOrThrow({ where: { referredId: id } }))
        .programId;
    const codeOf = async (role: 'FAMILY' | 'COMPANION') =>
      (await (await signUp(app, role)).agent.get('/api/v1/referrals/me')).body
        .code as string;

    const byCompanion = await register(app, await codeOf('COMPANION'));
    expect(await programOf(byCompanion.id)).toBe(general.id);
    const byFamily = await register(app, await codeOf('FAMILY'));
    expect(await programOf(byFamily.id)).toBe(families.id);
    // No program for seniors: the referral is kept, without terms.
    const senior = await register(app, await codeOf('FAMILY'), 'SENIOR');
    expect(await programOf(senior.id)).toBeNull();
  });

  it('only accepts programs that bring a family or a senior on a paid month', async () => {
    const mk = await adminAgent(app, ['MARKETING']);
    const create = (body: object) =>
      mk.agent.post('/api/v1/admin/referral-programs').send(body);
    await create(promo({ referredRole: 'COMPANION' })).expect(400);
    await create(promo({ referredRole: 'AFFILIATE' })).expect(400);
    await create(promo({ qualifyRule: 'COMPANION_VISITS' })).expect(400);
    await create(promo({ qualifyRule: 'FIRST_PAID_VISIT' })).expect(400);
    await create(promo({ referredDiscountPercent: 101 })).expect(400);
    await create(promo({ referredRole: 'SENIOR' })).expect(201);
  });

  it('tells anyone whether a promo code is valid and what it gives', async () => {
    const mk = await adminAgent(app, ['MARKETING']);
    const a = await signUp(app, 'FAMILY');
    const code = (await a.agent.get('/api/v1/referrals/me')).body.code;
    const check = async (c: string) =>
      (
        await request(app.getHttpServer())
          .get(`/api/v1/referral-codes/${encodeURIComponent(c)}`)
          .expect(200)
      ).body;
    // A valid code without any program gives nothing, but is still valid.
    expect(await check(code)).toEqual({
      valid: true,
      discountPercent: 0,
      discountXof: 0,
    });
    await mk.agent
      .post('/api/v1/admin/referral-programs')
      .send(promo({ referredDiscountXof: 500 }))
      .expect(201);
    expect(await check(` ${code.toLowerCase()} `)).toEqual({
      valid: true,
      discountPercent: 10,
      discountXof: 500,
    });
    expect(await check('NOPE-1234')).toEqual({
      valid: false,
      discountPercent: 0,
      discountXof: 0,
    });
  });
});
