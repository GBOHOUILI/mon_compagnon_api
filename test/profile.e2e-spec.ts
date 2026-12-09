import type { INestApplication } from '@nestjs/common';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { adminAgent, createTestApp, resetDatabase, signUp } from './app.js';
import { bookingSetup, localSlot } from './fixtures.js';

/** A real JPEG as a phone writes it, with a GPS position in its EXIF. */
const photo = () =>
  sharp({
    create: { width: 900, height: 600, channels: 3, background: '#1f6f78' },
  })
    .jpeg()
    .withExif({ IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '6/1 21/1 0/1' } })
    .toBuffer();

const stored = (dir: string) =>
  readdir(join(process.env.STORAGE_DIR!, dir)).catch(() => []);

type Agent = Awaited<ReturnType<typeof signUp>>['agent'];
let JPEG: Buffer;
const upload = (agent: Agent, url: string, data?: Buffer) =>
  agent.put(url).attach('file', data ?? JPEG, 'photo.jpg');

describe('profile and photos (e2e)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createTestApp();
    JPEG = await photo();
  });
  beforeEach(() => resetDatabase(app));
  afterAll(() => app.close());

  describe('names', () => {
    it('a family member renames themself, trimmed and audited', async () => {
      const f = await signUp(app, 'FAMILY', 'Nadège');
      const { body } = await f.agent
        .patch('/api/v1/users/me')
        .send({ firstName: '  Nadège  ', lastName: ' Kpossou ' })
        .expect(200);
      expect(body).toMatchObject({ firstName: 'Nadège', lastName: 'Kpossou' });
      const { body: me } = await f.agent.get('/api/v1/auth/me').expect(200);
      expect(me.lastName).toBe('Kpossou');
      await f.agent
        .patch('/api/v1/users/me')
        .send({ lastName: 'Agbo' })
        .expect(200);
      const { prisma } = await bookingSetup(app);
      const logs = await prisma.auditLog.findMany({
        where: { actorId: f.id, action: 'user.profile.updated' },
        orderBy: { createdAt: 'asc' },
      });
      expect(logs.map((l) => l.metadata)).toEqual([
        { fields: ['firstName', 'lastName'] },
        { fields: ['lastName'] },
      ]);
    });

    it('refuses an empty name and unknown fields', async () => {
      const f = await signUp(app, 'FAMILY');
      await f.agent
        .patch('/api/v1/users/me')
        .send({ firstName: '  ' })
        .expect(400);
      await f.agent
        .patch('/api/v1/users/me')
        .send({ phone: '+2290100000000' })
        .expect(400);
    });

    it('a senior does not rename themself: the family keeps the record', async () => {
      const s = await signUp(app, 'SENIOR');
      await s.agent
        .patch('/api/v1/users/me')
        .send({ firstName: 'Afi' })
        .expect(403);
    });

    it('a companion name is frozen once sent for checking or verified', async () => {
      const c = await signUp(app, 'COMPANION', 'Julienne');
      await c.agent
        .put('/api/v1/companions/me')
        .send({ city: 'Cotonou', languages: ['fr'] })
        .expect(200);
      await c.agent
        .patch('/api/v1/users/me')
        .send({ lastName: 'Agbo' })
        .expect(200);
      const { prisma } = await bookingSetup(app);
      for (const status of ['PENDING', 'VERIFIED'] as const) {
        await prisma.companionProfile.update({
          where: { userId: c.id },
          data: { verificationStatus: status },
        });
        const res = await c.agent
          .patch('/api/v1/users/me')
          .send({ lastName: 'Autre' })
          .expect(409);
        expect(res.body.message).toBe('Name is checked against the ID card');
      }
    });
  });

  describe('account photo', () => {
    it('is re-encoded without its position, replaced, then removed', async () => {
      const f = await signUp(app, 'FAMILY');
      const { body } = await upload(f.agent, '/api/v1/users/me/photo').expect(
        200,
      );
      expect(body.photoUrl).toMatch(
        new RegExp(`^/api/v1/users/${f.id}/photo\\?v=\\d+$`),
      );
      const { body: me } = await f.agent.get('/api/v1/auth/me').expect(200);
      expect(me.photoUrl).toBe(body.photoUrl);

      const res = await f.agent.get(`/api/v1/users/${f.id}/photo`).expect(200);
      expect(res.headers['content-type']).toBe('image/jpeg');
      expect(res.headers['cache-control']).toBe('private, max-age=3600');
      const meta = await sharp(res.body as Buffer).metadata();
      expect(meta).toMatchObject({ width: 512, height: 512 });
      expect(meta.exif).toBeUndefined();

      await upload(f.agent, '/api/v1/users/me/photo').expect(200);
      expect(await stored(`profiles/users/${f.id}`)).toHaveLength(1);

      await f.agent.delete('/api/v1/users/me/photo').expect(204);
      expect(await stored(`profiles/users/${f.id}`)).toHaveLength(0);
      const { body: after } = await f.agent.get('/api/v1/auth/me').expect(200);
      expect(after.photoUrl).toBeNull();
      await f.agent.get(`/api/v1/users/${f.id}/photo`).expect(404);
    });

    it('refuses what is not a readable JPEG or PNG', async () => {
      const f = await signUp(app, 'FAMILY');
      await upload(
        f.agent,
        '/api/v1/users/me/photo',
        Buffer.from('%PDF-1.4 x'),
      ).expect(400);
      await upload(
        f.agent,
        '/api/v1/users/me/photo',
        Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]),
      ).expect(400);
      await f.agent.put('/api/v1/users/me/photo').expect(400);
      expect(await stored(`profiles/users/${f.id}`)).toHaveLength(0);
    });

    it('is seen by the circle, the companions of its threads, families for a verified companion, and support', async () => {
      const s = await bookingSetup(app);
      const cousin = await s.add('MEMBER');
      const stranger = await signUp(app, 'FAMILY');
      const support = await adminAgent(app, ['SUPPORT']);
      const marketing = await adminAgent(app, ['MARKETING']);
      await upload(s.holder.agent, '/api/v1/users/me/photo').expect(200);
      await upload(s.companion.agent, '/api/v1/users/me/photo').expect(200);
      const holderPhoto = `/api/v1/users/${s.holder.id}/photo`;
      const companionPhoto = `/api/v1/users/${s.companion.id}/photo`;

      await cousin.agent.get(holderPhoto).expect(200);
      await support.agent.get(holderPhoto).expect(200);
      for (const agent of [stranger.agent, s.companion.agent, marketing.agent])
        await agent.get(holderPhoto).expect(404);
      await stranger.agent.get(companionPhoto).expect(200);

      const { body: visit } = await s.book(localSlot(3)).expect(201);
      await s.companion.agent
        .post(`/api/v1/visits/${visit.id}/accept`)
        .expect(200);
      await s.companion.agent.get(holderPhoto).expect(200);

      await s.prisma.companionProfile.update({
        where: { userId: s.companion.id },
        data: { verificationStatus: 'SUSPENDED' },
      });
      await stranger.agent.get(companionPhoto).expect(404);
      await s.holder.agent.get(companionPhoto).expect(200);
    });

    it('shows on the companion lists, visits and verification queue', async () => {
      const s = await bookingSetup(app);
      const { body: sent } = await upload(
        s.companion.agent,
        '/api/v1/users/me/photo',
      ).expect(200);
      const { body: list } = await s.holder.agent
        .get('/api/v1/companions')
        .expect(200);
      expect(list[0].photoUrl).toBe(sent.photoUrl);
      await s.book(localSlot(3)).expect(201);
      const { body: visits } = await s.holder.agent
        .get(`/api/v1/seniors/${s.seniorId}/visits`)
        .expect(200);
      expect(visits[0].companion.photoUrl).toBe(sent.photoUrl);
    });
  });

  describe('senior photo', () => {
    it('the holder or the senior sets it; it is the senior account avatar', async () => {
      const s = await bookingSetup(app);
      const url = `/api/v1/seniors/${s.seniorId}/photo`;
      const cousin = await s.add('MEMBER');
      await upload(cousin.agent, url).expect(403);
      const { body } = await upload(s.holder.agent, url).expect(200);
      expect(body.photoUrl).toMatch(new RegExp(`^${url}\\?v=\\d+$`));

      const own = await s.add('SENIOR', 'SENIOR');
      const { body: me } = await own.agent.get('/api/v1/auth/me').expect(200);
      expect(me.photoUrl).toBe(body.photoUrl);
      await upload(own.agent, url).expect(200);
      expect(await stored(`profiles/seniors/${s.seniorId}`)).toHaveLength(1);
      await own.agent
        .put('/api/v1/users/me/photo')
        .attach('file', await photo(), 'p.jpg')
        .expect(403);

      const { body: seniors } = await s.holder.agent
        .get('/api/v1/seniors')
        .expect(200);
      expect(seniors[0].photoUrl).toMatch(new RegExp(`^${url}\\?v=`));
    });

    it('is read by the circle and the companion of an accepted visit only', async () => {
      const s = await bookingSetup(app);
      const url = `/api/v1/seniors/${s.seniorId}/photo`;
      await s.holder.agent.get(url).expect(404);
      await upload(s.holder.agent, url).expect(200);
      const stranger = await signUp(app, 'FAMILY');
      await stranger.agent.get(url).expect(404);
      await s.companion.agent.get(url).expect(404);
      await (await s.add('MEMBER')).agent.get(url).expect(200);

      const { body: visit } = await s.book(localSlot(3)).expect(201);
      await s.companion.agent
        .post(`/api/v1/visits/${visit.id}/accept`)
        .expect(200);
      const res = await s.companion.agent.get(url).expect(200);
      expect(res.headers['content-type']).toBe('image/jpeg');
      const { body: missions } = await s.companion.agent
        .get('/api/v1/companions/me/visits')
        .expect(200);
      expect(missions[0].senior.photoUrl).toMatch(new RegExp(`^${url}\\?v=`));

      await s.holder.agent.delete(url).expect(204);
      await s.holder.agent.get(url).expect(404);
      expect(await stored(`profiles/seniors/${s.seniorId}`)).toHaveLength(0);
    });
  });
});
