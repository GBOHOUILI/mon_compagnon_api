import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/core/prisma/prisma.service.js';
import {
  MAIL_SENDER,
  type MemoryMailSender,
} from '../src/modules/notifications/email/mail.sender.js';
import { MailOutbox } from '../src/modules/notifications/email/mail-outbox.service.js';
import { adminAgent, createTestApp, resetDatabase, signUp } from './app.js';
import { bookingSetup, GOOD, localSlot, visitInProgress } from './fixtures.js';

type Agent = Awaited<ReturnType<typeof signUp>>['agent'];
const MINUTE = 60_000;

describe('e-mail notifications (e2e)', () => {
  let app: INestApplication;
  let mail: MemoryMailSender;
  let prisma: PrismaService;
  beforeAll(async () => {
    app = await createTestApp();
    mail = app.get<MemoryMailSender>(MAIL_SENDER);
    prisma = app.get(PrismaService);
  });
  beforeEach(async () => {
    await resetDatabase(app);
    mail.sent.length = 0;
    mail.failing = false;
  });
  afterAll(() => app.close());

  const linkIn = (text: string, path: string) =>
    text.match(new RegExp(`${path}\\?(?:token|t)=([\\w.-]+)`))?.[1];

  /** Sets and verifies an address through the e-mailed link. */
  async function verified(agent: Agent, email: string) {
    await agent.patch('/api/v1/users/me/email').send({ email }).expect(204);
    const token = linkIn(mail.sent.at(-1)!.text, '/email/verifier');
    await request(app.getHttpServer())
      .post('/api/v1/users/me/email/verify')
      .send({ token })
      .expect(204);
    mail.sent.length = 0;
  }
  const deliver = (at = new Date()) => app.get(MailOutbox).deliver(at);
  const to = (email: string) => mail.sent.filter((m) => m.to === email);

  describe('address', () => {
    it('is saved unverified, then verified by the link, once', async () => {
      const u = await signUp(app, 'FAMILY', 'Nadège');
      await u.agent
        .patch('/api/v1/users/me/email')
        .send({ email: ' Nadege@Example.com ' })
        .expect(204);
      expect(
        (await u.agent.get('/api/v1/notifications/me/preferences').expect(200))
          .body,
      ).toEqual({ email: 'nadege@example.com', verified: false, muted: [] });
      const [sent] = mail.sent;
      expect(sent.to).toBe('nadege@example.com');
      expect(sent.subject).toBe('Confirmez votre adresse e-mail');
      const token = linkIn(sent.text, '/email/verifier');
      const anon = request(app.getHttpServer());
      await anon
        .post('/api/v1/users/me/email/verify')
        .send({ token })
        .expect(204);
      await anon
        .post('/api/v1/users/me/email/verify')
        .send({ token })
        .expect(400);
      expect(
        (await u.agent.get('/api/v1/notifications/me/preferences')).body
          .verified,
      ).toBe(true);
      // Only the token's hash is kept.
      const row = await prisma.emailVerification.findFirstOrThrow();
      expect(row.tokenHash).not.toBe(token);
    });

    it('an expired link or a changed address no longer verifies', async () => {
      const u = await signUp(app, 'FAMILY');
      await u.agent
        .patch('/api/v1/users/me/email')
        .send({ email: 'a@example.com' })
        .expect(204);
      const first = linkIn(mail.sent[0].text, '/email/verifier');
      await prisma.emailVerification.updateMany({
        data: { expiresAt: new Date(Date.now() - MINUTE) },
      });
      await request(app.getHttpServer())
        .post('/api/v1/users/me/email/verify')
        .send({ token: first })
        .expect(400);
      await u.agent.post('/api/v1/users/me/email/resend').expect(204);
      const second = linkIn(mail.sent.at(-1)!.text, '/email/verifier');
      await u.agent
        .patch('/api/v1/users/me/email')
        .send({ email: 'b@example.com' })
        .expect(204);
      await request(app.getHttpServer())
        .post('/api/v1/users/me/email/verify')
        .send({ token: second })
        .expect(400);
    });

    it('refuses an address already used, and team accounts', async () => {
      const a = await signUp(app, 'FAMILY');
      const b = await signUp(app, 'COMPANION');
      await verified(a.agent, 'pris@example.com');
      await b.agent
        .patch('/api/v1/users/me/email')
        .send({ email: 'PRIS@example.com' })
        .expect(409);
      const ops = await adminAgent(app, ['OPS']);
      await ops.agent
        .patch('/api/v1/users/me/email')
        .send({ email: 'x@example.com' })
        .expect(403);
    });
  });

  describe('outbox', () => {
    async function setup() {
      const s = await bookingSetup(app, 'PREMIUM_2026');
      await verified(s.holder.agent, 'nadege@example.com');
      return s;
    }

    it('sends a finished visit to verified addresses only, without health detail', async () => {
      const s = await setup();
      const member = await s.add('MEMBER');
      await s.holder.agent
        .put(`/api/v1/seniors/${s.seniorId}/consents/WELLBEING`)
        .expect(204);
      const visit = await visitInProgress(s);
      // The fixture's acceptance is mailed first; keep what the visit's end writes.
      await deliver();
      mail.sent.length = 0;
      await s.companion.agent
        .post(`/api/v1/visits/${visit.id}/complete`)
        .send({
          report: 'Belle matinée, promenade au marché.',
          wellbeing: { ...GOOD, urgent: true },
        })
        .expect(200);
      expect(await deliver()).toBe(2);
      const mine = to('nadege@example.com');
      expect(mine.map((m) => m.subject).sort()).toEqual([
        expect.stringMatching(/^Le compte-rendu de la visite du/),
        'Une alerte a été signalée pour Afiavi',
      ]);
      for (const m of mine) {
        expect(m.text).toContain('http://localhost:3000/proche/');
        expect(m.text).not.toContain('promenade');
      }
      expect(mail.sent).toHaveLength(2);
      // The member has no address: their lines never wait in the outbox.
      expect(
        await prisma.notification.count({
          where: { userId: member.id, emailStatus: { not: null } },
        }),
      ).toBe(0);
      expect(await deliver()).toBe(0);
    });

    it('escapes names in the HTML version', async () => {
      const s = await setup();
      // A verified companion's name is locked: set it as an old account could have it.
      await prisma.user.update({
        where: { id: s.companion.id },
        data: { firstName: '<b>Julienne</b>' },
      });
      const { body } = await s.book(localSlot(3)).expect(201);
      await s.companion.agent
        .post(`/api/v1/visits/${body.id}/accept`)
        .expect(200);
      await deliver();
      const [m] = to('nadege@example.com');
      expect(m.html).toContain('&lt;b&gt;Julienne&lt;/b&gt;');
      expect(m.html).not.toContain('<b>Julienne');
    });

    it('a message waits 15 minutes and is dropped if the thread was read', async () => {
      const s = await setup();
      const own = await s.add('SENIOR', 'SENIOR');
      const url = `/api/v1/seniors/${s.seniorId}/messages`;
      await own.agent.post(url).send({ body: 'Coucou' }).expect(201);
      expect(await deliver()).toBe(0);
      expect(await deliver(new Date(Date.now() + 16 * MINUTE))).toBe(1);
      expect(to('nadege@example.com')[0].subject).toMatch(
        /^Nouveau message de senior/,
      );

      await s.holder.agent.post(`${url}/read`).expect(204);
      await own.agent.post(url).send({ body: 'Tu es là ?' }).expect(201);
      await s.holder.agent.post(`${url}/read`).expect(204);
      expect(await deliver(new Date(Date.now() + 16 * MINUTE))).toBe(0);
      const last = await prisma.notification.findFirstOrThrow({
        where: { kind: 'MESSAGE' },
        orderBy: { createdAt: 'desc' },
      });
      expect(last.emailStatus).toBe('SKIPPED');
    });

    it('a muted category is not sent; alerts always are', async () => {
      const s = await setup();
      await s.holder.agent
        .put('/api/v1/notifications/me/preferences')
        .send({ muted: ['VISITS', 'REPORTS'] })
        .expect(204);
      await s.holder.agent
        .put('/api/v1/notifications/me/preferences')
        .send({ muted: ['ALERTS'] })
        .expect(400);
      const { body } = await s.book(localSlot(3)).expect(201);
      await s.companion.agent
        .post(`/api/v1/visits/${body.id}/accept`)
        .expect(200);
      const own = await s.add('SENIOR', 'SENIOR');
      await own.agent.post(`/api/v1/seniors/${s.seniorId}/alerts`).expect(201);
      await deliver();
      expect(to('nadege@example.com').map((m) => m.subject)).toEqual([
        'senior a signalé une urgence pour Afiavi',
      ]);
    });

    it('the link at the bottom mutes that category without signing in', async () => {
      const s = await setup();
      const { body } = await s.book(localSlot(3)).expect(201);
      await s.companion.agent
        .post(`/api/v1/visits/${body.id}/accept`)
        .expect(200);
      await deliver();
      const t = linkIn(to('nadege@example.com')[0].text, '/desabonnement');
      const anon = request(app.getHttpServer());
      await anon
        .post('/api/v1/notifications/unsubscribe')
        .send({ token: `${t}x` })
        .expect(400);
      await anon
        .post('/api/v1/notifications/unsubscribe')
        .send({ token: t })
        .expect(200)
        .expect({ category: 'VISITS' });
      expect(
        (await s.holder.agent.get('/api/v1/notifications/me/preferences')).body
          .muted,
      ).toEqual(['VISITS']);
    });

    it('retries a failed send, then gives up after 5 tries', async () => {
      const s = await setup();
      const { body } = await s.book(localSlot(3)).expect(201);
      await s.companion.agent
        .post(`/api/v1/visits/${body.id}/accept`)
        .expect(200);
      mail.failing = true;
      let at = Date.now();
      for (let i = 0; i < 5; i += 1) {
        expect(await deliver(new Date(at))).toBe(0);
        at += 60 * MINUTE;
      }
      const row = await prisma.notification.findFirstOrThrow({
        where: { kind: 'VISIT_ACCEPTED' },
      });
      expect(row).toMatchObject({ emailStatus: 'FAILED', emailAttempts: 5 });
      mail.failing = false;
      expect(await deliver(new Date(at))).toBe(0);
    });

    it('past the daily quota, alerts go first and the rest waits', async () => {
      const s = await setup();
      const sa = await adminAgent(app, [], 'SUPER_ADMIN');
      await sa.agent
        .put('/api/v1/admin/settings')
        .send({ emailDailyQuota: 1 })
        .expect(200);
      const { body } = await s.book(localSlot(3)).expect(201);
      await s.companion.agent
        .post(`/api/v1/visits/${body.id}/accept`)
        .expect(200);
      const own = await s.add('SENIOR', 'SENIOR');
      await own.agent.post(`/api/v1/seniors/${s.seniorId}/alerts`).expect(201);
      expect(await deliver()).toBe(1);
      expect(mail.sent[0].subject).toMatch(/urgence/);
      expect(await deliver()).toBe(0);
      expect(
        await prisma.notification.count({ where: { emailStatus: 'PENDING' } }),
      ).toBe(1);
      expect(await deliver(new Date(Date.now() + 86_400_000))).toBe(1);
    });
  });
});
