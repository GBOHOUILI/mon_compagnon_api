import type { INestApplication } from '@nestjs/common';
import sharp from 'sharp';
import request from 'supertest';
import { adminAgent, createTestApp, resetDatabase, signUp } from './app.js';
import { bookingSetup, localSlot, verifiedCompanion } from './fixtures.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

describe('public home (e2e)', () => {
  let app: INestApplication;
  let JPEG: Buffer;
  beforeAll(async () => {
    app = await createTestApp();
    JPEG = await sharp({
      create: { width: 600, height: 600, channels: 3, background: '#1f6f78' },
    })
      .jpeg()
      .toBuffer();
  });
  beforeEach(() => resetDatabase(app));
  afterAll(() => app.close());

  const anon = () => request(app.getHttpServer());

  describe('companions', () => {
    it('lists only verified companions who chose to appear, without their full name', async () => {
      const shown = await verifiedCompanion(app, 'Julienne');
      await verifiedCompanion(app, 'Edwige');
      const { body: empty } = await anon()
        .get('/api/v1/public/companions')
        .expect(200);
      expect(empty).toEqual([]);

      await shown.agent
        .put('/api/v1/companions/me/public')
        .send({ visible: true })
        .expect(200);
      const { body } = await anon()
        .get('/api/v1/public/companions')
        .expect(200);
      expect(body).toHaveLength(1);
      expect(body[0]).toEqual({
        id: shown.companionId,
        firstName: 'Julienne',
        lastInitial: 'T.',
        city: 'Cotonou',
        languages: ['fr', 'fon'],
        bio: null,
        photoUrl: null,
        rating: null,
        reviewCount: 0,
      });
      const { body: me } = await shown.agent
        .get('/api/v1/companions/me')
        .expect(200);
      expect(me.publicProfile).toBe(true);
    });

    it('an unverified companion never appears, and opting out removes at once', async () => {
      const pending = await signUp(app, 'COMPANION', 'Paul');
      await pending.agent
        .put('/api/v1/companions/me')
        .send({ city: 'Cotonou', languages: ['fr'] })
        .expect(200);
      await pending.agent
        .put('/api/v1/companions/me/public')
        .send({ visible: true })
        .expect(200);
      const c = await verifiedCompanion(app);
      await c.agent
        .put('/api/v1/companions/me/public')
        .send({ visible: true })
        .expect(200);
      await c.agent
        .put('/api/v1/companions/me/public')
        .send({ visible: false })
        .expect(200);
      const { body } = await anon()
        .get('/api/v1/public/companions')
        .expect(200);
      expect(body).toEqual([]);
    });

    it('serves the photo only of a companion who appears', async () => {
      const c = await verifiedCompanion(app);
      await c.agent
        .put('/api/v1/users/me/photo')
        .attach('file', JPEG, 'photo.jpg')
        .expect(200);
      const url = `/api/v1/public/companions/${c.companionId}/photo`;
      await anon().get(url).expect(404);
      await c.agent
        .put('/api/v1/companions/me/public')
        .send({ visible: true })
        .expect(200);
      const { body } = await anon()
        .get('/api/v1/public/companions')
        .expect(200);
      expect(body[0].photoUrl).toMatch(
        new RegExp(
          `^/api/v1/public/companions/${c.companionId}/photo\\?v=\\d+$`,
        ),
      );
      const res = await anon().get(url).expect(200);
      expect(res.headers['content-type']).toBe('image/jpeg');
    });
  });

  describe('testimonials', () => {
    async function setup() {
      const s = await bookingSetup(app);
      const { body } = await s.book(localSlot(3)).expect(201);
      const end = new Date(Date.now() - HOUR);
      await s.prisma.visit.update({
        where: { id: body.id },
        data: {
          status: 'DONE',
          scheduledStart: new Date(end.getTime() - 2 * HOUR),
          scheduledEnd: end,
          checkInAt: new Date(end.getTime() - 2 * HOUR),
          checkOutAt: end,
        },
      });
      const visitId = body.id as string;
      const review = (data: object) =>
        s.holder.agent.put(`/api/v1/visits/${visitId}/review`).send(data);
      const ops = await adminAgent(app, ['OPS']);
      const publish = (id: string) =>
        ops.agent.post(`/api/v1/admin/reviews/${id}/publish`);
      const listed = async () =>
        (await anon().get('/api/v1/public/testimonials').expect(200))
          .body as unknown[];
      return { ...s, visitId, review, ops, publish, listed };
    }

    it('shows a comment once its author agreed and the team published it', async () => {
      const s = await setup();
      const { body: r } = await s
        .review({
          rating: 5,
          comment: 'Maman attend chaque jeudi.',
          publish: true,
        })
        .expect(200);
      expect(r.publish).toEqual({ consent: true, published: false });
      expect(await s.listed()).toEqual([]);
      await s.publish(r.id).expect(200);
      expect(await s.listed()).toEqual([
        {
          id: r.id,
          quote: 'Maman attend chaque jeudi.',
          firstName: 'Nadège',
          role: 'FAMILY',
          city: 'Cotonou',
          rating: 5,
        },
      ]);
      const { body: team } = await s.ops.agent
        .get('/api/v1/admin/reviews')
        .expect(200);
      expect(team[0]).toMatchObject({ publishConsent: true });
      expect(team[0].publishedAt).not.toBeNull();
    });

    it('the team cannot publish without consent, a comment, or once hidden', async () => {
      const s = await setup();
      const { body: r } = await s
        .review({ rating: 4, comment: 'Bien.' })
        .expect(200);
      const res = await s.publish(r.id).expect(409);
      expect(res.body.message).toBe('No consent to publish');
      const { body: bare } = await s
        .review({ rating: 4, publish: true })
        .expect(200);
      await s.publish(bare.id).expect(409);
      await s
        .review({ rating: 4, comment: 'Bien.', publish: true })
        .expect(200);
      await s.ops.agent
        .post(`/api/v1/admin/reviews/${r.id}/hide`)
        .send({ reason: 'Nom du voisin cité' })
        .expect(200);
      const hidden = await s.publish(r.id).expect(409);
      expect(hidden.body.message).toBe('Review is hidden');
    });

    it('editing the comment takes it off the site until published again', async () => {
      const s = await setup();
      const { body: r } = await s
        .review({ rating: 5, comment: 'Très bien.', publish: true })
        .expect(200);
      await s.publish(r.id).expect(200);
      await s
        .review({ rating: 5, comment: 'Très bien, merci.', publish: true })
        .expect(200);
      expect(await s.listed()).toEqual([]);
    });

    it('the author withdraws consent at any time, even after the review window', async () => {
      const s = await setup();
      const { body: r } = await s
        .review({ rating: 5, comment: 'Très bien.', publish: true })
        .expect(200);
      await s.publish(r.id).expect(200);
      const old = new Date(Date.now() - 30 * DAY);
      await s.prisma.visit.update({
        where: { id: s.visitId },
        data: {
          scheduledStart: new Date(old.getTime() - 2 * HOUR),
          scheduledEnd: old,
          checkInAt: new Date(old.getTime() - 2 * HOUR),
          checkOutAt: old,
        },
      });
      await s.holder.agent
        .delete(`/api/v1/visits/${s.visitId}/review/publication`)
        .expect(204);
      expect(await s.listed()).toEqual([]);
      const { body: mine } = await s.holder.agent
        .get(`/api/v1/seniors/${s.seniorId}/reviews`)
        .expect(200);
      expect(mine[0].publish).toEqual({ consent: false, published: false });
    });

    it('the team takes a testimonial off the site', async () => {
      const s = await setup();
      const { body: r } = await s
        .review({ rating: 5, comment: 'Très bien.', publish: true })
        .expect(200);
      await s.publish(r.id).expect(200);
      await s.ops.agent
        .post(`/api/v1/admin/reviews/${r.id}/unpublish`)
        .expect(200);
      expect(await s.listed()).toEqual([]);
    });
  });

  describe('stats', () => {
    it('hides figures still too small to mean anything', async () => {
      await verifiedCompanion(app);
      const { body } = await anon().get('/api/v1/public/stats').expect(200);
      expect(body).toEqual({
        visitsDone: null,
        verifiedCompanions: null,
        cities: [],
      });
    });
  });
});
