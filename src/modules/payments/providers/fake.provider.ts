import type {
  Checkout,
  PaymentProviderClient,
  Verification,
} from './payment.provider.js';

/**
 * Dev and tests: `fake-SUCCESS-5000` is a successful payment of 5 000 FCFA,
 * `fake-UNKNOWN-5000` a provider that cannot answer yet.
 */
export class FakeProvider implements PaymentProviderClient {
  readonly name = 'FAKE' as const;

  checkout(): Checkout {
    return { provider: 'FAKE' };
  }

  async verify(transactionId: string): Promise<Verification> {
    // fake-<STATUS>-<amount>[-<paymentId>]
    const match =
      /^fake-(SUCCESS|FAILED|UNKNOWN)-(\d+)(?:-([0-9a-f-]{36}))?$/i.exec(
        transactionId,
      );
    return {
      status: (match?.[1] as Verification['status'] | undefined) ?? 'FAILED',
      amountXof: match ? Number(match[2]) : 0,
      feesXof: 0,
      feePaidBy: 'customer',
      partnerId: match?.[3],
    };
  }
}
