import type { INestApplication } from '@nestjs/common';
import { createTestApp, resetDatabase, signUp } from './app.js';
import { bookingSetup, localSlot } from './fixtures.js';

const DAY = 86_400_000;

describe('visit cancellation (e2e)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createTestApp();
  });
  beforeEach(() => resetDatabase(app));
  afterAll(() => app.close());

  async function confirmedVisit(hoursAhead?: number) {
    const s = await bookingSetup(app);
    const { body: visit } = await s.book(localSlot(2)).expect(201);
    await s.companion.agent
      .post(`/api/v1/visits/${visit.id}/accept`)
      .expect(200);
    if (hoursAhead !== undefined) {
      const start = new Date(Date.now() + hoursAhead * 3_600_000);
      await s.prisma.visit.update({
        where: { id: visit.id },
        data: {
          scheduledStart: start,
          scheduledEnd: new Date(start.getTime() + 7.2e6),
        },
      });
    }
    const left = async () =>
      (await s.holder.agent.get(`/api/v1/seniors/${s.seniorId}/subscription`))
        .body.visitsLeft as number;
    return { ...s, visit, left };
  }

  it('cancels early without fee and gives the visit back', async () => {
    const { holder, visit, left, prisma } = await confirmedVisit();
    expect(await left()).toBe(3);
    const { body } = await holder.agent
      .post(`/api/v1/visits/${visit.id}/cancel`)
      .send({ reason: 'Maman est chez ma sœur' })
      .expect(200);
    expect(body).toMatchObject({ status: 'CANCELLED', lateCancelFeeXof: null });
    expect(await left()).toBe(4);
    expect(await prisma.visitCredit.count()).toBe(0);
  });

  it('late cancel: fee recorded, visit kept as a 90-day credit', async () => {
    const { holder, visit, left, prisma, book } = await confirmedVisit(3);
    const { body } = await holder.agent
      .post(`/api/v1/visits/${visit.id}/cancel`)
      .send({ reason: 'Imprévu' })
      .expect(200);
    expect(body).toMatchObject({
      status: 'CANCELLED',
      lateCancelFeeXof: 2500,
      lateCancelCompanionShareXof: 1500,
    });
    expect(await left()).toBe(3);
    const credit = await prisma.visitCredit.findFirstOrThrow();
    expect(credit.sourceVisitId).toBe(visit.id);
    const days = (credit.expiresAt.getTime() - Date.now()) / DAY;
    expect(days).toBeGreaterThan(89.9);
    expect(days).toBeLessThan(90.1);
    expect(
      await prisma.auditLog.count({
        where: { action: 'visit.cancelled.late' },
      }),
    ).toBe(1);

    for (const day of [3, 4, 5]) await book(localSlot(day)).expect(201);
    const { body: paid } = await book(localSlot(6)).expect(201);
    const used = await prisma.visitCredit.findFirstOrThrow();
    expect(used.usedByVisitId).toBe(paid.id);
  });

  it('a planned visit not yet accepted is never late', async () => {
    const s = await bookingSetup(app);
    const { body: visit } = await s.book(localSlot(2)).expect(201);
    const start = new Date(Date.now() + 3_600_000);
    await s.prisma.visit.update({
      where: { id: visit.id },
      data: {
        scheduledStart: start,
        scheduledEnd: new Date(start.getTime() + 7.2e6),
      },
    });
    const { body } = await s.holder.agent
      .post(`/api/v1/visits/${visit.id}/cancel`)
      .send({ reason: 'Imprévu' })
      .expect(200);
    expect(body.lateCancelFeeXof).toBeNull();
  });

  it('companion cancels a confirmed visit: no fee, visit given back', async () => {
    const { companion, visit, left, prisma } = await confirmedVisit(3);
    await companion.agent
      .post(`/api/v1/visits/${visit.id}/cancel`)
      .send({ reason: 'Accident de moto' })
      .expect(200);
    expect(await left()).toBe(4);
    expect(await prisma.visitCredit.count()).toBe(0);
  });

  it('refuses finished visits, outsiders and the senior account', async () => {
    const { holder, visit, prisma, add } = await confirmedVisit();
    const senior = await add('SENIOR', 'SENIOR');
    await senior.agent
      .post(`/api/v1/visits/${visit.id}/cancel`)
      .send({ reason: 'x' })
      .expect(403);
    const outsider = await signUp(app, 'FAMILY');
    await outsider.agent
      .post(`/api/v1/visits/${visit.id}/cancel`)
      .send({ reason: 'x' })
      .expect(404);
    await prisma.visit.update({
      where: { id: visit.id },
      data: { status: 'DONE' },
    });
    await holder.agent
      .post(`/api/v1/visits/${visit.id}/cancel`)
      .send({ reason: 'x' })
      .expect(409);
  });
});
