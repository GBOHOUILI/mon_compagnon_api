import type { INestApplication } from '@nestjs/common';
import { createTestApp, resetDatabase } from './app.js';
import { familyCircle } from './fixtures.js';

describe('senior autonomy (e2e)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createTestApp();
  });
  beforeEach(() => resetDatabase(app));
  afterAll(() => app.close());

  async function setup() {
    const c = await familyCircle(app);
    const own = await c.add('SENIOR', 'SENIOR');
    return { ...c, own, url: `/api/v1/seniors/${c.seniorId}` };
  }

  it('the senior updates their own record', async () => {
    const { own, holder, url } = await setup();
    const { body } = await own.agent
      .patch(url)
      .send({ city: 'Porto-Novo', allergies: 'Pénicilline' })
      .expect(200);
    expect(body).toMatchObject({
      city: 'Porto-Novo',
      allergies: 'Pénicilline',
      myRole: 'SENIOR',
    });
    const { body: seen } = await holder.agent.get(url).expect(200);
    expect(seen.city).toBe('Porto-Novo');
  });

  it('the spending cap stays with the holder', async () => {
    const { own, url } = await setup();
    const res = await own.agent
      .patch(url)
      .send({ monthlySpendCapXof: 50_000 })
      .expect(403);
    expect(res.body.message).toBe('Only the holder sets the spending cap');
  });

  it('a plain member still cannot change the record', async () => {
    const { add, url } = await setup();
    const member = await add('MEMBER');
    const res = await member.agent
      .patch(url)
      .send({ city: 'Abomey' })
      .expect(403);
    expect(res.body.message).toBe('Only the holder can do this');
  });

  it('the senior renames themself: record and account stay the same name', async () => {
    const { own, holder, url } = await setup();
    await own.agent
      .patch('/api/v1/users/me')
      .send({ firstName: 'Afi', lastName: 'Adjovi-Houngbo' })
      .expect(200);
    const { body: senior } = await holder.agent.get(url).expect(200);
    expect(senior).toMatchObject({
      firstName: 'Afi',
      lastName: 'Adjovi-Houngbo',
    });

    await holder.agent.patch(url).send({ firstName: 'Afiavi' }).expect(200);
    const { body: me } = await own.agent.get('/api/v1/auth/me').expect(200);
    expect(me).toMatchObject({
      firstName: 'Afiavi',
      lastName: 'Adjovi-Houngbo',
    });
  });

  it('the circle and its shares stay with the holder', async () => {
    const { own, url } = await setup();
    await own.agent
      .patch(`${url}/circle`)
      .send({ shareMode: 'EQUAL' })
      .expect(403);
    await own.agent
      .post(`${url}/invitations`)
      .send({ contact: '+2290197111111', role: 'MEMBER' })
      .expect(403);
  });
});
