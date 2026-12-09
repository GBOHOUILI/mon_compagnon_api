import { Logger } from '@nestjs/common';
import type {
  Checkout,
  PaymentProviderClient,
  Verification,
} from './payment.provider.js';

export type KkiapayKeys = {
  publicKey: string;
  privateKey: string;
  secretKey: string;
  sandbox: boolean;
};

/** KkiaPay statuses that end a transaction without money. */
const FINAL_REFUSALS = ['FAILED', 'INSUFFICIENT_FUND'];

type StatusReply = {
  status?: string;
  amount?: number;
  fees?: number;
  feeSupportedBy?: string;
  // Sent to the widget as `partnerId`; to confirm in the sandbox that the
  // status reply carries it back.
  partnerId?: string;
};

/**
 * Plain HTTPS instead of the SDK: the endpoint and headers are those the
 * official Node SDK uses (POST /api/v1/transactions/status).
 */
export class KkiapayProvider implements PaymentProviderClient {
  readonly name = 'KKIAPAY' as const;
  private readonly logger = new Logger('KkiaPay');

  constructor(private readonly keys: KkiapayKeys) {}

  checkout(): Checkout {
    return {
      provider: 'KKIAPAY',
      publicKey: this.keys.publicKey,
      sandbox: this.keys.sandbox,
    };
  }

  async verify(transactionId: string): Promise<Verification> {
    const base = this.keys.sandbox
      ? 'https://api-sandbox.kkiapay.me'
      : 'https://api.kkiapay.me';
    const unknown: Verification = {
      status: 'UNKNOWN',
      amountXof: 0,
      feesXof: 0,
      feePaidBy: 'customer',
    };
    let res: Response;
    try {
      res = await fetch(`${base}/api/v1/transactions/status`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': this.keys.publicKey,
          'x-private-key': this.keys.privateKey,
          'x-secret-key': this.keys.secretKey,
        },
        body: JSON.stringify({ transactionId }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (e) {
      this.logger.warn(`verify ${transactionId}: ${(e as Error).message}`);
      return unknown;
    }
    // Only a readable 200 decides; anything else is asked again later.
    if (res.status !== 200) return unknown;
    const body = (await res.json().catch(() => ({}))) as StatusReply;
    const status =
      body.status === 'SUCCESS'
        ? 'SUCCESS'
        : FINAL_REFUSALS.includes(body.status ?? '')
          ? 'FAILED'
          : 'UNKNOWN';
    if (status === 'UNKNOWN') return unknown;
    return {
      status,
      amountXof: Number(body.amount ?? 0),
      feesXof: Number(body.fees ?? 0),
      feePaidBy: body.feeSupportedBy === 'merchant' ? 'merchant' : 'customer',
      partnerId:
        typeof body.partnerId === 'string' && body.partnerId
          ? body.partnerId
          : undefined,
    };
  }
}
