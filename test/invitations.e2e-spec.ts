import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/core/prisma/prisma.service.js';
import { createTestApp, resetDatabase, signUp } from './app.js';

describe('circle invitations (e2e)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createTestApp();
  });
  beforeEach(() => resetDatabase(app));
  afterAll(() => app.close());

  async function holderWithSenior() {
    const holder = await signUp(app, 'FAMILY', 'Nadège');
    const { body: senior } = await holder.agent
      .post('/api/v1/seniors')
      .send({ firstName: 'Afiavi', lastName: 'Adjovi', city: 'Cotonou' })
      .expect(201);
    const base = `/api/v1/seniors/${senior.id}`;
    const invite = async (role: 'MEMBER' | 'SENIOR' = 'MEMBER') =>
      (
        await holder.agent
          .post(`${base}/invitations`)
          .send({ contact: '+22901 97 11 22 33', role })
          .expect(201)
      ).body as { id: string; token: string; url: string; expiresAt: string };
    return { holder, senior, base, invite };
  }

  it('a relative joins through the link', async () => {
    const { holder, base, invite } = await holderWithSenior();
    const inv = await invite();
    expect(inv.url).toBe(`http://localhost:3000/invitation/${inv.token}`);
    const preview = await request(app.getHttpServer())
      .get(`/api/v1/invitations/${inv.token}`)
      .expect(200);
    expect(preview.body).toMatchObject({
      seniorFirstName: 'Afiavi',
      inviterFirstName: 'Nadège',
      role: 'MEMBER',
    });
    const brother = await signUp(app, 'FAMILY');
    await brother.agent
      .post(`/api/v1/invitations/${inv.token}/accept`)
      .expect(200);
    const { body } = await holder.agent.get(`${base}/circle`).expect(200);
    expect(body.members.map((m: { userId: string }) => m.userId)).toContain(
      brother.id,
    );
  });

  it('the token is single-use', async () => {
    const { invite } = await holderWithSenior();
    const inv = await invite();
    const a = await signUp(app, 'FAMILY');
    const b = await signUp(app, 'FAMILY');
    await a.agent.post(`/api/v1/invitations/${inv.token}/accept`).expect(200);
    const res = await b.agent
      .post(`/api/v1/invitations/${inv.token}/accept`)
      .expect(410);
    expect(res.body.message).toBe('Invitation no longer valid');
  });

  it('two simultaneous accepts make one member', async () => {
    const { invite } = await holderWithSenior();
    const inv = await invite();
    const a = await signUp(app, 'FAMILY');
    const b = await signUp(app, 'FAMILY');
    const codes = (
      await Promise.all([
        a.agent.post(`/api/v1/invitations/${inv.token}/accept`),
        b.agent.post(`/api/v1/invitations/${inv.token}/accept`),
      ])
    ).map((r) => r.status);
    expect(codes.sort((x, y) => x - y)).toEqual([200, 410]);
  });

  it('expires after 7 days', async () => {
    const { invite } = await holderWithSenior();
    const inv = await invite();
    const days = (new Date(inv.expiresAt).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.99);
    expect(days).toBeLessThanOrEqual(7);
    await app.get(PrismaService).circleInvitation.update({
      where: { id: inv.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await request(app.getHttpServer())
      .get(`/api/v1/invitations/${inv.token}`)
      .expect(410);
    const u = await signUp(app, 'FAMILY');
    await u.agent.post(`/api/v1/invitations/${inv.token}/accept`).expect(410);
  });

  it('revoked invitations are dead and leave the pending list', async () => {
    const { holder, base, invite } = await holderWithSenior();
    const inv = await invite();
    const pending = await holder.agent.get(`${base}/invitations`).expect(200);
    expect(pending.body).toHaveLength(1);
    expect(pending.body[0]).not.toHaveProperty('token');
    await holder.agent.delete(`${base}/invitations/${inv.id}`).expect(204);
    expect((await holder.agent.get(`${base}/invitations`)).body).toHaveLength(
      0,
    );
    const u = await signUp(app, 'FAMILY');
    await u.agent.post(`/api/v1/invitations/${inv.token}/accept`).expect(410);
  });

  it('an existing member, or the holder, cannot accept', async () => {
    const { holder, invite } = await holderWithSenior();
    const inv = await invite();
    await holder.agent
      .post(`/api/v1/invitations/${inv.token}/accept`)
      .expect(409);
  });

  it('only the holder invites', async () => {
    const { base, invite } = await holderWithSenior();
    const inv = await invite();
    const m = await signUp(app, 'FAMILY');
    await m.agent.post(`/api/v1/invitations/${inv.token}/accept`).expect(200);
    await m.agent
      .post(`${base}/invitations`)
      .send({ contact: '+2290197112233', role: 'MEMBER' })
      .expect(403);
  });

  it('a SENIOR invitation links the senior account', async () => {
    const { base, invite } = await holderWithSenior();
    const inv = await invite('SENIOR');
    const own = await signUp(app, 'SENIOR');
    await own.agent.post(`/api/v1/invitations/${inv.token}/accept`).expect(200);
    const { body } = await own.agent.get(base).expect(200);
    expect(body).toMatchObject({ hasAccount: true, myRole: 'SENIOR' });
  });

  it('one senior account per profile', async () => {
    const { holder, base, invite } = await holderWithSenior();
    const inv = await invite('SENIOR');
    await holder.agent
      .post(`${base}/invitations`)
      .send({ contact: '+2290197112234', role: 'SENIOR' })
      .expect(409);
    const own = await signUp(app, 'SENIOR');
    await own.agent.post(`/api/v1/invitations/${inv.token}/accept`).expect(200);
    await holder.agent
      .post(`${base}/invitations`)
      .send({ contact: '+2290197112234', role: 'SENIOR' })
      .expect(409);
  });

  it('role mismatch is refused', async () => {
    const { invite } = await holderWithSenior();
    const member = await invite('MEMBER');
    const companion = await signUp(app, 'COMPANION');
    await companion.agent
      .post(`/api/v1/invitations/${member.token}/accept`)
      .expect(403);
    const seniorInv = await invite('SENIOR');
    const family = await signUp(app, 'FAMILY');
    await family.agent
      .post(`/api/v1/invitations/${seniorInv.token}/accept`)
      .expect(403);
  });

  it('unknown tokens are 404 and only the hash is stored', async () => {
    const { invite } = await holderWithSenior();
    const inv = await invite();
    await request(app.getHttpServer())
      .get('/api/v1/invitations/nope')
      .expect(404);
    const rows = await app.get(PrismaService).circleInvitation.findMany();
    expect(JSON.stringify(rows)).not.toContain(inv.token);
  });
});
