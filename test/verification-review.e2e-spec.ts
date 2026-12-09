import type { INestApplication } from '@nestjs/common';
import sharp from 'sharp';
import { PrismaService } from '../src/core/prisma/prisma.service.js';
import { adminAgent, createTestApp, resetDatabase, signUp } from './app.js';

const REQUIRED = [
  'ID_CARD',
  'PROOF_OF_ADDRESS',
  'CRIMINAL_RECORD',
  'CV',
  'REFERENCE',
];
const pdf = (text: string) => Buffer.from(`%PDF-1.7\n${text}`);
const face = () =>
  sharp({
    create: { width: 600, height: 600, channels: 3, background: '#33465a' },
  })
    .jpeg()
    .toBuffer();

describe('verification review (e2e)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createTestApp();
  });
  beforeEach(() => resetDatabase(app));
  afterAll(() => app.close());

  /** A companion who sent the five required documents (status PENDING). */
  async function pendingCompanion(withPhoto = true) {
    const c = await signUp(app, 'COMPANION', 'Julienne');
    if (withPhoto)
      await c.agent
        .put('/api/v1/users/me/photo')
        .attach('file', await face(), 'face.jpg')
        .expect(200);
    await c.agent
      .put('/api/v1/companions/me')
      .send({ city: 'Cotonou', languages: ['fr'] })
      .expect(200);
    for (const type of REQUIRED)
      await c.agent
        .post('/api/v1/companions/me/documents')
        .field('type', type)
        .attach('file', pdf(type), `${type}.pdf`)
        .expect(201);
    const profile = await app
      .get(PrismaService)
      .companionProfile.findUniqueOrThrow({ where: { userId: c.id } });
    return {
      ...c,
      companionId: profile.id,
      base: `/api/v1/admin/verifications/${profile.id}`,
    };
  }

  async function acceptAll(
    ops: Awaited<ReturnType<typeof adminAgent>>,
    base: string,
  ) {
    const { body } = await ops.agent
      .get('/api/v1/admin/verifications?status=PENDING')
      .expect(200);
    for (const doc of body[0].documents)
      await ops.agent
        .post(`${base}/documents/${doc.id}`)
        .send({ decision: 'ACCEPT' })
        .expect(200);
  }

  it('OPS sees the queue', async () => {
    const c = await pendingCompanion();
    const ops = await adminAgent(app, ['OPS']);
    const { body } = await ops.agent
      .get('/api/v1/admin/verifications?status=PENDING')
      .expect(200);
    expect(body).toHaveLength(1);
    expect(body[0]).toMatchObject({
      companionId: c.companionId,
      firstName: 'Julienne',
      city: 'Cotonou',
    });
    expect(body[0].documents).toHaveLength(5);
    expect(body[0].photoUrl).toMatch(/^\/api\/v1\/users\/.+\/photo\?v=/);
    await ops.agent.get(body[0].photoUrl as string).expect(200);
  });

  it('verify needs a profile photo', async () => {
    const c = await pendingCompanion(false);
    const ops = await adminAgent(app, ['OPS']);
    await acceptAll(ops, c.base);
    const res = await ops.agent
      .post(c.base)
      .send({ decision: 'VERIFY' })
      .expect(409);
    expect(res.body.message).toBe('A profile photo is required');
  });

  it('reading a file returns it and is audited', async () => {
    const c = await pendingCompanion();
    const ops = await adminAgent(app, ['OPS']);
    const { body } = await ops.agent.get(
      '/api/v1/admin/verifications?status=PENDING',
    );
    const cv = body[0].documents.find((d: { type: string }) => d.type === 'CV');
    const res = await ops.agent
      .get(`${c.base}/documents/${cv.id}/file`)
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (d: Buffer) => chunks.push(d));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['cache-control']).toBe('no-store');
    expect((res.body as Buffer).toString()).toBe('%PDF-1.7\nCV');
    const audit = await app.get(PrismaService).auditLog.findMany({
      where: { action: 'verification.document.read' },
    });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ actorId: ops.id, entityId: cv.id });
  });

  it('a document of another companion is 404', async () => {
    const a = await pendingCompanion();
    const ops = await adminAgent(app, ['OPS']);
    const { body } = await ops.agent.get(
      '/api/v1/admin/verifications?status=PENDING',
    );
    const other = await signUp(app, 'COMPANION');
    await other.agent
      .put('/api/v1/companions/me')
      .send({ city: 'Cotonou', languages: ['fr'] });
    const otherId = (
      await app
        .get(PrismaService)
        .companionProfile.findUniqueOrThrow({ where: { userId: other.id } })
    ).id;
    await ops.agent
      .get(
        `/api/v1/admin/verifications/${otherId}/documents/${body[0].documents[0].id}/file`,
      )
      .expect(404);
    expect(a).toBeTruthy();
  });

  it('verify needs every required document accepted', async () => {
    const c = await pendingCompanion();
    const ops = await adminAgent(app, ['OPS']);
    const res = await ops.agent
      .post(c.base)
      .send({ decision: 'VERIFY' })
      .expect(409);
    expect(res.body.message).toBe('All required documents must be accepted');
  });

  it('a verified companion appears to families, audited', async () => {
    const c = await pendingCompanion();
    const ops = await adminAgent(app, ['OPS']);
    await acceptAll(ops, c.base);
    await ops.agent.post(c.base).send({ decision: 'VERIFY' }).expect(200);
    const family = await signUp(app, 'FAMILY');
    const { body } = await family.agent.get('/api/v1/companions').expect(200);
    expect(body.map((x: { id: string }) => x.id)).toEqual([c.companionId]);
    const audit = await app.get(PrismaService).auditLog.count({
      where: {
        action: 'companion.verification.verify',
        entityId: c.companionId,
      },
    });
    expect(audit).toBe(1);
  });

  it('reject needs a reason, and the companion sees it', async () => {
    const c = await pendingCompanion();
    const ops = await adminAgent(app, ['OPS']);
    await ops.agent.post(c.base).send({ decision: 'REJECT' }).expect(400);
    await ops.agent
      .post(c.base)
      .send({ decision: 'REJECT', reason: 'Casier illisible' })
      .expect(200);
    const { body } = await c.agent.get('/api/v1/companions/me');
    expect(body.verificationStatus).toBe('REJECTED');
  });

  it('a rejected document needs a reason and goes back to missing', async () => {
    const c = await pendingCompanion();
    const ops = await adminAgent(app, ['OPS']);
    const { body } = await ops.agent.get(
      '/api/v1/admin/verifications?status=PENDING',
    );
    const cv = body[0].documents.find((d: { type: string }) => d.type === 'CV');
    await ops.agent
      .post(`${c.base}/documents/${cv.id}`)
      .send({ decision: 'REJECT' })
      .expect(400);
    await ops.agent
      .post(`${c.base}/documents/${cv.id}`)
      .send({ decision: 'REJECT', reason: 'Flou' })
      .expect(200);
    const me = await c.agent.get('/api/v1/companions/me');
    expect(me.body.missingDocuments).toEqual(['CV']);
  });

  it('a SUPPORT-only admin gets 403', async () => {
    await pendingCompanion();
    const support = await adminAgent(app, ['SUPPORT']);
    await support.agent
      .get('/api/v1/admin/verifications?status=PENDING')
      .expect(403);
  });

  it('suspend hides the companion and ends their sessions', async () => {
    const c = await pendingCompanion();
    const ops = await adminAgent(app, ['OPS']);
    await acceptAll(ops, c.base);
    await ops.agent.post(c.base).send({ decision: 'VERIFY' }).expect(200);
    await ops.agent
      .post(c.base)
      .send({ decision: 'SUSPEND', reason: 'Plainte' })
      .expect(200);
    const family = await signUp(app, 'FAMILY');
    expect((await family.agent.get('/api/v1/companions')).body).toHaveLength(0);
    const active = await app.get(PrismaService).refreshToken.count({
      where: { userId: c.id, revokedAt: null },
    });
    expect(active).toBe(0);
  });

  it('decisions follow the status rules', async () => {
    const c = await pendingCompanion();
    const ops = await adminAgent(app, ['OPS']);
    await ops.agent
      .post(c.base)
      .send({ decision: 'SUSPEND', reason: 'x' })
      .expect(409);
  });
});
