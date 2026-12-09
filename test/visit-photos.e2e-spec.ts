import type { INestApplication } from '@nestjs/common';
import { readdir } from 'node:fs/promises';
import {
  FILE_STORAGE,
  type FileStorage,
} from '../src/core/storage/file-storage.js';
import { MAX_UPLOAD_BYTES } from '../src/core/storage/upload.js';
import { ConsentsService } from '../src/modules/consents/consents.service.js';
import { join } from 'node:path';
import sharp from 'sharp';
import { createTestApp, resetDatabase, signUp } from './app.js';
import {
  bookingSetup,
  localSlot,
  verifiedCompanion,
  visitInProgress,
} from './fixtures.js';

/** Real pictures; the JPEG carries a GPS position, as a phone writes it. */
const picture = () =>
  sharp({
    create: { width: 2400, height: 1600, channels: 3, background: '#c75b39' },
  });
let PNG: Buffer;
let JPEG: Buffer;
const REPORT =
  'Nous avons marché jusqu’au marché de Dantokpa, Maman a bien mangé et a ri.';

/** Files kept for a visit by the local storage. */
async function storedFor(visitId: string): Promise<string[]> {
  return readdir(join(process.env.STORAGE_DIR!, 'visits', visitId)).catch(
    () => [],
  );
}

