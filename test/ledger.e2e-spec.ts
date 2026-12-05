import type { INestApplication } from '@nestjs/common';
import { LedgerService } from '../src/modules/ledger/ledger.service.js';
import { createTestApp, resetDatabase } from './app.js';

const C1 = '11111111-1111-4111-8111-111111111111';
const C2 = '22222222-2222-4222-8222-222222222222';
const REF = '33333333-3333-4333-8333-333333333333';

const contribution = (
  circleId: string,
  amountXof: number,
  referenceId?: string,
) => ({
  kind: 'CONTRIBUTION',
  referenceId,
  entries: [
    { account: { type: 'CIRCLE_POT' as const, ownerId: circleId }, amountXof },
    { account: { type: 'PSP_CLEARING' as const }, amountXof: -amountXof },
  ],
});

describe('ledger (e2e)', () => {
  let app: INestApplication;
  let ledger: LedgerService;
  beforeAll(async () => {
    app = await createTestApp();
    ledger = app.get(LedgerService);
  });
  beforeEach(() => resetDatabase(app));
  afterAll(() => app.close());

  it('computes a pot balance from its entries', async () => {
    await ledger.post(contribution(C1, 5000, REF));
    expect(await ledger.potBalance(C1)).toBe(5000);
    expect(await ledger.balance({ type: 'PSP_CLEARING' })).toBe(-5000);
  });

  it('never posts the same event twice', async () => {
    await ledger.post(contribution(C1, 5000, REF));
    await expect(ledger.post(contribution(C1, 5000, REF))).rejects.toThrow(
      'Already posted',
    );
    expect(await ledger.potBalance(C1)).toBe(5000);
  });

  it('keeps circles apart', async () => {
    await ledger.post(contribution(C1, 5000));
    await ledger.post(contribution(C2, 2000));
    expect(await ledger.potBalance(C1)).toBe(5000);
    expect(await ledger.potBalance(C2)).toBe(2000);
    expect(await ledger.potBalance(REF)).toBe(0);
  });
});
