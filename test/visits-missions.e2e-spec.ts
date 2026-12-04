import type { INestApplication } from '@nestjs/common';
import { createTestApp, resetDatabase } from './app.js';
import { bookingSetup, localSlot, verifiedCompanion } from './fixtures.js';

describe('companion missions (e2e)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createTestApp();
  });
  beforeEach(() => resetDatabase(app));
  afterAll(() => app.close());

  async function setup() {
    const s = await bookingSetup(app);
    await s.holder.agent
      .patch(`/api/v1/seniors/${s.seniorId}`)
      .send({ address: 'Rue 12.345, maison bleue' })
      .expect(200);
    const { body: visit } = await s.book(localSlot(2)).expect(201);
    return { ...s, visit, c: s.companion.agent };
  }

  it('shows the address only once the visit is accepted', async () => {
    const { c, visit } = await setup();
    const before = await c.get('/api/v1/companions/me/visits').expect(200);
    expect(before.body).toEqual([
      expect.objectContaining({
        id: visit.id,
        status: 'PLANNED',
        senior: expect.objectContaining({ firstName: 'Afiavi', address: null }),
      }),
    ]);
    await c.post(`/api/v1/visits/${visit.id}/accept`).expect(200);
    await c.post(`/api/v1/visits/${visit.id}/accept`).expect(409);
    const after = await c.get('/api/v1/companions/me/visits').expect(200);
    expect(after.body[0]).toMatchObject({
      status: 'CONFIRMED',
      wellbeingCheck: false,
      senior: { address: 'Rue 12.345, maison bleue' },
    });
  });

  it('tells the companion when a wellbeing check is expected', async () => {
    const { c, holder, seniorId } = await setup();
    await holder.agent
      .put(`/api/v1/seniors/${seniorId}/consents/WELLBEING`)
      .expect(204);
    const { body } = await c.get('/api/v1/companions/me/visits').expect(200);
    expect(body[0].wellbeingCheck).toBe(true);
  });

  it('tells the companion when check-in opens, from the setting', async () => {
    const { c, visit } = await setup();
    const { body } = await c.get('/api/v1/companions/me/visits').expect(200);
    const opens = new Date(Date.parse(visit.scheduledStart) - 30 * 60_000);
    expect(body[0].checkInFrom).toBe(opens.toISOString());
  });

  it("refuses another companion's visit with 404", async () => {
    const { visit } = await setup();
    const other = await verifiedCompanion(app, 'Rachidatou');
    await other.agent.post(`/api/v1/visits/${visit.id}/accept`).expect(404);
    await other.agent
      .post(`/api/v1/visits/${visit.id}/decline`)
      .send({ reason: 'Indisponible' })
      .expect(404);
    await other.agent.post(`/api/v1/visits/${visit.id}/check-in`).expect(404);
    expect(
      (await other.agent.get('/api/v1/companions/me/visits')).body,
    ).toEqual([]);
  });

  it('declining frees the included visit and the credit it used', async () => {
    const { c, visit, holder, seniorId, prisma, circleId, book } =
      await setup();
    const sub = `/api/v1/seniors/${seniorId}/subscription`;
    expect((await holder.agent.get(sub)).body.visitsLeft).toBe(3);
    await c
      .post(`/api/v1/visits/${visit.id}/decline`)
      .send({ reason: 'Malade ce jour-là' })
      .expect(200);
    expect((await holder.agent.get(sub)).body.visitsLeft).toBe(4);
    const stored = await prisma.visit.findUniqueOrThrow({
      where: { id: visit.id },
    });
    expect(stored).toMatchObject({
      status: 'CANCELLED',
      cancelReason: 'Malade ce jour-là',
      lateCancelFeeXof: null,
    });

    for (const day of [3, 4, 5, 6]) await book(localSlot(day)).expect(201);
    await prisma.visitCredit.create({
      data: {
        circleId,
        sourceVisitId: visit.id,
        expiresAt: new Date(Date.now() + 9e8),
      },
    });
    const { body: paid } = await book(localSlot(7)).expect(201);
    await c
      .post(`/api/v1/visits/${paid.id}/decline`)
      .send({ reason: 'Trop loin' })
      .expect(200);
    const credit = await prisma.visitCredit.findFirstOrThrow();
    expect(credit.usedByVisitId).toBeNull();
  });

  it('checks in from 30 minutes before the start', async () => {
    const { c, visit, prisma } = await setup();
    await c.post(`/api/v1/visits/${visit.id}/check-in`).expect(409);
    await c.post(`/api/v1/visits/${visit.id}/accept`).expect(200);
    await c.post(`/api/v1/visits/${visit.id}/check-in`).expect(409);
    const start = new Date(Date.now() + 20 * 60_000);
    await prisma.visit.update({
      where: { id: visit.id },
      data: {
        scheduledStart: start,
        scheduledEnd: new Date(start.getTime() + 7.2e6),
      },
    });
    const { body } = await c
      .post(`/api/v1/visits/${visit.id}/check-in`)
      .expect(200);
    expect(body.status).toBe('IN_PROGRESS');
    expect(body.checkInAt).toBeTruthy();
  });

  it('refuses a decline without a reason', async () => {
    const { c, visit } = await setup();
    await c.post(`/api/v1/visits/${visit.id}/decline`).send({}).expect(400);
  });
});
