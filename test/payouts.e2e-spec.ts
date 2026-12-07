import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/core/prisma/prisma.service.js';
import { FieldCipher } from '../src/core/crypto/field-cipher.js';
import type { MemorySmsSender } from '../src/modules/auth/otp/sms.sender.js';
import { SMS_SENDER } from '../src/modules/auth/otp/sms.sender.js';
import { LedgerService } from '../src/modules/ledger/ledger.service.js';
import { PayoutsService } from '../src/modules/payouts/payouts.service.js';
import {
  adminAgent,
  createTestApp,
  resetDatabase,
  signUp,
  smsCode,
} from './app.js';
import { bookingSetup, visitInProgress } from './fixtures.js';

const REPORT = 'Promenade au marché, bonne humeur, repas pris en entier.';
const MOMO = '+2290197000001';

describe('payouts (e2e)', () => {
  let app: INestApplication;
  let days: number;
  beforeAll(async () => {
    app = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(app);
    days = 1;
  });
  afterAll(() => app.close());

  type Setup = Awaited<ReturnType<typeof bookingSetup>>;

  /** One finished Standard visit: 2 500 owed to the companion. */
  async function earn(s: Setup) {
    days += 1;
    const visit = await visitInProgress(s, days);
    await s.companion.agent
      .post(`/api/v1/visits/${visit.id}/complete`)
      .send({ report: REPORT })
      .expect(200);
  }

  const setNumber = (s: Setup, number: string | null = MOMO) =>
    s.prisma.companionProfile.update({
      where: { id: s.companion.companionId },
      data: {
        momoNumberEnc: number ? app.get(FieldCipher).encrypt(number) : null,
        momoOperator: number ? 'MTN' : null,
      },
    });

  async function setup(visits = 2) {
    const s = await bookingSetup(app);
    await setNumber(s);
    for (let i = 0; i < visits; i += 1) await earn(s);
    const finance = await adminAgent(app, ['FINANCE']);
    const list = async (status?: string) =>
      (
        await finance.agent
          .get('/api/v1/admin/payouts')
          .query(status ? { status } : {})
          .expect(200)
      ).body as {
        id: string;
        status: string;
        amountXof: number;
        momoNumber: string;
        momoOperator: string;
        operatorRef: string | null;
        failureNote: string | null;
        payee: { firstName: string; role: string };
        lines: { kind: string; amountXof: number }[];
      }[];
    const generate = () =>
      finance.agent.post('/api/v1/admin/payouts/generate').expect(201);
    const act = (id: string, action: string, body: object = {}) =>
      finance.agent.post(`/api/v1/admin/payouts/${id}/${action}`).send(body);
    const owed = () =>
      app.get(LedgerService).balance({
        type: 'COMPANION_PAYABLE',
        ownerId: s.companion.companionId,
      });
    return { ...s, finance, list, generate, act, owed };
  }

  it('drafts one payout per debt and recalculates it until approval', async () => {
    const s = await setup();
    const { body } = await s.generate();
    expect(body).toEqual({ drafts: 1 });
    let [draft, ...rest] = await s.list();
    expect(rest).toEqual([]);
    expect(draft).toMatchObject({
      status: 'DRAFT',
      amountXof: 5000,
      momoNumber: MOMO,
      momoOperator: 'MTN',
      payee: { firstName: 'Julienne', role: 'COMPANION' },
    });
    expect(draft.lines.map((l) => [l.kind, l.amountXof])).toEqual([
      ['VISIT_EARNED', 2500],
      ['VISIT_EARNED', 2500],
    ]);

    await earn(s);
    await s.generate();
    [draft, ...rest] = await s.list();
    expect(rest).toEqual([]);
    expect(draft.amountXof).toBe(7500);
  });

  it('creates a single draft when two generations run together', async () => {
    const s = await setup();
    const payouts = app.get(PayoutsService);
    await Promise.all([payouts.generate(), payouts.generate()]);
    expect(await s.prisma.payout.count()).toBe(1);
  });

  it('never changes an approved payout', async () => {
    const s = await setup();
    await s.generate();
    const [draft] = await s.list();
    await s.act(draft.id, 'approve').expect(200);
    await earn(s);
    await setNumber(s, '+2290197000099');
    await s.generate();
    const all = await s.list();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({
      status: 'APPROVED',
      amountXof: 5000,
      momoNumber: MOMO,
    });
    const audit = await s.prisma.auditLog.findFirst({
      where: { action: 'payout.approved' },
    });
    expect(audit?.actorId).toBe(s.finance.id);
  });

  it('refuses to approve a draft whose debt has moved', async () => {
    const s = await setup();
    await s.generate();
    const [draft] = await s.list();
    await earn(s);
    const res = await s.act(draft.id, 'approve').expect(409);
    expect(res.body.message).toBe('Debt changed since the draft');
    await s.generate();
    await s.act(draft.id, 'approve').expect(200);
    expect((await s.list())[0].amountXof).toBe(7500);
  });

  it('settles the debt once when the payout is marked sent', async () => {
    const s = await setup();
    await s.generate();
    const [draft] = await s.list();
    await s.act(draft.id, 'sent', { operatorRef: 'MTN-1' }).expect(409);
    await s.act(draft.id, 'approve').expect(200);
    await s.act(draft.id, 'sent', {}).expect(400);
    await earn(s);
    const sms = app.get<MemorySmsSender>(SMS_SENDER);
    sms.sent.length = 0;
    await s.act(draft.id, 'sent', { operatorRef: 'MTN-123' }).expect(200);
    expect(await s.owed()).toBe(2500);
    expect(await app.get(LedgerService).balance({ type: 'PSP_CLEARING' })).toBe(
      5000,
    );
    expect(sms.sent).toEqual([
      {
        to: s.companion.phone,
        text: 'Mon Compagnon : votre versement de 5000 FCFA a été envoyé sur votre Mobile Money. Référence : MTN-123.',
      },
    ]);
    const audit = await s.prisma.auditLog.findFirst({
      where: { action: 'payout.sent' },
    });
    expect(audit?.actorId).toBe(s.finance.id);

    const again = await s
      .act(draft.id, 'sent', { operatorRef: 'MTN-124' })
      .expect(409);
    expect(again.body.message).toBe('Payout is not approved');
    expect(await s.owed()).toBe(2500);

    await s.generate();
    const drafts = await s.list('DRAFT');
    expect(drafts).toHaveLength(1);
    expect(drafts[0].amountXof).toBe(2500);
    expect(drafts[0].lines).toHaveLength(1);
  });

  it('refuses an operator reference already used', async () => {
    const s = await setup();
    await s.generate();
    const [first] = await s.list();
    await s.act(first.id, 'approve').expect(200);
    await s.act(first.id, 'sent', { operatorRef: 'MTN-123' }).expect(200);
    await earn(s);
    await s.generate();
    const [second] = await s.list('DRAFT');
    await s.act(second.id, 'approve').expect(200);
    const res = await s
      .act(second.id, 'sent', { operatorRef: 'MTN-123' })
      .expect(409);
    expect(res.body.message).toBe('Operator reference already used');
    expect((await s.list('APPROVED')).map((p) => p.id)).toEqual([second.id]);
    expect(await s.owed()).toBe(2500);
  });

  it('keeps the debt when a transfer failed', async () => {
    const s = await setup();
    await s.generate();
    const [draft] = await s.list();
    await s.act(draft.id, 'failed', { note: 'x' }).expect(409);
    await s.act(draft.id, 'approve').expect(200);
    await s.act(draft.id, 'failed', {}).expect(400);
    await s.act(draft.id, 'failed', { note: 'Numéro refusé' }).expect(200);
    expect(await s.owed()).toBe(5000);
    expect((await s.list('FAILED'))[0]).toMatchObject({
      failureNote: 'Numéro refusé',
    });
    await s.generate();
    expect((await s.list('DRAFT'))[0].amountXof).toBe(5000);
    const audit = await s.prisma.auditLog.count({
      where: { action: 'payout.failed' },
    });
    expect(audit).toBe(1);
  });

  it('drafts nothing without a Mobile Money number', async () => {
    const s = await setup();
    await setNumber(s, null);
    expect((await s.generate()).body).toEqual({ drafts: 0 });
    const { body } = await s.finance.agent
      .get('/api/v1/admin/payouts/missing-numbers')
      .expect(200);
    expect(body).toEqual([
      {
        firstName: 'Julienne',
        lastName: 'Test',
        role: 'COMPANION',
        balanceXof: 5000,
      },
    ]);
  });

  it('approves with the number the payee has now, or not at all', async () => {
    const s = await setup();
    await s.generate();
    const [draft] = await s.list();
    await setNumber(s, '+2290197000099');
    await s.act(draft.id, 'approve').expect(200);
    expect((await s.list())[0]).toMatchObject({
      status: 'APPROVED',
      momoNumber: '+2290197000099',
    });
  });

  it('refuses to approve when the payee no longer has a number', async () => {
    const s = await setup();
    await s.generate();
    const [draft] = await s.list();
    await setNumber(s, null);
    const res = await s.act(draft.id, 'approve').expect(409);
    expect(res.body.message).toBe('Payee has no Mobile Money number');
    expect((await s.list())[0].status).toBe('DRAFT');
  });

  it('lists a number without operator as missing', async () => {
    const s = await setup();
    await s.prisma.companionProfile.update({
      where: { id: s.companion.companionId },
      data: { momoOperator: null },
    });
    expect((await s.generate()).body).toEqual({ drafts: 0 });
    const { body } = await s.finance.agent
      .get('/api/v1/admin/payouts/missing-numbers')
      .expect(200);
    expect(body).toHaveLength(1);
    expect(body[0].balanceXof).toBe(5000);
  });

  it('waits for the minimum payout amount', async () => {
    const s = await setup();
    const sa = await adminAgent(app, [], 'SUPER_ADMIN');
    await sa.agent
      .put('/api/v1/admin/settings')
      .send({ payoutMinXof: 10000 })
      .expect(200);
    expect((await s.generate()).body).toEqual({ drafts: 0 });
  });

  it('is reserved to finance', async () => {
    const s = await setup();
    await s.generate();
    const [draft] = await s.list();
    const ops = await adminAgent(app, ['OPS', 'MARKETING']);
    await ops.agent.get('/api/v1/admin/payouts').expect(403);
    await ops.agent.get('/api/v1/admin/payouts/missing-numbers').expect(403);
    await ops.agent.post('/api/v1/admin/payouts/generate').expect(403);
    for (const action of ['approve', 'sent', 'failed'])
      await ops.agent
        .post(`/api/v1/admin/payouts/${draft.id}/${action}`)
        .send({ operatorRef: 'X', note: 'x' })
        .expect(403);
    await s.holder.agent.get('/api/v1/admin/payouts').expect(403);
  });

  it('shows the companion what is owed and what was paid', async () => {
    const s = await setup();
    const earnings = async () =>
      (
        await s.companion.agent
          .get('/api/v1/companions/me/earnings')
          .expect(200)
      ).body;
    let body = await earnings();
    expect(body.owedXof).toBe(5000);
    expect(
      body.pending.map((l: { kind: string; amountXof: number }) => [
        l.kind,
        l.amountXof,
      ]),
    ).toEqual([
      ['VISIT_EARNED', 2500],
      ['VISIT_EARNED', 2500],
    ]);
    expect(body.payouts).toEqual([]);

    await s.generate();
    const [draft] = await s.list();
    await s.act(draft.id, 'approve').expect(200);
    await s.act(draft.id, 'sent', { operatorRef: 'MTN-9' }).expect(200);
    body = await earnings();
    expect(body.owedXof).toBe(0);
    expect(body.pending).toEqual([]);
    expect(body.payouts).toHaveLength(1);
    expect(body.payouts[0]).toMatchObject({
      status: 'SENT',
      amountXof: 5000,
      operatorRef: 'MTN-9',
    });
    await s.holder.agent.get('/api/v1/companions/me/earnings').expect(403);
  });

  it('lets an affiliate save a payout number', async () => {
    const phone = '+2290155000001';
    const agent = request.agent(app.getHttpServer());
    await agent
      .post('/api/v1/auth/register')
      .send({
        phone,
        code: await smsCode(app, phone),
        firstName: 'Pharmacie',
        lastName: 'Akpakpa',
        role: 'AFFILIATE',
      })
      .expect(201);
    expect(
      (await agent.get('/api/v1/payout-account').expect(200)).body,
    ).toEqual({ momoNumber: null, momoOperator: null });
    await agent
      .put('/api/v1/payout-account')
      .send({ momoNumber: '01 97 00 00 02', momoOperator: 'MOOV' })
      .expect(200);
    expect(
      (await agent.get('/api/v1/payout-account').expect(200)).body,
    ).toEqual({ momoNumber: '+2290197000002', momoOperator: 'MOOV' });
    await agent
      .put('/api/v1/payout-account')
      .send({ momoNumber: '123', momoOperator: 'MOOV' })
      .expect(400);
    const stored = await app
      .get(PrismaService)
      .payoutAccount.findFirstOrThrow();
    expect(Buffer.from(stored.momoNumberEnc).toString('latin1')).not.toContain(
      '97000002',
    );

    const family = await signUp(app, 'FAMILY');
    await family.agent.get('/api/v1/payout-account').expect(403);
    await family.agent
      .put('/api/v1/payout-account')
      .send({ momoNumber: MOMO, momoOperator: 'MTN' })
      .expect(403);
  });
});
