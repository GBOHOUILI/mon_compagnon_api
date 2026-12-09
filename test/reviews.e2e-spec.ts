import type { INestApplication } from '@nestjs/common';
import { adminAgent, createTestApp, resetDatabase, signUp } from './app.js';
import { bookingSetup, localSlot, verifiedCompanion } from './fixtures.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

describe('visit reviews (e2e)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createTestApp();
  });
  beforeEach(() => resetDatabase(app));
  afterAll(() => app.close());

  async function setup() {
    const s = await bookingSetup(app, 'PREMIUM_2026');
    let n = 0;
    const own = await s.add('SENIOR', 'SENIOR');
    /** A visit of `companionId`, finished `endedAgo` ms ago (status DONE by default). */
    const visit = async (
      endedAgo = HOUR,
      status: 'DONE' | 'CONFIRMED' = 'DONE',
      companionId = s.companion.companionId,
    ) => {
      const { body } = await s
        .book(localSlot(3), s.holder.agent, companionId)
        .expect(201);
      // Each visit a few hours apart: a companion's visits never overlap.
      n += 1;
      const end = new Date(Date.now() - endedAgo - n * 3 * HOUR);
      await s.prisma.visit.update({
        where: { id: body.id },
        data: {
          status,
          scheduledStart: new Date(end.getTime() - 2 * HOUR),
          scheduledEnd: end,
          ...(status === 'DONE' && {
            checkInAt: new Date(end.getTime() - 2 * HOUR),
            checkOutAt: end,
          }),
        },
      });
      return body.id as string;
    };
    const review = (id: string, agent = s.holder.agent) =>
      agent.put(`/api/v1/visits/${id}/review`);
    return {
      ...s,
      own,
      visit,
      review,
      list: `/api/v1/seniors/${s.seniorId}/reviews`,
    };
  }

  it('the senior and the family each review a done visit, comments encrypted', async () => {
    const s = await setup();
    const id = await s.visit();
    const { body } = await s
      .review(id, s.own.agent)
      .send({ rating: 5, comment: '  Très gentille, nous avons ri.  ' })
      .expect(200);
    expect(body).toMatchObject({
      visitId: id,
      rating: 5,
      comment: 'Très gentille, nous avons ri.',
      mine: true,
      author: { firstName: 'senior', role: 'SENIOR' },
    });
    await s.review(id).send({ rating: 4 }).expect(200);
    await s.review(id).send({ rating: 3, comment: '' }).expect(200);

    const { body: all } = await s.holder.agent.get(s.list).expect(200);
    expect(
      all.map(
        (r: { rating: number; mine: boolean; comment: string | null }) => [
          r.rating,
          r.mine,
          r.comment,
        ],
      ),
    ).toEqual([
      [3, true, null],
      [5, false, 'Très gentille, nous avons ri.'],
    ]);
    const raw = await s.prisma.$queryRaw<{ comment_enc: Buffer }[]>`
      SELECT comment_enc FROM visits.visit_reviews WHERE comment_enc IS NOT NULL`;
    expect(raw[0].comment_enc.toString('latin1')).not.toContain('gentille');
  });

  it('only a done visit, within 14 days, by its circle', async () => {
    const s = await setup();
    const upcoming = await s.visit(-DAY, 'CONFIRMED');
    let res = await s.review(upcoming).send({ rating: 4 }).expect(409);
    expect(res.body.message).toBe('Visit is not done');

    const old = await s.visit(15 * DAY);
    res = await s.review(old).send({ rating: 4 }).expect(409);
    expect(res.body.message).toBe('Review window closed');

    const id = await s.visit();
    const stranger = await signUp(app, 'FAMILY');
    await s.review(id, stranger.agent).send({ rating: 1 }).expect(404);
    await s.review(id, s.companion.agent).send({ rating: 5 }).expect(403);
    for (const rating of [0, 6, 4.5])
      await s.review(id).send({ rating }).expect(400);
    await s
      .review(id)
      .send({ rating: 4, comment: 'x'.repeat(501) })
      .expect(400);
  });

  it('the author withdraws their review', async () => {
    const s = await setup();
    const id = await s.visit();
    await s.review(id).send({ rating: 2 }).expect(200);
    await s.holder.agent.delete(`/api/v1/visits/${id}/review`).expect(204);
    expect((await s.holder.agent.get(s.list).expect(200)).body).toEqual([]);
    await s.holder.agent.delete(`/api/v1/visits/${id}/review`).expect(404);
  });

  it('done visits say until when they can be reviewed', async () => {
    const s = await setup();
    const id = await s.visit(HOUR);
    const { body } = await s.holder.agent
      .get(`/api/v1/seniors/${s.seniorId}/visits`)
      .expect(200);
    const v = body.find((x: { id: string }) => x.id === id);
    const end = new Date(v.checkOutAt as string).getTime();
    expect(new Date(v.reviewOpenUntil as string).getTime()).toBe(
      end + 14 * DAY,
    );
  });

  it('families see a rating from 3 reviews, never the comments', async () => {
    const s = await setup();
    const other = await verifiedCompanion(app, 'Codjo');
    for (const r of [5, 4])
      await s
        .review(await s.visit())
        .send({ rating: r })
        .expect(200);
    await s
      .review(await s.visit(HOUR, 'DONE', other.companionId))
      .send({ rating: 1 })
      .expect(200);

    const family = await signUp(app, 'FAMILY');
    const rows = async () =>
      (await family.agent.get('/api/v1/companions').expect(200)).body as {
        id: string;
        rating: number | null;
        reviewCount: number;
        visitsDone: number;
        comment?: unknown;
      }[];
    let julienne = (await rows()).find(
      (c) => c.id === s.companion.companionId,
    )!;
    expect(julienne).toMatchObject({
      rating: null,
      reviewCount: 2,
      visitsDone: 2,
    });

    await s
      .review(await s.visit(), s.own.agent)
      .send({ rating: 4, comment: 'Bien' })
      .expect(200);
    julienne = (await rows()).find((c) => c.id === s.companion.companionId)!;
    expect(julienne).toMatchObject({
      rating: 4.3,
      reviewCount: 3,
      visitsDone: 3,
    });
    expect(JSON.stringify(await rows())).not.toContain('Bien');
  });

  it('the companion reads their reviews without the authors', async () => {
    const s = await setup();
    await s
      .review(await s.visit(), s.own.agent)
      .send({ rating: 5, comment: 'Merci' })
      .expect(200);
    await s
      .review(await s.visit())
      .send({ rating: 3 })
      .expect(200);
    const { body } = await s.companion.agent
      .get('/api/v1/companions/me/reviews')
      .expect(200);
    expect(body.average).toBe(4);
    expect(body.count).toBe(2);
    expect(body.items[0]).toEqual({
      rating: 3,
      comment: null,
      visitDate: expect.any(String),
      createdAt: expect.any(String),
    });
    expect(JSON.stringify(body)).not.toContain('Nadège');
  });

  it('OPS sees low reviews and hides an abusive one, audited and left out of the rating', async () => {
    const s = await setup();
    for (const r of [5, 5, 4])
      await s
        .review(await s.visit())
        .send({ rating: r })
        .expect(200);
    const { body: low } = await s
      .review(await s.visit(), s.own.agent)
      .send({ rating: 1, comment: 'Insultes' })
      .expect(200);

    const marketing = await adminAgent(app, ['MARKETING']);
    await marketing.agent.get('/api/v1/admin/reviews').expect(403);
    const ops = await adminAgent(app, ['OPS']);
    const { body: list } = await ops.agent
      .get('/api/v1/admin/reviews?low=true')
      .expect(200);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id: low.id,
      rating: 1,
      comment: 'Insultes',
      author: { role: 'SENIOR' },
      companion: { firstName: 'Julienne' },
      senior: { firstName: 'Afiavi' },
      hiddenAt: null,
    });
    expect(
      (await ops.agent.get('/api/v1/admin/reviews').expect(200)).body,
    ).toHaveLength(4);

    const family = await signUp(app, 'FAMILY');
    const rating = async () =>
      (
        (await family.agent.get('/api/v1/companions').expect(200)).body[0] as {
          rating: number;
        }
      ).rating;
    expect(await rating()).toBe(3.8);

    const hide = `/api/v1/admin/reviews/${low.id}/hide`;
    await ops.agent.post(hide).send({}).expect(400);
    await ops.agent.post(hide).send({ reason: 'Propos injurieux' }).expect(200);
    await ops.agent.post(hide).send({ reason: 'encore' }).expect(409);
    expect(await rating()).toBe(4.7);
    expect(
      await s.prisma.auditLog.count({
        where: { action: 'review.hidden', entityId: low.id },
      }),
    ).toBe(1);
    const { body: mine } = await s.companion.agent
      .get('/api/v1/companions/me/reviews')
      .expect(200);
    expect(mine.count).toBe(3);
  });
});
