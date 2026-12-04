import type { INestApplication } from '@nestjs/common';
import { PrismaService } from '../src/core/prisma/prisma.service.js';
import { createTestApp, resetDatabase, signUp } from './app.js';

const profile = {
  city: 'Cotonou',
  district: 'Fidjrossè',
  languages: ['fr', 'fon'],
  bio: 'Aide-soignante, 6 ans auprès de personnes âgées.',
  momoNumber: '01 97 11 22 33',
  momoOperator: 'MTN',
};

describe('companions (e2e)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createTestApp();
  });
  beforeEach(() => resetDatabase(app));
  afterAll(() => app.close());

  async function companion(name = 'Julienne') {
    const c = await signUp(app, 'COMPANION', name);
    await c.agent.put('/api/v1/companions/me').send(profile).expect(200);
    return c;
  }
  const verify = (userId: string) =>
    app.get(PrismaService).companionProfile.update({
      where: { userId },
      data: { verificationStatus: 'VERIFIED' },
    });

  it('a companion creates then updates the profile', async () => {
    const c = await companion();
    await c.agent
      .put('/api/v1/companions/me')
      .send({ ...profile, district: 'Cadjèhoun' })
      .expect(200);
    const { body } = await c.agent.get('/api/v1/companions/me').expect(200);
    expect(body).toMatchObject({
      city: 'Cotonou',
      district: 'Cadjèhoun',
      languages: ['fr', 'fon'],
      verificationStatus: 'INCOMPLETE',
      missingDocuments: [
        'ID_CARD',
        'PROOF_OF_ADDRESS',
        'CRIMINAL_RECORD',
        'CV',
        'REFERENCE',
      ],
    });
  });

  it('no profile yet is 404', async () => {
    const c = await signUp(app, 'COMPANION');
    await c.agent.get('/api/v1/companions/me').expect(404);
  });

  it('the Mobile Money number is masked and encrypted', async () => {
    const c = await companion();
    const { body } = await c.agent.get('/api/v1/companions/me').expect(200);
    expect(body.momoNumber).toBe('+229 01 •• •• 22 33');
    expect(body.momoOperator).toBe('MTN');
    const rows = await app.get(PrismaService).$queryRaw<
      { momo_number_enc: Buffer }[]
    >`SELECT momo_number_enc FROM care.companion_profiles`;
    expect(rows[0].momo_number_enc.toString('latin1')).not.toContain(
      '97112233',
    );
  });

  it('refuses bad profile input', async () => {
    const c = await signUp(app, 'COMPANION');
    for (const bad of [
      { ...profile, languages: [] },
      { ...profile, momoOperator: 'ORANGE' },
      { ...profile, momoNumber: '123' },
      { ...profile, bio: 'x'.repeat(601) },
    ])
      await c.agent.put('/api/v1/companions/me').send(bad).expect(400);
  });

  it('availability replaces the week', async () => {
    const c = await companion();
    const week = [
      { weekday: 1, start: '08:00', end: '12:00' },
      { weekday: 1, start: '14:00', end: '18:00' },
      { weekday: 3, start: '08:00', end: '12:00' },
    ];
    await c.agent
      .put('/api/v1/companions/me/availability')
      .send({ slots: week })
      .expect(200);
    await c.agent
      .put('/api/v1/companions/me/availability')
      .send({ slots: week.slice(1) })
      .expect(200);
    const { body } = await c.agent
      .get('/api/v1/companions/me/availability')
      .expect(200);
    expect(body).toEqual(week.slice(1));
  });

  it('overlapping, inverted or out-of-range slots are 400', async () => {
    const c = await companion();
    for (const slots of [
      [
        { weekday: 2, start: '08:00', end: '12:00' },
        { weekday: 2, start: '11:00', end: '13:00' },
      ],
      [{ weekday: 2, start: '12:00', end: '08:00' }],
      [{ weekday: 8, start: '08:00', end: '09:00' }],
      [{ weekday: 2, start: '8h', end: '09:00' }],
    ])
      await c.agent
        .put('/api/v1/companions/me/availability')
        .send({ slots })
        .expect(400);
  });

  it('families see verified companions only, without phone or Mobile Money', async () => {
    const julienne = await companion('Julienne');
    await companion('Pending');
    await verify(julienne.id);
    const family = await signUp(app, 'FAMILY');
    const { body } = await family.agent
      .get('/api/v1/companions?city=cotonou')
      .expect(200);
    expect(body).toHaveLength(1);
    expect(body[0]).toMatchObject({ firstName: 'Julienne', lastInitial: 'T.' });
    expect(JSON.stringify(body)).not.toMatch(/phone|momo|\+229/i);
    const other = await family.agent
      .get('/api/v1/companions?city=Parakou')
      .expect(200);
    expect(other.body).toHaveLength(0);
  });

  it('families cannot edit a companion profile', async () => {
    const family = await signUp(app, 'FAMILY');
    await family.agent.put('/api/v1/companions/me').send(profile).expect(403);
  });
});
