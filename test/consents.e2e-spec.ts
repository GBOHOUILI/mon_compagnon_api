import type { INestApplication } from '@nestjs/common';
import { ConsentsService } from '../src/modules/consents/consents.service.js';
import { createTestApp, resetDatabase, signUp } from './app.js';
import { familyCircle } from './fixtures.js';

describe('consents (e2e)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createTestApp();
  });
  beforeEach(() => resetDatabase(app));
  afterAll(() => app.close());

  it('holder grants, the senior revokes', async () => {
    const { holder, seniorId, add, prisma } = await familyCircle(app);
    const base = `/api/v1/seniors/${seniorId}/consents`;
    const consents = app.get(ConsentsService);
    await holder.agent.put(`${base}/WELLBEING`).expect(204);
    await holder.agent.put(`${base}/WELLBEING`).expect(204);
    expect(await consents.isActive(seniorId, 'WELLBEING')).toBe(true);
    expect(
      await prisma.consent.count({
        where: { subjectId: seniorId, revokedAt: null },
      }),
    ).toBe(1);

    const senior = await add('SENIOR', 'SENIOR');
    const { body } = await senior.agent.get(base).expect(200);
    expect(body).toEqual([
      expect.objectContaining({ type: 'WELLBEING', grantedBy: holder.id }),
    ]);
    await senior.agent.delete(`${base}/WELLBEING`).expect(204);
    expect(await consents.isActive(seniorId, 'WELLBEING')).toBe(false);
    expect((await holder.agent.get(base).expect(200)).body).toEqual([]);
  });

  it('refuses members, outsiders and other consent types', async () => {
    const { holder, seniorId, add } = await familyCircle(app);
    const base = `/api/v1/seniors/${seniorId}/consents`;
    const member = await add('MEMBER');
    await member.agent.put(`${base}/WELLBEING`).expect(403);
    await member.agent.get(base).expect(200);
    const outsider = await signUp(app, 'FAMILY');
    await outsider.agent.put(`${base}/WELLBEING`).expect(404);
    await holder.agent.put(`${base}/AD_TARGETING`).expect(400);
    await holder.agent.put(`${base}/PHOTOS`).expect(204);
  });
});
