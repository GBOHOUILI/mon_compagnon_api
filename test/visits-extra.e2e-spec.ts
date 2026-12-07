import { PrismaService } from '../src/core/prisma/prisma.service.js';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { LedgerService } from '../src/modules/ledger/ledger.service.js';
import { createTestApp, resetDatabase } from './app.js';
import { bookingSetup, localSlot } from './fixtures.js';

describe('extra visits and late fees (e2e)', () => {
  let app: INestApplication;
  let ledger: LedgerService;
  beforeAll(async () => {
    app = await createTestApp();
    ledger = app.get(LedgerService);
  });
  // These scenarios are written for a 2 500 platform fee (5 000 a visit).
  beforeEach(async () => {
    await resetDatabase(app);
    await app.get(PrismaService).platformSetting.create({
      data: {
        key: 'extraVisitPlatformFeeXof',
        value: 2500,
        updatedBy: randomUUID(),
      },
    });
  });
  afterAll(() => app.close());

  /** Standard plan with its 4 visits booked, and `potXof` in the pot. */
  async function used(potXof: number) {
    const s = await bookingSetup(app);
    for (const day of [2, 3, 4, 5]) await s.book(localSlot(day)).expect(201);
    if (potXof > 0)
      await ledger.post({
        kind: 'CONTRIBUTION',
        referenceId: randomUUID(),
        entries: [
          {
            account: { type: 'CIRCLE_POT', ownerId: s.circleId },
            amountXof: potXof,
          },
          { account: { type: 'PSP_CLEARING' }, amountXof: -potXof },
        ],
      });
    const pot = () => ledger.potBalance(s.circleId);
    return { ...s, pot };
  }

  it('shows the extra visit price', async () => {
    const { holder, seniorId } = await bookingSetup(app);
    const { body } = await holder.agent
      .get(`/api/v1/seniors/${seniorId}/subscription`)
      .expect(200);
    expect(body.extraVisitPriceXof).toBe(5000);
  });

  it('pays an extra visit from the pot', async () => {
    const { book, pot } = await used(5000);
    const { body } = await book(localSlot(6)).expect(201);
    expect(body.kind).toBe('EXTRA');
    expect(await pot()).toBe(0);
    const res = await book(localSlot(7)).expect(409);
    expect(res.body.message).toBe('Pot balance too low');
  });

  it('pays one of two extra visits booked at the same time', async () => {
    const { book, pot, prisma } = await used(5000);
    const results = await Promise.all([book(localSlot(6)), book(localSlot(7))]);
    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([
      201, 409,
    ]);
    expect(await pot()).toBe(0);
    expect(await prisma.visit.count({ where: { kind: 'EXTRA' } })).toBe(1);
  });

  it('gives the money back when an extra visit is cancelled early or declined', async () => {
    const { book, pot, holder, companion } = await used(10000);
    const { body: a } = await book(localSlot(6)).expect(201);
    const { body: b } = await book(localSlot(7)).expect(201);
    expect(await pot()).toBe(0);
    await holder.agent
      .post(`/api/v1/visits/${a.id}/cancel`)
      .send({ reason: 'Plus besoin' })
      .expect(200);
    expect(await pot()).toBe(5000);
    await companion.agent
      .post(`/api/v1/visits/${b.id}/decline`)
      .send({ reason: 'Indisponible' })
      .expect(200);
    expect(await pot()).toBe(10000);
  });

  it('charges a late cancel to the pot', async () => {
    const s = await bookingSetup(app);
    const { body: visit } = await s.book(localSlot(2)).expect(201);
    await s.companion.agent
      .post(`/api/v1/visits/${visit.id}/accept`)
      .expect(200);
    const start = new Date(Date.now() + 3 * 3_600_000);
    await s.prisma.visit.update({
      where: { id: visit.id },
      data: {
        scheduledStart: start,
        scheduledEnd: new Date(start.getTime() + 7.2e6),
      },
    });
    await s.holder.agent
      .post(`/api/v1/visits/${visit.id}/cancel`)
      .send({ reason: 'Imprévu' })
      .expect(200);
    expect(await ledger.potBalance(s.circleId)).toBe(-2500);
    expect(
      await ledger.balance({
        type: 'COMPANION_PAYABLE',
        ownerId: s.companion.companionId,
      }),
    ).toBe(1500);
    expect(await ledger.balance({ type: 'PLATFORM_REVENUE' })).toBe(1000);
  });

  it('lets a family whose holder was called keep booking', async () => {
    const { book, prisma } = await bookingSetup(app);
    await prisma.subscription.updateMany({ data: { status: 'HOLDER_CALLED' } });
    await book(localSlot(2)).expect(201);
  });

  it('never charges the pot for a visit after the paid period', async () => {
    const { book, pot, prisma } = await used(5000);
    await prisma.subscription.updateMany({
      data: { currentPeriodEnd: new Date(Date.now() + 8 * 86_400_000) },
    });
    await book(localSlot(20)).expect(409);
    expect(await pot()).toBe(5000);
  });

  it('gives an extra visit back when it is cancelled late, and charges the fee', async () => {
    const s = await used(5000);
    const { body: visit } = await s.book(localSlot(6)).expect(201);
    await s.companion.agent
      .post(`/api/v1/visits/${visit.id}/accept`)
      .expect(200);
    const start = new Date(Date.now() + 3 * 3_600_000);
    await s.prisma.visit.update({
      where: { id: visit.id },
      data: {
        scheduledStart: start,
        scheduledEnd: new Date(start.getTime() + 7.2e6),
      },
    });
    await s.holder.agent
      .post(`/api/v1/visits/${visit.id}/cancel`)
      .send({ reason: 'Imprévu' })
      .expect(200);
    expect(await s.pot()).toBe(5000 - 2500);
  });
});
