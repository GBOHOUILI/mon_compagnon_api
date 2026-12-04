import type { INestApplication } from '@nestjs/common';
import { readdir } from 'node:fs/promises';
import { PrismaService } from '../src/core/prisma/prisma.service.js';
import { createTestApp, resetDatabase, signUp } from './app.js';

const pdf = (text = 'piece') => Buffer.from(`%PDF-1.7\n${text}`);
const REQUIRED = [
  'ID_CARD',
  'PROOF_OF_ADDRESS',
  'CRIMINAL_RECORD',
  'CV',
  'REFERENCE',
];

async function storedFiles(): Promise<string[]> {
  const entries = await readdir(process.env.STORAGE_DIR!, {
    recursive: true,
    withFileTypes: true,
  });
  return entries.filter((e) => e.isFile()).map((e) => e.name);
}

describe('verification documents (e2e)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createTestApp();
  });
  beforeEach(() => resetDatabase(app));
  afterAll(() => app.close());

  async function companion() {
    const c = await signUp(app, 'COMPANION', 'Julienne');
    await c.agent
      .put('/api/v1/companions/me')
      .send({ city: 'Cotonou', languages: ['fr'] })
      .expect(200);
    const upload = (type: string, data: Buffer, name = 'scan.pdf') =>
      c.agent
        .post('/api/v1/companions/me/documents')
        .field('type', type)
        .attach('file', data, name);
    return { ...c, upload };
  }

  it('uploads a PDF and lists it without content', async () => {
    const c = await companion();
    const res = await c.upload('ID_CARD', pdf()).expect(201);
    expect(res.body).toMatchObject({ type: 'ID_CARD', status: 'RECEIVED' });
    const { body } = await c.agent
      .get('/api/v1/companions/me/documents')
      .expect(200);
    expect(body).toHaveLength(1);
    expect(body[0]).not.toHaveProperty('storageKey');
    const doc = await app
      .get(PrismaService)
      .verificationDocument.findFirstOrThrow();
    expect(doc.contentType).toBe('application/pdf');
  });

  it('takes the type from the bytes, not the name', async () => {
    const c = await companion();
    const png = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1,
    ]);
    await c.upload('PHOTO', png, 'photo.pdf').expect(201);
    const doc = await app
      .get(PrismaService)
      .verificationDocument.findFirstOrThrow();
    expect(doc.contentType).toBe('image/png');
  });

  it('an HTML file named .pdf is refused and nothing stored', async () => {
    const c = await companion();
    const before = (await storedFiles()).length;
    const res = await c
      .upload('CV', Buffer.from('<html><script>alert(1)</script>'))
      .expect(400);
    expect(res.body.message).toBe('File must be a PDF, JPEG or PNG');
    await c.upload('CV', Buffer.alloc(0)).expect(400);
    expect(await app.get(PrismaService).verificationDocument.count()).toBe(0);
    expect((await storedFiles()).length).toBe(before);
  });

  it('a file over 5 MB is 413', async () => {
    const c = await companion();
    const big = Buffer.concat([pdf(), Buffer.alloc(5 * 1024 * 1024)]);
    await c.upload('CV', big).expect(413);
  });

  it('a missing file or bad type is 400', async () => {
    const c = await companion();
    await c.agent
      .post('/api/v1/companions/me/documents')
      .field('type', 'CV')
      .expect(400);
    await c.upload('PASSPORT', pdf()).expect(400);
  });

  it('re-uploading a type replaces the previous file', async () => {
    const c = await companion();
    await c.upload('CV', pdf('v1')).expect(201);
    const files = (await storedFiles()).length;
    await c.upload('CV', pdf('v2')).expect(201);
    expect(await app.get(PrismaService).verificationDocument.count()).toBe(1);
    expect((await storedFiles()).length).toBe(files);
  });

  it('five required documents make the profile PENDING', async () => {
    const c = await companion();
    for (const type of REQUIRED.slice(0, 4))
      await c.upload(type, pdf()).expect(201);
    expect(
      (await c.agent.get('/api/v1/companions/me')).body.verificationStatus,
    ).toBe('INCOMPLETE');
    await c.upload('REFERENCE', pdf()).expect(201);
    const { body } = await c.agent.get('/api/v1/companions/me');
    expect(body).toMatchObject({
      verificationStatus: 'PENDING',
      missingDocuments: [],
    });
  });

  it('a verified companion stays verified after re-uploading', async () => {
    const c = await companion();
    await app.get(PrismaService).companionProfile.update({
      where: { userId: c.id },
      data: { verificationStatus: 'VERIFIED' },
    });
    await c.upload('PHOTO', pdf()).expect(201);
    expect(
      (await c.agent.get('/api/v1/companions/me')).body.verificationStatus,
    ).toBe('VERIFIED');
  });

  it('uploading before the profile is 409', async () => {
    const c = await signUp(app, 'COMPANION');
    const res = await c.agent
      .post('/api/v1/companions/me/documents')
      .field('type', 'CV')
      .attach('file', pdf(), 'cv.pdf')
      .expect(409);
    expect(res.body.message).toBe('Create your profile first');
  });
});
