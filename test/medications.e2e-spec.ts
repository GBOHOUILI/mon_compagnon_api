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

  it('a senior with an account manages their own medications', async () => {
    const { holder, base, add } = await circle();
    const own = await add('SENIOR', 'SENIOR');
    await holder.agent.post(base).send(amlodipine).expect(201);
    const { body: med } = await own.agent
      .post(base)
      .send(amlodipine)
      .expect(201);
    await own.agent
      .patch(`${base}/${med.id}`)
      .send({ times: ['09:00'] })
      .expect(200);
    await own.agent.delete(`${base}/${med.id}`).expect(204);
    const { body } = await holder.agent.get(base).expect(200);
    expect(
      body.map(
        (m: { id: string; active: boolean }) => m.id === med.id && m.active,
      ),
    ).toEqual([false, false]);
    expect(body.filter((m: { active: boolean }) => m.active)).toHaveLength(1);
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

  describe('intakes', () => {
    const today = new Date().toISOString().slice(0, 10);
    const dayFrom = (n: number) =>
      new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

    async function withMed() {
      const c = await circle();
      const own = await c.add('SENIOR', 'SENIOR');
      const { body: med } = await c.holder.agent
        .post(c.base)
        .send(amlodipine)
        .expect(201);
      const intake = (day = today, time = '08:00') =>
        `${c.base}/${med.id}/intakes/${day}/${time}`;
      return { ...c, own, med, intake };
    }

    it('the senior ticks an intake once, the circle reads it', async () => {
      const { own, holder, base, med, intake, prisma } = await withMed();
      const first = await own.agent.put(intake()).expect(200);
      expect(first.body).toEqual({
        medicationId: med.id,
        day: today,
        time: '08:00',
        takenAt: expect.any(String),
      });
      const again = await own.agent.put(intake()).expect(200);
      expect(again.body.takenAt).toBe(first.body.takenAt);
      expect(await prisma.medicationIntake.count()).toBe(1);

      const { body } = await holder.agent
        .get(`${base}/intakes?date=${today}`)
        .expect(200);
      expect(body).toEqual([first.body]);
      expect(
        (await holder.agent.get(`${base}/intakes?date=${dayFrom(-1)}`)).body,
      ).toEqual([]);
      expect(
        await prisma.auditLog.count({
          where: { action: 'health.intakes.read' },
        }),
      ).toBe(2);
    });

    it('the senior takes a tick back', async () => {
      const { own, base, intake } = await withMed();
      await own.agent.put(intake()).expect(200);
      await own.agent.delete(intake()).expect(204);
      await own.agent.delete(intake()).expect(204);
      expect(
        (await own.agent.get(`${base}/intakes?date=${today}`).expect(200)).body,
      ).toEqual([]);
    });

    it('only the senior ticks', async () => {
      const { holder, add, intake } = await withMed();
      const member = await add('MEMBER', 'FAMILY');
      await holder.agent.put(intake()).expect(403);
      await member.agent.delete(intake()).expect(403);
      const outsider = await signUp(app, 'FAMILY');
      await outsider.agent.put(intake()).expect(404);
    });

    it('refuses a time, a day or a medication that does not fit', async () => {
      const { own, holder, base, med, intake, prisma } = await withMed();
      await own.agent.put(intake(today, '09:00')).expect(400);
      await own.agent.put(intake(dayFrom(3))).expect(400);
      await own.agent.put(intake(dayFrom(-3))).expect(400);
      await own.agent.put(intake('2026-13-40')).expect(400);
      await own.agent.put(intake(today, '8h')).expect(400);
      await own.agent.get(`${base}/intakes`).expect(400);
      await own.agent.get(`${base}/intakes?date=hier`).expect(400);

      const other = await circle();
      const { body: foreign } = await other.holder.agent
        .post(other.base)
        .send(amlodipine)
        .expect(201);
      await own.agent
        .put(`${base}/${foreign.id}/intakes/${today}/08:00`)
        .expect(404);

      await holder.agent.delete(`${base}/${med.id}`).expect(204);
      await own.agent.put(intake()).expect(409);
      expect(await prisma.medicationIntake.count()).toBe(0);
    });
  });
});
