import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../src/core/prisma/prisma.service.js';
import { createTestApp, resetDatabase, signUp } from './app.js';

const mmeAdjovi = {
  firstName: 'Afiavi',
  lastName: 'Adjovi',
  birthYear: 1948,
  city: 'Cotonou',
  district: 'Akpakpa',
  address: 'Rue 12, maison bleue',
  interests: 'Lecture du journal',
  allergies: 'Arachide',
  notes: 'Préfère les visites le matin',
  emergencyName: 'Nadège',
  emergencyPhone: '01 97 00 00 00',
};

describe('seniors (e2e)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createTestApp();
  });
  beforeEach(() => resetDatabase(app));
  afterAll(() => app.close());

  async function familyWithSenior() {
    const family = await signUp(app, 'FAMILY', 'Nadège');
    const res = await family.agent
      .post('/api/v1/seniors')
      .send(mmeAdjovi)
      .expect(201);
    return { family, senior: res.body };
  }

  it('a family creates a senior and becomes holder', async () => {
    const { family, senior } = await familyWithSenior();
    expect(senior).toMatchObject({
      firstName: 'Afiavi',
      allergies: 'Arachide',
      emergencyPhone: '+2290197000000',
      monthlySpendCapXof: 0,
      hasAccount: false,
      myRole: 'HOLDER',
    });
    const got = await family.agent
      .get(`/api/v1/seniors/${senior.id}`)
      .expect(200);
    expect(got.body.address).toBe('Rue 12, maison bleue');
  });

  it('stores sensitive fields encrypted', async () => {
    await familyWithSenior();
    const rows = await app.get(PrismaService).$queryRaw<
      { address_enc: Buffer; allergies_enc: Buffer; notes_enc: Buffer }[]
    >`SELECT address_enc, allergies_enc, notes_enc FROM care.senior_profiles`;
    const raw = Buffer.concat([
      rows[0].address_enc,
      rows[0].allergies_enc,
      rows[0].notes_enc,
    ]).toString('latin1');
    expect(raw).not.toMatch(/Arachide|maison bleue|matin/);
  });

  it('another family gets the same 404 as an unknown id', async () => {
    const { senior } = await familyWithSenior();
    const other = await signUp(app, 'FAMILY');
    const theirs = await other.agent
      .get(`/api/v1/seniors/${senior.id}`)
      .expect(404);
    const unknown = await other.agent
      .get(`/api/v1/seniors/${randomUUID()}`)
      .expect(404);
    expect(theirs.body.message).toBe('Senior not found');
    expect(unknown.body.message).toBe(theirs.body.message);
    await other.agent
      .patch(`/api/v1/seniors/${senior.id}`)
      .send({ city: 'Porto-Novo' })
      .expect(404);
  });

  it('only the holder updates', async () => {
    const { senior } = await familyWithSenior();
    const member = await signUp(app, 'FAMILY');
    const prisma = app.get(PrismaService);
    const circle = await prisma.careCircle.findUniqueOrThrow({
      where: { seniorId: senior.id },
    });
    await prisma.circleMember.create({
      data: { circleId: circle.id, userId: member.id, role: 'MEMBER' },
    });
    await member.agent.get(`/api/v1/seniors/${senior.id}`).expect(200);
    const res = await member.agent
      .patch(`/api/v1/seniors/${senior.id}`)
      .send({ city: 'Porto-Novo' })
      .expect(403);
    expect(res.body.message).toBe('Only the holder can do this');
  });

  it('the holder updates fields and the spending cap', async () => {
    const { family, senior } = await familyWithSenior();
    const res = await family.agent
      .patch(`/api/v1/seniors/${senior.id}`)
      .send({ allergies: 'Arachide, pénicilline', monthlySpendCapXof: 10000 })
      .expect(200);
    expect(res.body).toMatchObject({
      allergies: 'Arachide, pénicilline',
      monthlySpendCapXof: 10000,
      city: 'Cotonou',
    });
  });

  it('refuses a negative spending cap', async () => {
    const { family, senior } = await familyWithSenior();
    await family.agent
      .patch(`/api/v1/seniors/${senior.id}`)
      .send({ monthlySpendCapXof: -1 })
      .expect(400);
  });

  it('companions and seniors cannot create seniors', async () => {
    for (const role of ['COMPANION', 'SENIOR'] as const) {
      const user = await signUp(app, role);
      await user.agent.post('/api/v1/seniors').send(mmeAdjovi).expect(403);
    }
  });

  it('lists only my circles', async () => {
    const { family, senior } = await familyWithSenior();
    const other = await signUp(app, 'FAMILY');
    await other.agent
      .post('/api/v1/seniors')
      .send({ ...mmeAdjovi, firstName: 'Kossi' })
      .expect(201);
    const mine = await family.agent.get('/api/v1/seniors').expect(200);
    expect(mine.body.map((s: { id: string }) => s.id)).toEqual([senior.id]);
  });
});
