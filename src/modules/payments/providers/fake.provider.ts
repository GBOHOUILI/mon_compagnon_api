import type {
  Checkout,
  PaymentProviderClient,
  Verification,
} from './payment.provider.js';

/** Dev and tests: `fake-SUCCESS-5000` is a successful payment of 5 000 FCFA. */
export class FakeProvider implements PaymentProviderClient {
  readonly name = 'FAKE' as const;

  checkout(): Checkout {
    return { provider: 'FAKE' };
  }

  async verify(transactionId: string): Promise<Verification> {
    const match = /^fake-(SUCCESS|FAILED)-(\d+)$/.exec(transactionId);
    return {
      status: match?.[1] === 'SUCCESS' ? 'SUCCESS' : 'FAILED',
      amountXof: match ? Number(match[2]) : 0,
      feesXof: 0,
      feePaidBy: 'customer',
    };
  }
}
