import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../src/core/prisma/prisma.service.js';
import { adminAgent, createTestApp, resetDatabase, signUp } from './app.js';
import {
  activeSubscription,
  familyCircle,
  localSlot,
  seedPlans,
  verifiedCompanion,
} from './fixtures.js';

const OWN = {
  city: 'Cotonou',
  district: 'Fidjrossè',
  emergencyName: 'Koffi Adjovi',
  emergencyPhone: '+22901 97 44 55 66',
};

describe('senior signing up alone (e2e)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createTestApp();
  });
  beforeEach(() => resetDatabase(app));
  afterAll(() => app.close());

  async function alone() {
    const senior = await signUp(app, 'SENIOR', 'Afiavi');
    const { body } = await senior.agent
      .post('/api/v1/seniors/me')
      .send(OWN)
      .expect(201);
    return { senior, seniorId: body.id as string, body };
  }

  it('creates their own record and holds its circle', async () => {
    const { senior, body } = await alone();
    expect(body).toMatchObject({
      firstName: 'Afiavi',
      lastName: 'Test',
      city: 'Cotonou',
      emergencyName: 'Koffi Adjovi',
      hasAccount: true,
      myRole: 'SENIOR',
      iAmHolder: true,
    });
    const { body: list } = await senior.agent
      .get('/api/v1/seniors')
      .expect(200);
    expect(list).toHaveLength(1);
    const { body: circle } = await senior.agent
      .get(`/api/v1/seniors/${body.id}/circle`)
      .expect(200);
    expect(circle.holderId).toBe(senior.id);
  });

  it('requires an emergency contact', async () => {
    const senior = await signUp(app, 'SENIOR');
    await senior.agent
      .post('/api/v1/seniors/me')
      .send({ city: 'Cotonou' })
      .expect(400);
  });

  it('has one record only', async () => {
    const { senior } = await alone();
    const res = await senior.agent
      .post('/api/v1/seniors/me')
      .send(OWN)
      .expect(409);
    expect(res.body.message).toBe('You already have a senior record');
  });

  it('is for senior accounts only', async () => {
    const family = await signUp(app, 'FAMILY');
    await family.agent.post('/api/v1/seniors/me').send(OWN).expect(403);
  });

  it('a senior with a family keeps the holder rules', async () => {
    const c = await familyCircle(app);
    const own = await c.add('SENIOR', 'SENIOR');
    const { body } = await own.agent
      .get(`/api/v1/seniors/${c.seniorId}`)
      .expect(200);
    expect(body.iAmHolder).toBe(false);
    await own.agent.post('/api/v1/seniors/me').send(OWN).expect(409);
  });

  it('chooses the plan, invites relatives and sets their own cap', async () => {
    await seedPlans(app);
    const { senior, seniorId } = await alone();
    const url = `/api/v1/seniors/${seniorId}`;
    await senior.agent
      .put(`${url}/subscription`)
      .send({ planCode: 'STANDARD_2026' })
      .expect(200);
    await senior.agent
      .post(`${url}/invitations`)
      .send({ contact: '+22901 97 11 22 33', role: 'MEMBER' })
      .expect(201);
    await senior.agent
      .patch(url)
      .send({ monthlySpendCapXof: 0, notes: 'Préfère le matin' })
      .expect(200);
  });

  it('pays into their pot with no cap: it is their money', async () => {
    const { senior, seniorId } = await alone();
    const { body } = await senior.agent
      .post(`/api/v1/seniors/${seniorId}/pot/contributions`)
      .send({ amountXof: 30_000, idempotencyKey: randomUUID() })
      .expect(201);
    await senior.agent
      .post(`/api/v1/payments/${body.paymentId}/confirm`)
      .send({ transactionId: 'fake-SUCCESS-30000' })
      .expect(200);
    const { body: pot } = await senior.agent
      .get(`/api/v1/seniors/${seniorId}/pot`)
      .expect(200);
    expect(pot.balanceXof).toBe(30_000);
  });

  it('books and cancels their own visits', async () => {
    await seedPlans(app);
    const { senior, seniorId } = await alone();
    const { id: circleId } = await app
      .get(PrismaService)
      .careCircle.findUniqueOrThrow({ where: { seniorId } });
    await activeSubscription(app, seniorId, circleId);
    const companion = await verifiedCompanion(app);
    const { body: visit } = await senior.agent
      .post(`/api/v1/seniors/${seniorId}/visits`)
      .send({ companionId: companion.companionId, start: localSlot(3) })
      .expect(201);
    await senior.agent
      .post(`/api/v1/visits/${visit.id}/cancel`)
      .send({ reason: 'Je serai chez ma fille' })
      .expect(200);
  });

  it('stays holder: a relative it invited cannot remove it', async () => {
    const { senior, seniorId } = await alone();
    const url = `/api/v1/seniors/${seniorId}`;
    const { body: inv } = await senior.agent
      .post(`${url}/invitations`)
      .send({ contact: '+22901 97 11 22 33', role: 'MEMBER' })
      .expect(201);
    const relative = await signUp(app, 'FAMILY', 'Koffi');
    await relative.agent
      .post(`/api/v1/invitations/${inv.token}/accept`)
      .expect(200);
    const res = await relative.agent
      .delete(`${url}/members/${senior.id}`)
      .expect(409);
    expect(res.body.message).toBe('The holder cannot leave the circle');
    await relative.agent.patch(url).send({ city: 'Abomey' }).expect(403);
    await senior.agent
      .delete(`${url}/members/${relative.id}`)
      .expect(204);
  });

  it('cannot join another family as their senior', async () => {
    const { senior } = await alone();
    const c = await familyCircle(app);
    const { body: inv } = await c.holder.agent
      .post(`/api/v1/seniors/${c.seniorId}/invitations`)
      .send({ contact: '+22901 97 11 22 33', role: 'SENIOR' })
      .expect(201);
    const res = await senior.agent
      .post(`/api/v1/invitations/${inv.token}/accept`)
      .expect(409);
    expect(res.body.message).toBe('This senior account is already linked');
  });

  it('the team sees a senior with no relative and whom to call', async () => {
    const { senior, seniorId } = await alone();
    await senior.agent.post(`/api/v1/seniors/${seniorId}/alerts`).expect(201);
    const c = await familyCircle(app);
    const own = await c.add('SENIOR', 'SENIOR');
    await own.agent.post(`/api/v1/seniors/${c.seniorId}/alerts`).expect(201);
    const ops = await adminAgent(app, ['OPS']);
    const { body } = await ops.agent
      .get('/api/v1/admin/alerts?status=OPEN')
      .expect(200);
    const bySenior = new Map(
      (body as { seniorId: string; senior: unknown }[]).map((a) => [
        a.seniorId,
        a.senior,
      ]),
    );
    expect(bySenior.get(seniorId)).toMatchObject({
      alone: true,
      emergencyName: 'Koffi Adjovi',
    });
    expect(bySenior.get(c.seniorId)).toMatchObject({ alone: false });
  });
});
