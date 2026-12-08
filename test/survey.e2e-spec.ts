import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/core/prisma/prisma.service.js';
import { adminAgent, createTestApp, resetDatabase, signUp } from './app.js';

const answer = {
  profile: 'Proche d’un senior, à l’étranger',
  city: 'Cotonou',
  relative: 'Oui',
  interest: 4,
  features: ['Bouton d’urgence', 'Rappels de médicaments'],
  budget: '10 000 – 25 000 FCFA',
  payments: ['MTN Mobile Money'],
  blockers: 'La confiance',
  expectations: 'Des nouvelles chaque semaine',
  wantsToJoin: true,
  contact: 'ama@example.com',
  consent: true,
};

describe('survey (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  });
  beforeEach(() => resetDatabase(app));
  afterAll(() => app.close());

  const send = (body: object) =>
    request(app.getHttpServer()).post('/api/v1/survey-responses').send(body);

  it('anyone answers without an account', async () => {
    const res = await send(answer).expect(201);
    expect(res.body).toEqual({ received: true });
    expect(await prisma.surveyResponse.findMany()).toEqual([
      expect.objectContaining({
        profile: answer.profile,
        interest: 4,
        features: answer.features,
        wantsToJoin: true,
        contact: 'ama@example.com',
      }),
    ]);
  });

  it('keeps no contact from someone who did not ask to be called back', async () => {
    await send({ ...answer, wantsToJoin: false }).expect(201);
    await send({
      profile: 'Senior / retraité',
      interest: 1,
      consent: true,
    }).expect(201);
    const rows = await prisma.surveyResponse.findMany();
    expect(rows.map((r) => r.contact)).toEqual([null, null]);
  });

  it('refuses an answer without consent or that does not fit', async () => {
    for (const patch of [
      { consent: false },
      { consent: undefined },
      { profile: '' },
      { interest: 0 },
      { interest: 6 },
      { interest: 2.5 },
      { features: Array(21).fill('x') },
      { features: ['x'.repeat(121)] },
      { blockers: 'x'.repeat(2001) },
      { contact: undefined },
      { contact: 'pas un contact' },
      { admin: true },
    ])
      await send({ ...answer, ...patch }).expect(400);
    expect(await prisma.surveyResponse.count()).toBe(0);
  });

  it('MARKETING reads the answers, newest first, with the totals', async () => {
    await send({ ...answer, interest: 5 }).expect(201);
    await send({ ...answer, interest: 2, wantsToJoin: false }).expect(201);
    const marketing = await adminAgent(app, ['MARKETING']);
    const { body } = await marketing.agent
      .get('/api/v1/admin/survey-responses')
      .expect(200);
    expect(body.summary).toEqual({
      total: 2,
      averageInterest: 3.5,
      wantsToJoin: 1,
    });
    expect(body.nextCursor).toBeNull();
    expect(body.items.map((r: { interest: number }) => r.interest)).toEqual([
      2, 5,
    ]);
    expect(body.items[1]).toEqual({
      id: expect.any(String),
      createdAt: expect.any(String),
      profile: answer.profile,
      city: 'Cotonou',
      relative: 'Oui',
      interest: 5,
      features: answer.features,
      budget: answer.budget,
      payments: answer.payments,
      blockers: 'La confiance',
      expectations: 'Des nouvelles chaque semaine',
      wantsToJoin: true,
      contact: 'ama@example.com',
    });
    expect(
      await prisma.auditLog.count({ where: { action: 'admin.survey.read' } }),
    ).toBe(1);
  });

  it('an empty survey has no average', async () => {
    const marketing = await adminAgent(app, ['MARKETING']);
    const { body } = await marketing.agent
      .get('/api/v1/admin/survey-responses')
      .expect(200);
    expect(body).toEqual({
      summary: { total: 0, averageInterest: null, wantsToJoin: 0 },
      items: [],
      nextCursor: null,
    });
  });

  it('is closed to other permissions, to customers and to visitors', async () => {
    const url = '/api/v1/admin/survey-responses';
    await (await adminAgent(app, ['OPS'])).agent.get(url).expect(403);
    await (await signUp(app, 'FAMILY')).agent.get(url).expect(403);
    await request(app.getHttpServer()).get(url).expect(401);
  });
});
