import type { INestApplication } from '@nestjs/common';
import { adminAgent, createTestApp, resetDatabase } from './app.js';
import { GOOD, bookingSetup, visitInProgress } from './fixtures.js';

const REPORT = 'Visite calme, promenade courte, repas pris ensemble ce midi.';

describe('wellbeing signal (e2e)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createTestApp();
  });
  beforeEach(() => resetDatabase(app));
  afterAll(() => app.close());

  async function setup(planCode = 'STANDARD_2026') {
    const s = await bookingSetup(app, planCode);
    await s.holder.agent
      .put(`/api/v1/seniors/${s.seniorId}/consents/WELLBEING`)
      .expect(204);
    let day = 2;
    const visitWith = async (patch: Partial<typeof GOOD>) => {
      const visit = await visitInProgress(s, day++);
      await s.companion.agent
        .post(`/api/v1/visits/${visit.id}/complete`)
        .send({ report: REPORT, wellbeing: { ...GOOD, ...patch } })
        .expect(200);
    };
    const base = `/api/v1/seniors/${s.seniorId}`;
    return { ...s, visitWith, base };
  }

  it('Standard: latest check only, urgent alerts but no trends', async () => {
    const { visitWith, holder, base, prisma } = await setup();
    await visitWith({});
    await visitWith({ appetite: 2 });
    await visitWith({ appetite: 1, urgent: true });
    expect(await prisma.wellbeingAlert.count()).toBe(2);

    const { body: wb } = await holder.agent
      .get(`${base}/wellbeing`)
      .expect(200);
    expect(wb.history).toBe(false);
    expect(wb.checks).toHaveLength(1);
    expect(wb.checks[0]).toMatchObject({ appetite: 1, urgent: true });
    const { body: alerts } = await holder.agent
      .get(`${base}/alerts`)
      .expect(200);
    expect(alerts.map((a: { rule: string }) => a.rule)).toEqual(['URGENT']);
    expect(
      await prisma.auditLog.count({
        where: { action: 'health.wellbeing.read' },
      }),
    ).toBe(1);
  });

  it('Premium: history and trend alerts', async () => {
    const { visitWith, holder, base } = await setup('PREMIUM_2026');
    await visitWith({});
    await visitWith({ mood: 1 });
    const { body: wb } = await holder.agent
      .get(`${base}/wellbeing`)
      .expect(200);
    expect(wb.history).toBe(true);
    expect(wb.checks.map((c: { mood: number }) => c.mood)).toEqual([1, 3]);
    const { body: alerts } = await holder.agent
      .get(`${base}/alerts`)
      .expect(200);
    expect(alerts).toEqual([
      expect.objectContaining({
        rule: 'SHARP_DROP',
        indicator: 'mood',
        status: 'OPEN',
      }),
    ]);
    await holder.agent
      .post(`/api/v1/alerts/${alerts[0].id}/acknowledge`)
      .expect(200);
    const { body: after } = await holder.agent
      .get(`${base}/alerts`)
      .expect(200);
    expect(after[0].status).toBe('ACKNOWLEDGED');
  });

  it('hides the signal from members without the right, and companions', async () => {
    const { visitWith, add, base, companion } = await setup();
    await visitWith({ urgent: true });
    const blind = await add('MEMBER', 'FAMILY', false);
    await blind.agent.get(`${base}/wellbeing`).expect(403);
    await blind.agent.get(`${base}/alerts`).expect(403);
    await companion.agent.get(`${base}/wellbeing`).expect(404);
  });

  it('lets OPS list and resolve every alert', async () => {
    const { visitWith } = await setup();
    await visitWith({});
    await visitWith({ mobility: 1 });
    const ops = await adminAgent(app, ['OPS']);
    const { body: open } = await ops.agent
      .get('/api/v1/admin/alerts?status=OPEN')
      .expect(200);
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({
      rule: 'SHARP_DROP',
      indicator: 'mobility',
      senior: { firstName: expect.any(String), city: expect.any(String) },
    });
    await ops.agent
      .post(`/api/v1/admin/alerts/${open[0].id}/resolve`)
      .send({ note: 'Appel à la fille, kiné prévu' })
      .expect(200);
    const { body: left } = await ops.agent
      .get('/api/v1/admin/alerts?status=OPEN')
      .expect(200);
    expect(left).toEqual([]);
    const finance = await adminAgent(app, ['FINANCE']);
    await finance.agent.get('/api/v1/admin/alerts').expect(403);
  });
});
