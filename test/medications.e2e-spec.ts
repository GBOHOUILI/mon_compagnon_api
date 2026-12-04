import type { INestApplication } from '@nestjs/common';
import { PrismaService } from '../src/core/prisma/prisma.service.js';
import type { CircleRole } from '../src/generated/prisma/client.js';
import { createTestApp, resetDatabase, signUp } from './app.js';

const amlodipine = {
  name: 'Amlodipine 5 mg',
  instructions: 'Un comprimé avec le repas',
  times: ['20:00', '08:00'],
};

describe('medications (e2e)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createTestApp();
  });
  beforeEach(() => resetDatabase(app));
  afterAll(() => app.close());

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
    const add = async (
      role: CircleRole,
      userRole: 'FAMILY' | 'SENIOR',
      canSeeWellbeing = true,
    ) => {
      const user = await signUp(app, userRole);
      await prisma.circleMember.create({
        data: { circleId, userId: user.id, role, canSeeWellbeing },
      });
      return user;
    };
    const base = `/api/v1/seniors/${senior.id}/medications`;
    return { holder, senior, base, add, prisma };
  }

  it('a member adds a medication, stored encrypted, times sorted', async () => {
    const { holder, base, prisma } = await circle();
    const res = await holder.agent.post(base).send(amlodipine).expect(201);
    expect(res.body).toMatchObject({
      name: 'Amlodipine 5 mg',
      times: ['08:00', '20:00'],
      active: true,
    });
    const raw = await prisma.$queryRaw<{ name_enc: Buffer }[]>`
      SELECT name_enc FROM care.medications`;
    expect(raw[0].name_enc.toString('latin1')).not.toContain('Amlodipine');
  });

  it('members update and stop a medication', async () => {
    const { holder, base, add } = await circle();
    const member = await add('MEMBER', 'FAMILY');
    const { body: med } = await holder.agent
      .post(base)
      .send(amlodipine)
      .expect(201);
    await member.agent
      .patch(`${base}/${med.id}`)
      .send({ instructions: 'Le soir seulement', times: ['20:00'] })
      .expect(200);
    await member.agent.delete(`${base}/${med.id}`).expect(204);
    const { body } = await holder.agent.get(base).expect(200);
    expect(body).toEqual([
      expect.objectContaining({
        instructions: 'Le soir seulement',
        times: ['20:00'],
        active: false,
      }),
    ]);
  });

  it('the senior reads but cannot write', async () => {
    const { holder, base, add } = await circle();
    const own = await add('SENIOR', 'SENIOR');
    const { body: med } = await holder.agent
      .post(base)
      .send(amlodipine)
      .expect(201);
    expect((await own.agent.get(base).expect(200)).body).toHaveLength(1);
    await own.agent.post(base).send(amlodipine).expect(403);
    await own.agent
      .patch(`${base}/${med.id}`)
      .send({ times: ['09:00'] })
      .expect(403);
    await own.agent.delete(`${base}/${med.id}`).expect(403);
  });

  it('every read is audited', async () => {
    const { holder, base, senior, prisma } = await circle();
    await holder.agent.get(base).expect(200);
    await holder.agent.get(base).expect(200);
    const rows = await prisma.auditLog.findMany({
      where: { action: 'health.medications.read' },
    });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ actorId: holder.id, entityId: senior.id });
  });

  it('invalid times are 400', async () => {
    const { holder, base } = await circle();
    for (const times of [
      [],
      ['8h'],
      ['08:00', '08:00'],
      Array(9).fill('08:00'),
      ['25:00'],
    ])
      await holder.agent
        .post(base)
        .send({ ...amlodipine, times })
        .expect(400);
    await holder.agent
      .post(base)
      .send({ ...amlodipine, name: 'x'.repeat(121) })
      .expect(400);
  });

  it('a companion or an outsider gets 404', async () => {
    const { base } = await circle();
    for (const role of ['COMPANION', 'FAMILY'] as const) {
      const u = await signUp(app, role);
      await u.agent.get(base).expect(404);
      await u.agent.post(base).send(amlodipine).expect(404);
    }
  });

  it('a medication of another senior is 404', async () => {
    const a = await circle();
    const { body: med } = await a.holder.agent
      .post(a.base)
      .send(amlodipine)
      .expect(201);
    const b = await circle();
    await b.holder.agent
      .patch(`${b.base}/${med.id}`)
      .send({ times: ['09:00'] })
      .expect(404);
  });

  it('a member with canSeeWellbeing=false still manages medications', async () => {
    const { base, add } = await circle();
    const member = await add('MEMBER', 'FAMILY', false);
    await member.agent.post(base).send(amlodipine).expect(201);
    expect((await member.agent.get(base).expect(200)).body).toHaveLength(1);
  });
});
