import type { INestApplication } from '@nestjs/common';
import { createTestApp, resetDatabase, signUp } from './app.js';
import { bookingSetup, localSlot, verifiedCompanion } from './fixtures.js';

describe('visit booking (e2e)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createTestApp();
  });
  beforeEach(() => resetDatabase(app));
  afterAll(() => app.close());

  it('books an included visit lasting the plan duration', async () => {
    const { book, holder, seniorId } = await bookingSetup(app);
    const { body } = await book(localSlot(2)).expect(201);
    expect(body).toMatchObject({ status: 'PLANNED', kind: 'INCLUDED' });
    expect(
      new Date(body.scheduledEnd).getTime() -
        new Date(body.scheduledStart).getTime(),
    ).toBe(120 * 60_000);
    const { body: sub } = await holder.agent
      .get(`/api/v1/seniors/${seniorId}/subscription`)
      .expect(200);
    expect(sub.visitsLeft).toBe(3);
  });

  it('refuses the fifth Standard visit, unless a credit is left', async () => {
    const { book, prisma, circleId } = await bookingSetup(app);
    const ids: string[] = [];
    for (const day of [2, 3, 4, 5])
      ids.push((await book(localSlot(day)).expect(201)).body.id);
    const res = await book(localSlot(6)).expect(409);
    expect(res.body.message).toBe('No visit left this period');

    const credit = await prisma.visitCredit.create({
      data: {
        circleId,
        sourceVisitId: ids[0],
        expiresAt: new Date(Date.now() + 86_400_000 * 30),
      },
    });
    const { body } = await book(localSlot(6)).expect(201);
    expect(body.kind).toBe('INCLUDED');
    const used = await prisma.visitCredit.findUniqueOrThrow({
      where: { id: credit.id },
    });
    expect(used.usedByVisitId).toBe(body.id);
    await book(localSlot(7)).expect(409);
  });

  it('checks the companion, the lead time and the availability', async () => {
    const { book, prisma, companion } = await bookingSetup(app);
    const other = await signUp(app, 'COMPANION');
    const pending = await prisma.companionProfile.create({
      data: { userId: other.id, city: 'Cotonou', languages: ['fr'] },
    });
    await book(localSlot(2), undefined, pending.id).expect(404);
    const soon = new Date(Date.now() + 2 * 3_600_000).toISOString();
    await book(soon).expect(400);
    await book(localSlot(90)).expect(400);
    const res = await book(localSlot(2, 20)).expect(409);
    expect(res.body.message).toBe('Outside companion availability');
    expect(companion.companionId).toBeDefined();
  });

  it('gives one slot to one family only, even at the same instant', async () => {
    const a = await bookingSetup(app);
    const b = await (async () => {
      const { familyCircle, activeSubscription } =
        await import('./fixtures.js');
      const c = await familyCircle(app);
      await activeSubscription(app, c.seniorId, c.circleId);
      return c;
    })();
    const start = localSlot(3);
    const results = await Promise.all([
      a.book(start),
      b.holder.agent
        .post(`/api/v1/seniors/${b.seniorId}/visits`)
        .send({ companionId: a.companion.companionId, start }),
    ]);
    expect(results.map((r) => r.status).sort((x, y) => x - y)).toEqual([
      201, 409,
    ]);
    expect(await a.prisma.visit.count()).toBe(1);
  });

  it('refuses two overlapping visits for the same senior', async () => {
    const { book } = await bookingSetup(app);
    const second = await verifiedCompanion(app, 'Rachidatou');
    await book(localSlot(3, 9)).expect(201);
    await book(localSlot(3, 10), undefined, second.companionId).expect(409);
  });

  it('needs an active subscription', async () => {
    const { book, prisma } = await bookingSetup(app);
    await prisma.subscription.updateMany({ data: { status: 'SUSPENDED' } });
    const res = await book(localSlot(2)).expect(409);
    expect(res.body.message).toBe('No active subscription');
  });

  it('lets every member list visits, only family book them', async () => {
    const { book, add, seniorId } = await bookingSetup(app);
    await book(localSlot(2)).expect(201);
    const senior = await add('SENIOR', 'SENIOR');
    const { body } = await senior.agent
      .get(`/api/v1/seniors/${seniorId}/visits`)
      .expect(200);
    expect(body).toHaveLength(1);
    expect(body[0].companion).toMatchObject({ firstName: 'Julienne' });
    expect(body[0].companion.phone).toContain('••');
    await book(localSlot(4), senior.agent).expect(403);
    const member = await add('MEMBER');
    await book(localSlot(4), member.agent).expect(201);
    const outsider = await signUp(app, 'FAMILY');
    await book(localSlot(5), outsider.agent).expect(404);
    await outsider.agent.get(`/api/v1/seniors/${seniorId}/visits`).expect(404);
  });
});
