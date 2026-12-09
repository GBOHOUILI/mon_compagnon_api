import type { INestApplication } from '@nestjs/common';
import { createTestApp, resetDatabase, signUp } from './app.js';
import { bookingSetup, localSlot, verifiedCompanion } from './fixtures.js';

const DAY = 86_400_000;

describe('messages (e2e)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createTestApp();
  });
  beforeEach(() => resetDatabase(app));
  afterAll(() => app.close());

  async function setup() {
    const s = await bookingSetup(app);
    const own = await s.add('SENIOR', 'SENIOR');
    const url = `/api/v1/seniors/${s.seniorId}/messages`;
    /** A visit of this companion, accepted, moved to `daysFromNow`. */
    const visit = async (daysFromNow: number, status = 'CONFIRMED') => {
      const { body } = await s.book(localSlot(3)).expect(201);
      await s.companion.agent
        .post(`/api/v1/visits/${body.id}/accept`)
        .expect(200);
      const start = new Date(Date.now() + daysFromNow * DAY);
      await s.prisma.visit.update({
        where: { id: body.id },
        data: {
          status: status as 'CONFIRMED',
          scheduledStart: start,
          scheduledEnd: new Date(start.getTime() + 7.2e6),
        },
      });
      return body.id as string;
    };
    return { ...s, own, url, visit };
  }

  it('the circle writes and reads one thread, stored encrypted', async () => {
    const { holder, own, url, prisma } = await setup();
    const { body: sent } = await holder.agent
      .post(url)
      .send({ body: '  Bonjour maman, la visite est confirmée.  ' })
      .expect(201);
    expect(sent).toEqual({
      id: expect.any(String),
      body: 'Bonjour maman, la visite est confirmée.',
      createdAt: expect.any(String),
      author: {
        id: holder.id,
        firstName: 'Nadège',
        lastName: 'Test',
        role: 'FAMILY',
      },
      mine: true,
    });
    await own.agent.post(url).send({ body: 'Merci ma fille' }).expect(201);

    const { body: page } = await own.agent.get(url).expect(200);
    expect(page.nextCursor).toBeNull();
    expect(page.items.map((m: { body: string }) => m.body)).toEqual([
      'Bonjour maman, la visite est confirmée.',
      'Merci ma fille',
    ]);
    expect(page.items.map((m: { mine: boolean }) => m.mine)).toEqual([
      false,
      true,
    ]);
    const raw = await prisma.$queryRaw<{ body_enc: Buffer }[]>`
      SELECT body_enc FROM care.messages`;
    expect(raw[0].body_enc.toString('latin1')).not.toContain('Bonjour');
  });

  it('the companion joins once a visit is accepted, for 30 days after it', async () => {
    const { companion, book, url, visit, prisma } = await setup();
    await companion.agent.get(url).expect(404);
    await book(localSlot(4)).expect(201);
    await companion.agent.get(url).expect(404);

    const id = await visit(5);
    await companion.agent
      .post(url)
      .send({ body: 'Je serai là à 9 h.' })
      .expect(201)
      .expect((r) => expect(r.body.author.role).toBe('COMPANION'));

    await prisma.visit.update({
      where: { id },
      data: {
        status: 'DONE',
        scheduledStart: new Date(Date.now() - 29 * DAY),
        scheduledEnd: new Date(Date.now() - 29 * DAY + 7.2e6),
      },
    });
    await companion.agent.get(url).expect(200);
    await prisma.visit.update({
      where: { id },
      data: {
        scheduledStart: new Date(Date.now() - 31 * DAY),
        scheduledEnd: new Date(Date.now() - 31 * DAY + 7.2e6),
      },
    });
    await companion.agent.get(url).expect(404);
    await prisma.visit.update({
      where: { id },
      data: {
        status: 'CANCELLED',
        scheduledStart: new Date(Date.now() + DAY),
        scheduledEnd: new Date(Date.now() + DAY + 7.2e6),
      },
    });
    await companion.agent.get(url).expect(404);
  });

  it('nobody outside the circle or its companions reads or writes', async () => {
    const { url, visit } = await setup();
    await visit(5);
    const other = await verifiedCompanion(app, 'Koffi');
    const family = await signUp(app, 'FAMILY');
    for (const u of [other, family]) {
      await u.agent.get(url).expect(404);
      await u.agent.post(url).send({ body: 'Bonjour' }).expect(404);
    }
  });

  it('pages 50 at a time, newest page first, each in reading order', async () => {
    const { holder, url, seniorId, prisma } = await setup();
    await holder.agent.post(url).send({ body: 'm0' }).expect(201);
    const { bodyEnc } = await prisma.message.findFirstOrThrow();
    const t0 = Date.now() - 3_600_000;
    await prisma.message.createMany({
      data: Array.from({ length: 59 }, (_, i) => ({
        seniorId,
        authorId: holder.id,
        bodyEnc,
        createdAt: new Date(t0 + i * 1000),
      })),
    });
    const first = (await holder.agent.get(url).expect(200)).body;
    expect(first.items).toHaveLength(50);
    expect(first.items.at(-1).body).toBe('m0');
    const times = first.items.map((m: { createdAt: string }) => m.createdAt);
    expect([...times].sort((a, b) => a.localeCompare(b))).toEqual(times);
    const second = (
      await holder.agent.get(`${url}?before=${first.nextCursor}`).expect(200)
    ).body;
    expect(second.items).toHaveLength(10);
    expect(second.nextCursor).toBeNull();
    const ids = new Set(
      [...first.items, ...second.items].map((m: { id: string }) => m.id),
    );
    expect(ids.size).toBe(60);
    await holder.agent.get(`${url}?before=abc`).expect(400);
  });

  it('lists my threads with the last message and what I have not read', async () => {
    const { holder, companion, own, url, visit, seniorId } = await setup();
    await visit(5);
    await holder.agent.post(url).send({ body: 'Bonjour' }).expect(201);
    await companion.agent.post(url).send({ body: 'Visite prévue' }).expect(201);
    await own.agent.post(url).send({ body: 'Très bien' }).expect(201);

    const { body: threads } = await holder.agent
      .get('/api/v1/conversations')
      .expect(200);
    expect(threads).toEqual([
      {
        seniorId,
        seniorName: 'Afiavi Adjovi',
        lastMessage: {
          body: 'Très bien',
          authorFirstName: expect.any(String),
          createdAt: expect.any(String),
        },
        unread: 2,
      },
    ]);
    await holder.agent.post(`${url}/read`).expect(204);
    const after = (await holder.agent.get('/api/v1/conversations')).body;
    expect(after[0].unread).toBe(0);
    // Writing marked 'Bonjour' as read: only the senior's reply is new to them.
    expect(
      (await companion.agent.get('/api/v1/conversations')).body[0].unread,
    ).toBe(1);
  });

  it('a thread with no message is listed, and a companion sees only open ones', async () => {
    const { holder, companion, seniorId } = await setup();
    expect((await holder.agent.get('/api/v1/conversations')).body).toEqual([
      {
        seniorId,
        seniorName: 'Afiavi Adjovi',
        lastMessage: null,
        unread: 0,
      },
    ]);
    expect(
      (await companion.agent.get('/api/v1/conversations').expect(200)).body,
    ).toEqual([]);
  });

  it('refuses an empty or too long message', async () => {
    const { holder, url, prisma } = await setup();
    for (const body of ['', '   ', 'x'.repeat(2001), 42])
      await holder.agent.post(url).send({ body }).expect(400);
    expect(await prisma.message.count()).toBe(0);
  });
});
