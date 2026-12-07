import type { INestApplication } from '@nestjs/common';
import { LedgerService } from '../src/modules/ledger/ledger.service.js';
import { createTestApp, resetDatabase, signUp } from './app.js';
import {
  GOOD,
  bookingSetup,
  localSlot,
  verifiedCompanion,
  visitInProgress,
} from './fixtures.js';

const REPORT =
  'Nous avons marché jusqu’au marché de Dantokpa, Maman a bien mangé et a ri.';

describe('visit completion (e2e)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createTestApp();
  });
  beforeEach(() => resetDatabase(app));
  afterAll(() => app.close());

  async function setup(consent = true) {
    const s = await bookingSetup(app);
    if (consent)
      await s.holder.agent
        .put(`/api/v1/seniors/${s.seniorId}/consents/WELLBEING`)
        .expect(204);
    const visit = await visitInProgress(s);
    const complete = (body: object, agent = s.companion.agent) =>
      agent.post(`/api/v1/visits/${visit.id}/complete`).send(body);
    return { ...s, visit, complete };
  }

  it('closes the visit with an encrypted report and a check', async () => {
    const { complete, visit, add, prisma } = await setup();
    const { body } = await complete({
      report: REPORT,
      wellbeing: { ...GOOD, note: 'Genou un peu douloureux' },
    }).expect(200);
    expect(body).toMatchObject({ status: 'DONE' });
    expect(body.checkOutAt).toBeTruthy();

    const member = await add('MEMBER');
    const { body: report } = await member.agent
      .get(`/api/v1/visits/${visit.id}/report`)
      .expect(200);
    expect(report).toMatchObject({ text: REPORT });
    expect(
      await prisma.auditLog.count({ where: { action: 'visit.report.read' } }),
    ).toBe(1);

    const raw = await prisma.$queryRaw<{ text_enc: Buffer }[]>`
      SELECT text_enc FROM visits.visit_reports`;
    expect(raw[0].text_enc.toString('latin1')).not.toContain('Dantokpa');
    const check = await prisma.wellbeingCheck.findFirstOrThrow();
    expect(Buffer.from(check.noteEnc!).toString('latin1')).not.toContain(
      'Genou',
    );
  });

  it('owes the plan fee to the companion, once per finished visit', async () => {
    const s = await setup(false);
    const owed = () =>
      app.get(LedgerService).balance({
        type: 'COMPANION_PAYABLE',
        ownerId: s.companion.companionId,
      });
    expect(await owed()).toBe(0);
    await s.complete({ report: REPORT }).expect(200);
    expect(await owed()).toBe(2500);
    await s.complete({ report: REPORT }).expect(409);
    expect(await owed()).toBe(2500);

    const extra = await visitInProgress(s, 3);
    await s.prisma.visit.update({
      where: { id: extra.id },
      data: { kind: 'EXTRA' },
    });
    await s.companion.agent
      .post(`/api/v1/visits/${extra.id}/complete`)
      .send({ report: REPORT })
      .expect(200);
    expect(await owed()).toBe(5000);
    expect(
      await app.get(LedgerService).balance({ type: 'PLATFORM_REVENUE' }),
    ).toBe(-5000);
  });

  it('requires the check when the senior consented', async () => {
    const { complete, prisma, visit } = await setup();
    const res = await complete({ report: REPORT }).expect(400);
    expect(res.body.message).toBe('Wellbeing check required');
    const stored = await prisma.visit.findUniqueOrThrow({
      where: { id: visit.id },
    });
    expect(stored.status).toBe('IN_PROGRESS');
    await complete({ report: REPORT, wellbeing: { ...GOOD, mood: 4 } }).expect(
      400,
    );
  });

  it('refuses a check without consent', async () => {
    const { complete } = await setup(false);
    const res = await complete({ report: REPORT, wellbeing: GOOD }).expect(400);
    expect(res.body.message).toBe('No wellbeing consent');
    await complete({ report: REPORT }).expect(200);
  });

  it('refuses a visit not started, or not yours', async () => {
    const s = await bookingSetup(app);
    const { body: visit } = await s.book(localSlot(3)).expect(201);
    await s.companion.agent
      .post(`/api/v1/visits/${visit.id}/accept`)
      .expect(200);
    await s.companion.agent
      .post(`/api/v1/visits/${visit.id}/complete`)
      .send({ report: REPORT })
      .expect(409);
    const other = await verifiedCompanion(app, 'Rachidatou');
    await other.agent
      .post(`/api/v1/visits/${visit.id}/complete`)
      .send({ report: REPORT })
      .expect(404);
    await s.companion.agent
      .post(`/api/v1/visits/${visit.id}/complete`)
      .send({ report: 'trop court' })
      .expect(400);
  });

  it('hides the report from outsiders', async () => {
    const { complete, visit } = await setup(false);
    await complete({ report: REPORT }).expect(200);
    const outsider = await signUp(app, 'FAMILY');
    await outsider.agent.get(`/api/v1/visits/${visit.id}/report`).expect(404);
  });
});
