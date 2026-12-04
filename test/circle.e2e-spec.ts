import type { INestApplication } from '@nestjs/common';
import { PrismaService } from '../src/core/prisma/prisma.service.js';
import type { CircleRole } from '../src/generated/prisma/client.js';
import { createTestApp, resetDatabase, signUp } from './app.js';

describe('family circle (e2e)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createTestApp();
  });
  beforeEach(() => resetDatabase(app));
  afterAll(() => app.close());

  /** Holder with a senior, plus members added straight in the database. */
  async function circle() {
    const holder = await signUp(app, 'FAMILY', 'Nadège');
    const { body: senior } = await holder.agent
      .post('/api/v1/seniors')
      .send({ firstName: 'Afiavi', lastName: 'Adjovi', city: 'Cotonou' })
      .expect(201);
    const prisma = app.get(PrismaService);
    const { id: circleId } = await prisma.careCircle.findUniqueOrThrow({
      where: { seniorId: senior.id },
    });
    const add = async (role: CircleRole, userRole: 'FAMILY' | 'SENIOR') => {
      const user = await signUp(app, userRole);
      await prisma.circleMember.create({
        data: { circleId, userId: user.id, role },
      });
      if (role === 'SENIOR')
        await prisma.seniorProfile.update({
          where: { id: senior.id },
          data: { userId: user.id },
        });
      return user;
    };
    const base = `/api/v1/seniors/${senior.id}`;
    return { holder, senior, base, add, prisma };
  }

  it('members see the circle, people who left are hidden', async () => {
    const { holder, base, add } = await circle();
    const member = await add('MEMBER', 'FAMILY');
    const leaver = await add('MEMBER', 'FAMILY');
    await leaver.agent.delete(`${base}/members/${leaver.id}`).expect(204);
    const { body } = await member.agent.get(`${base}/circle`).expect(200);
    expect(body).toMatchObject({ shareMode: 'EQUAL', holderId: holder.id });
    expect(
      body.members.map((m: { userId: string }) => m.userId).sort(),
    ).toEqual([holder.id, member.id].sort());
    expect(body.members[0]).toHaveProperty('phone');
  });

  it('holder sets share mode and a fixed share', async () => {
    const { holder, base, add } = await circle();
    const member = await add('MEMBER', 'FAMILY');
    await holder.agent
      .patch(`${base}/circle`)
      .send({ shareMode: 'FIXED' })
      .expect(200);
    await holder.agent
      .patch(`${base}/members/${member.id}`)
      .send({ fixedShareXof: 7000, canSeeWellbeing: false })
      .expect(200);
    const { body } = await holder.agent.get(`${base}/circle`).expect(200);
    expect(body.shareMode).toBe('FIXED');
    expect(
      body.members.find((m: { userId: string }) => m.userId === member.id),
    ).toMatchObject({ fixedShareXof: 7000, canSeeWellbeing: false });
  });

  it('refuses a negative share', async () => {
    const { holder, base, add } = await circle();
    const member = await add('MEMBER', 'FAMILY');
    await holder.agent
      .patch(`${base}/members/${member.id}`)
      .send({ fixedShareXof: -5 })
      .expect(400);
  });

  it('a member leaves but cannot remove someone else', async () => {
    const { base, add } = await circle();
    const a = await add('MEMBER', 'FAMILY');
    const b = await add('MEMBER', 'FAMILY');
    await a.agent.delete(`${base}/members/${b.id}`).expect(403);
    await a.agent.delete(`${base}/members/${a.id}`).expect(204);
    await a.agent.get(base).expect(404);
  });

  it('members cannot change settings', async () => {
    const { base, add } = await circle();
    const member = await add('MEMBER', 'FAMILY');
    await member.agent
      .patch(`${base}/circle`)
      .send({ shareMode: 'FREE' })
      .expect(403);
  });

  it('the holder cannot leave or be removed', async () => {
    const { holder, base } = await circle();
    const res = await holder.agent
      .delete(`${base}/members/${holder.id}`)
      .expect(409);
    expect(res.body.message).toBe('The holder cannot leave the circle');
  });

  it('removing the senior account unlinks the profile', async () => {
    const { holder, base, add, senior, prisma } = await circle();
    const own = await add('SENIOR', 'SENIOR');
    await holder.agent.delete(`${base}/members/${own.id}`).expect(204);
    const profile = await prisma.seniorProfile.findUniqueOrThrow({
      where: { id: senior.id },
    });
    expect(profile.userId).toBeNull();
  });

  it('removing an unknown member is 404', async () => {
    const { holder, base } = await circle();
    const stranger = await signUp(app, 'FAMILY');
    await holder.agent.delete(`${base}/members/${stranger.id}`).expect(404);
  });

  it('non-members get 404', async () => {
    const { base } = await circle();
    const stranger = await signUp(app, 'FAMILY');
    await stranger.agent.get(`${base}/circle`).expect(404);
  });
});
