import type { INestApplication } from '@nestjs/common';
import { PrismaService } from '../src/core/prisma/prisma.service.js';
import { NotificationsService } from '../src/modules/notifications/notifications.service.js';
import { adminAgent, createTestApp, resetDatabase, signUp } from './app.js';
import { bookingSetup, GOOD, localSlot, visitInProgress } from './fixtures.js';

type Agent = Awaited<ReturnType<typeof signUp>>['agent'];
type Item = {
  id: string;
  kind: string;
  title: string;
  link: string;
  read: boolean;
};

const REQUIRED = [
  'ID_CARD',
  'PROOF_OF_ADDRESS',
  'CRIMINAL_RECORD',
  'CV',
  'REFERENCE',
];

describe('in-app notifications (e2e)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createTestApp();
  });
  beforeEach(() => resetDatabase(app));
  afterAll(() => app.close());

  const feed = async (agent: Agent) =>
    (await agent.get('/api/v1/notifications/me').expect(200)).body as {
      unread: number;
      items: Item[];
    };
  const kinds = async (agent: Agent) =>
    (await feed(agent)).items.map((i) => i.kind);

  async function setup() {
    const s = await bookingSetup(app, 'PREMIUM_2026');
    const own = await s.add('SENIOR', 'SENIOR');
    const member = await s.add('MEMBER');
    return { ...s, own, member };
  }

  it('a message notifies the others once per thread until they read it', async () => {
    const s = await setup();
    const url = `/api/v1/seniors/${s.seniorId}/messages`;
    await s.holder.agent.post(url).send({ body: 'Bonjour maman' }).expect(201);
    await s.holder.agent
      .post(url)
      .send({ body: 'Tu as bien dormi ?' })
      .expect(201);
    const mine = await feed(s.own.agent);
    expect(mine.unread).toBe(1);
    expect(mine.items[0]).toMatchObject({
      kind: 'MESSAGE',
      title: 'Nouveau message de Nadège dans le fil de Afiavi',
      link: '/senior/messages',
      read: false,
    });
    expect((await feed(s.member.agent)).items[0].link).toBe(
      '/proche/messagerie',
    );
    expect(await kinds(s.holder.agent)).toEqual([]);

    await s.own.agent.post(`${url}/read`).expect(204);
    expect((await feed(s.own.agent)).unread).toBe(0);
    await s.holder.agent.post(url).send({ body: 'À demain' }).expect(201);
    expect((await feed(s.own.agent)).unread).toBe(1);
  });

  it('booking, accepting and declining reach the companion and the family', async () => {
    const s = await setup();
    const { body: visit } = await s.book(localSlot(3)).expect(201);
    const [request] = (await feed(s.companion.agent)).items;
    expect(request).toMatchObject({
      kind: 'VISIT_REQUESTED',
      link: '/accompagnant/missions',
    });
    expect(request.title).toMatch(
      /^Nouvelle demande de visite chez Afiavi le \d{2}\/\d{2}\/\d{4}$/,
    );

    await s.companion.agent
      .post(`/api/v1/visits/${visit.id}/accept`)
      .expect(200);
    const [accepted] = (await feed(s.holder.agent)).items;
    expect(accepted).toMatchObject({
      kind: 'VISIT_ACCEPTED',
      link: '/proche/calendrier',
    });
    expect(accepted.title).toMatch(
      /^Julienne a confirmé la visite du \d{2}\/\d{2}\/\d{4}$/,
    );

    const { body: other } = await s.book(localSlot(4)).expect(201);
    await s.companion.agent
      .post(`/api/v1/visits/${other.id}/decline`)
      .send({ reason: 'Indisponible' })
      .expect(200);
    expect((await kinds(s.holder.agent))[0]).toBe('VISIT_DECLINED');
    // Only the holder and whoever booked: here the same person.
    expect(await kinds(s.member.agent)).toEqual([]);
  });

  it('a cancellation tells the other side', async () => {
    const s = await setup();
    const { body: a } = await s.book(localSlot(3)).expect(201);
    await s.member.agent
      .post(`/api/v1/visits/${a.id}/cancel`)
      .send({ reason: 'Maman est chez ma sœur' })
      .expect(200);
    expect((await kinds(s.companion.agent))[0]).toBe('VISIT_CANCELLED');

    const { body: b } = await s.book(localSlot(4), s.member.agent).expect(201);
    await s.companion.agent
      .post(`/api/v1/visits/${b.id}/cancel`)
      .send({ reason: 'Malade' })
      .expect(200);
    expect((await kinds(s.holder.agent))[0]).toBe('VISIT_CANCELLED');
    expect((await kinds(s.member.agent))[0]).toBe('VISIT_CANCELLED');
  });

  it('a finished visit: report for the circle, alert only for relatives who see the signal', async () => {
    const s = await setup();
    const blind = await s.add('MEMBER', 'FAMILY', false);
    await s.holder.agent
      .put(`/api/v1/seniors/${s.seniorId}/consents/WELLBEING`)
      .expect(204);
    const visit = await visitInProgress(s);
    await s.companion.agent
      .post(`/api/v1/visits/${visit.id}/complete`)
      .send({
        report: 'Belle matinée, promenade au marché.',
        wellbeing: { ...GOOD, urgent: true },
      })
      .expect(200);

    // The fixture's acceptance is in the feed too: keep what the visit's end wrote.
    const afterVisit = (i: Item) => i.kind !== 'VISIT_ACCEPTED';
    const holder = (await feed(s.holder.agent)).items.filter(afterVisit);
    expect(holder.map((i) => i.kind).sort()).toEqual([
      'REPORT_READY',
      'WELLBEING_ALERT',
    ]);
    const alert = holder.find((i) => i.kind === 'WELLBEING_ALERT')!;
    // Never a health detail: who, not what.
    expect(alert.title).toBe('Une alerte a été signalée pour Afiavi');
    expect(alert.link).toBe('/proche/comptes-rendus');
    expect(await kinds(blind.agent)).toEqual(['REPORT_READY']);
    const own = (await feed(s.own.agent)).items;
    expect(own.map((i) => i.kind)).toEqual(['REPORT_READY']);
    expect(own[0].link).toBe('/senior/visites');
  });

  it('an emergency raised by the senior reaches the rest of the circle', async () => {
    const s = await setup();
    await s.own.agent.post(`/api/v1/seniors/${s.seniorId}/alerts`).expect(201);
    const [urgent] = (await feed(s.holder.agent)).items;
    expect(urgent).toMatchObject({
      kind: 'URGENT',
      title: 'senior a signalé une urgence pour Afiavi',
    });
    expect(await kinds(s.own.agent)).toEqual([]);
  });

  it('a complete companion file reaches the team members who verify', async () => {
    const ops = await adminAgent(app, ['OPS']);
    const finance = await adminAgent(app, ['FINANCE']);
    const c = await signUp(app, 'COMPANION', 'Paul');
    await c.agent
      .put('/api/v1/companions/me')
      .send({ city: 'Cotonou', languages: ['fr'] })
      .expect(200);
    for (const type of REQUIRED)
      await c.agent
        .post('/api/v1/companions/me/documents')
        .field('type', type)
        .attach('file', Buffer.from(`%PDF-1.7\n${type}`), `${type}.pdf`)
        .expect(201);
    const items = (await feed(ops.agent)).items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      kind: 'VERIFICATION_PENDING',
      title: 'Dossier de Paul T. prêt à vérifier',
      link: '/admin/verifications',
    });
    expect(await kinds(finance.agent)).toEqual([]);
  });

  it('marks one or all as read, and only one’s own', async () => {
    const s = await setup();
    await s.book(localSlot(3)).expect(201);
    await s.book(localSlot(4)).expect(201);
    const { items } = await feed(s.companion.agent);
    await s.holder.agent
      .post('/api/v1/notifications/me/read')
      .send({ id: items[0].id })
      .expect(404);
    await s.companion.agent
      .post('/api/v1/notifications/me/read')
      .send({ id: items[0].id })
      .expect(204);
    expect((await feed(s.companion.agent)).unread).toBe(1);
    await s.companion.agent
      .post('/api/v1/notifications/me/read')
      .send({})
      .expect(204);
    expect((await feed(s.companion.agent)).unread).toBe(0);
  });

  it('the daily job forgets lines older than 90 days', async () => {
    const s = await setup();
    await s.book(localSlot(3)).expect(201);
    await s.book(localSlot(4)).expect(201);
    const prisma = app.get(PrismaService);
    const [old] = await prisma.notification.findMany();
    await prisma.notification.update({
      where: { id: old.id },
      data: { createdAt: new Date(Date.now() - 91 * 86_400_000) },
    });
    expect(await app.get(NotificationsService).purge(new Date())).toBe(1);
    expect((await feed(s.companion.agent)).items).toHaveLength(1);
  });
});
