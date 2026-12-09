export const PAYMENT_PROVIDER = Symbol('PAYMENT_PROVIDER');

export type Verification = {
  /** UNKNOWN: the provider could not answer; the payment stays pending. */
  status: 'SUCCESS' | 'FAILED' | 'UNKNOWN';
  amountXof: number;
  feesXof: number;
  feePaidBy: 'customer' | 'merchant';
  /** Our payment id as the provider recorded it, when it tells. */
  partnerId?: string;
};

/** What the front needs to open the provider's payment window. */
export type Checkout = {
  provider: 'KKIAPAY' | 'FAKE';
  publicKey?: string;
  sandbox?: boolean;
};

export interface PaymentProviderClient {
  readonly name: 'KKIAPAY' | 'FAKE';
  verify(transactionId: string): Promise<Verification>;
  checkout(): Checkout;
}