describe('visit photos (e2e)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createTestApp();
    PNG = await picture().png().toBuffer();
    JPEG = await picture()
      .jpeg()
      .withExif({ IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '6/1 21/1 0/1' } })
      .toBuffer();
  });
  beforeEach(() => resetDatabase(app));
  afterAll(() => app.close());

  async function setup(consent = true) {
    const s = await bookingSetup(app);
    if (consent)
      await s.holder.agent
        .put(`/api/v1/seniors/${s.seniorId}/consents/PHOTOS`)
        .expect(204);
    const visit = await visitInProgress(s);
    const url = `/api/v1/visits/${visit.id}/photos`;
    const upload = (
      data: Buffer = PNG,
      name = 'photo.png',
      agent = s.companion.agent,
    ) => agent.post(url).attach('file', data, name);
    const complete = () =>
      s.companion.agent
        .post(`/api/v1/visits/${visit.id}/complete`)
        .send({ report: REPORT });
    return { ...s, visit, url, upload, complete };
  }

  it('stores a photo the circle and the companion read back', async () => {
    const s = await setup();
    const { body } = await s.upload().expect(201);
    expect(Object.keys(body).sort()).toEqual(['createdAt', 'id']);
    const row = await s.prisma.visitPhoto.findUniqueOrThrow({
      where: { id: body.id },
    });
    expect(row).toMatchObject({
      visitId: s.visit.id,
      contentType: 'image/jpeg',
    });
    expect(row.sizeBytes).toBeLessThan(PNG.length);

    const senior = await s.add('SENIOR', 'SENIOR');
    for (const agent of [s.holder.agent, senior.agent, s.companion.agent]) {
      const res = await agent.get(`${s.url}/${body.id}`).expect(200);
      expect(res.body.length).toBe(row.sizeBytes);
      expect(res.headers['content-type']).toBe('image/jpeg');
      expect(res.headers['cache-control']).toBe('private, no-store');
    }
  });

  it('re-encodes a phone JPEG: 1600 px at most, no position left', async () => {
    const s = await setup();
    const { body } = await s.upload(JPEG, 'p.jpg').expect(201);
    const res = await s.holder.agent.get(`${s.url}/${body.id}`).expect(200);
    expect(res.headers['content-type']).toBe('image/jpeg');
    const meta = await sharp(res.body as Buffer).metadata();
    expect(meta).toMatchObject({ width: 1600, height: 1067 });
    expect(meta.exif).toBeUndefined();
  });

  it('refuses bytes that only look like a picture', async () => {
    const s = await setup();
    const res = await s
      .upload(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 8, 7]), 'p.jpg')
      .expect(400);
    expect(res.body.message).toBe('Unreadable image');
    expect(await storedFor(s.visit.id)).toEqual([]);
  });

  it('refuses a photo without the senior’s consent', async () => {
    const s = await setup(false);
    const res = await s.upload().expect(409);
    expect(res.body.message).toBe('No photo consent');
    expect(await storedFor(s.visit.id)).toEqual([]);
  });

  it('refuses a photo outside a visit in progress', async () => {
    const s = await setup();
    const { body: later } = await s.book(localSlot(5)).expect(201);
    await s.companion.agent
      .post(`/api/v1/visits/${later.id}/accept`)
      .expect(200);
    const confirmed = await s.companion.agent
      .post(`/api/v1/visits/${later.id}/photos`)
      .attach('file', PNG, 'p.png')
      .expect(409);
    expect(confirmed.body.message).toBe('Visit is not in progress');

    await s.complete().expect(200);
    const done = await s.upload().expect(409);
    expect(done.body.message).toBe('Visit is not in progress');
  });

  it('another companion cannot add a photo', async () => {
    const s = await setup();
    const other = await verifiedCompanion(app, 'Autre');
    const res = await s.upload(PNG, 'p.png', other.agent).expect(404);
    expect(res.body.message).toBe('Visit not found');
  });

  it('refuses what is not an image, whatever its name, and stores nothing', async () => {
    const s = await setup();
    for (const data of [
      Buffer.from('%PDF-1.7\nscan'),
      Buffer.from('just some text'),
    ]) {
      const res = await s.upload(data, 'a.jpg').expect(400);
      expect(res.body.message).toBe('File must be a JPEG or PNG');
    }
    const none = await s.companion.agent.post(s.url).expect(400);
    expect(none.body.message).toBe('file is required');
    expect(await s.prisma.visitPhoto.count()).toBe(0);
    expect(await storedFor(s.visit.id)).toEqual([]);
  });

  it('keeps five photos at most', async () => {
    const s = await setup();
    for (let i = 0; i < 5; i += 1) await s.upload().expect(201);
    const res = await s.upload().expect(409);
    expect(res.body.message).toBe('Too many photos');
    expect(await s.prisma.visitPhoto.count()).toBe(5);
    expect(await storedFor(s.visit.id)).toHaveLength(5);
  });

  it('two photos sent together for the last place leave five', async () => {
    const s = await setup();
    for (let i = 0; i < 4; i += 1) await s.upload().expect(201);
    const both = await Promise.all([s.upload(), s.upload()]);
    expect(both.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 409]);
    expect(await s.prisma.visitPhoto.count()).toBe(5);
    expect(await storedFor(s.visit.id)).toHaveLength(5);
  });

  it('hides a photo from anyone outside the visit', async () => {
    const s = await setup();
    const { body } = await s.upload().expect(201);
    const stranger = await signUp(app, 'FAMILY');
    const other = await verifiedCompanion(app, 'Autre');
    for (const agent of [stranger.agent, other.agent]) {
      const res = await agent.get(`${s.url}/${body.id}`).expect(404);
      expect(res.body.message).toBe('Photo not found');
    }
    // One companion cannot be in two visits at once: the other visit's
    // photo is written straight to the table.
    const { body: later } = await s.book(localSlot(5)).expect(201);
    const elsewhere = await s.prisma.visitPhoto.create({
      data: {
        visitId: later.id,
        storageKey: `visits/${later.id}/x`,
        contentType: 'image/png',
        sizeBytes: 1,
      },
    });
    await s.holder.agent.get(`${s.url}/${elsewhere.id}`).expect(404);
    await s.companion.agent.delete(`${s.url}/${elsewhere.id}`).expect(404);
    expect(await s.prisma.visitPhoto.count()).toBe(2);
  });

  it('lets the companion remove a photo until the visit ends', async () => {
    const s = await setup();
    const { body: a } = await s.upload().expect(201);
    const { body: b } = await s.upload().expect(201);
    const other = await verifiedCompanion(app, 'Autre');
    await other.agent.delete(`${s.url}/${a.id}`).expect(404);
    await s.companion.agent.delete(`${s.url}/${a.id}`).expect(204);
    await s.holder.agent.get(`${s.url}/${a.id}`).expect(404);
    expect(await storedFor(s.visit.id)).toHaveLength(1);

    await s.complete().expect(200);
    const res = await s.companion.agent.delete(`${s.url}/${b.id}`).expect(409);
    expect(res.body.message).toBe('Visit is not in progress');
    await s.holder.agent.get(`${s.url}/${b.id}`).expect(200);
  });

  it('lists the photos with the report, oldest first', async () => {
    const s = await setup();
    const { body: a } = await s.upload().expect(201);
    const { body: b } = await s.upload(JPEG, 'p.jpg').expect(201);
    await s.complete().expect(200);
    const { body } = await s.holder.agent
      .get(`/api/v1/visits/${s.visit.id}/report`)
      .expect(200);
    expect(body.photos).toEqual([
      { id: a.id, createdAt: a.createdAt },
      { id: b.id, createdAt: b.createdAt },
    ]);
  });

  it('tells the companion whether photos are allowed and which are sent', async () => {
    const s = await setup();
    const { body: a } = await s.upload().expect(201);
    const mine = async () =>
      (await s.companion.agent.get('/api/v1/companions/me/visits').expect(200))
        .body as { id: string; photoConsent: boolean; photos: unknown[] }[];
    const during = (await mine()).find((v) => v.id === s.visit.id)!;
    expect(during.photoConsent).toBe(true);
    expect(during.photos).toEqual([{ id: a.id }]);

    await s.complete().expect(200);
    const after = (await mine()).find((v) => v.id === s.visit.id)!;
    expect(after.photos).toEqual([]);

    const without = await setup(false);
    const { body } = await without.companion.agent
      .get('/api/v1/companions/me/visits')
      .expect(200);
    expect(body[0]).toMatchObject({ photoConsent: false, photos: [] });
  });

  describe('consent withdrawal', () => {
    const consent = (s: { seniorId: string }, type = 'PHOTOS') =>
      `/api/v1/seniors/${s.seniorId}/consents/${type}`;

    it('deletes every photo of the senior, rows and files', async () => {
      const s = await setup();
      await s.upload().expect(201);
      const { body: kept } = await s.upload(JPEG, 'p.jpg').expect(201);
      await s.complete().expect(200);

      await s.holder.agent.delete(consent(s, 'WELLBEING')).expect(204);
      expect(await s.prisma.visitPhoto.count()).toBe(2);

      await s.holder.agent.delete(consent(s)).expect(204);
      expect(await s.prisma.visitPhoto.count()).toBe(0);
      expect(await storedFor(s.visit.id)).toEqual([]);
      const { body } = await s.holder.agent
        .get(`/api/v1/visits/${s.visit.id}/report`)
        .expect(200);
      expect(body.photos).toEqual([]);
      await s.holder.agent.get(`${s.url}/${kept.id}`).expect(404);
    });

    it('during a visit: no more photo, and the visit still ends', async () => {
      const s = await setup();
      await s.upload().expect(201);
      const senior = await s.add('SENIOR', 'SENIOR');
      await senior.agent.delete(consent(s)).expect(204);
      expect(await s.prisma.visitPhoto.count()).toBe(0);
      const res = await s.upload().expect(409);
      expect(res.body.message).toBe('No photo consent');
      const { body } = await s.complete().expect(200);
      expect(body.status).toBe('DONE');
    });

    it('leaves the photos of another senior', async () => {
      const s = await setup();
      await s.upload().expect(201);
      const other = await setup();
      await other.upload().expect(201);
      await other.holder.agent.delete(consent(other)).expect(204);
      expect(
        await s.prisma.visitPhoto.count({ where: { visitId: s.visit.id } }),
      ).toBe(1);
      expect(await storedFor(s.visit.id)).toHaveLength(1);
      expect(await storedFor(other.visit.id)).toEqual([]);
    });

    it('a storage failure hides the photos at once and a second try finishes', async () => {
      const s = await setup();
      const { body: a } = await s.upload().expect(201);
      await s.upload().expect(201);
      await s.complete().expect(200);
      const storage = app.get<FileStorage>(FILE_STORAGE);
      const broken = vi
        .spyOn(storage, 'delete')
        .mockRejectedValueOnce(new Error('storage down'));
      await s.holder.agent.delete(consent(s)).expect(500);
      broken.mockRestore();

      await s.holder.agent.get(`${s.url}/${a.id}`).expect(404);
      await s.companion.agent.get(`${s.url}/${a.id}`).expect(404);
      const { body } = await s.holder.agent
        .get(`/api/v1/visits/${s.visit.id}/report`)
        .expect(200);
      expect(body.photos).toEqual([]);

      await s.holder.agent.delete(consent(s)).expect(204);
      expect(await s.prisma.visitPhoto.count()).toBe(0);
      expect(await storedFor(s.visit.id)).toEqual([]);
    });

    it('withdrawn while a photo is being stored: the photo does not stay', async () => {
      const s = await setup(false);
      // Consent seen as given when the upload starts, gone when it ends.
      const seen = vi
        .spyOn(app.get(ConsentsService), 'isActive')
        .mockResolvedValueOnce(true);
      const res = await s.upload().expect(409);
      seen.mockRestore();
      expect(res.body.message).toBe('No photo consent');
      expect(await s.prisma.visitPhoto.count()).toBe(0);
      expect(await storedFor(s.visit.id)).toEqual([]);
    });
  });

  it('a removal whose file cannot be deleted can be tried again', async () => {
    const s = await setup();
    const { body: a } = await s.upload().expect(201);
    const broken = vi
      .spyOn(app.get<FileStorage>(FILE_STORAGE), 'delete')
      .mockRejectedValueOnce(new Error('storage down'));
    await s.companion.agent.delete(`${s.url}/${a.id}`).expect(500);
    broken.mockRestore();
    await s.companion.agent.delete(`${s.url}/${a.id}`).expect(204);
    expect(await storedFor(s.visit.id)).toEqual([]);
  });

  it('refuses a file over 5 MiB', async () => {
    const s = await setup();
    const big = Buffer.concat([PNG, Buffer.alloc(MAX_UPLOAD_BYTES)]);
    await s.upload(big).expect(413);
    expect(await storedFor(s.visit.id)).toEqual([]);
  });

  it('a plain member of the circle reads the photo, a removed one does not', async () => {
    const s = await setup();
    const { body: a } = await s.upload().expect(201);
    const member = await s.add('MEMBER');
    await member.agent.get(`${s.url}/${a.id}`).expect(200);
    await s.prisma.circleMember.deleteMany({ where: { userId: member.id } });
    await member.agent.get(`${s.url}/${a.id}`).expect(404);
  });
});
