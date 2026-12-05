import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeProvider } from './fake.provider.js';
import { KkiapayProvider } from './kkiapay.provider.js';

const keys = {
  publicKey: 'pub',
  privateKey: 'priv',
  secretKey: 'sec',
  sandbox: true,
};

const reply = (body: unknown, status = 200) =>
  vi.fn().mockResolvedValue(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    }),
  );

describe('KkiapayProvider.verify', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks the sandbox with the three keys and maps a success', async () => {
    const fetch = reply({
      status: 'SUCCESS',
      amount: 5000,
      fees: 75,
      feeSupportedBy: 'customer',
    });
    vi.stubGlobal('fetch', fetch);
    const result = await new KkiapayProvider(keys).verify('tx-1');
    expect(result).toEqual({
      status: 'SUCCESS',
      amountXof: 5000,
      feesXof: 75,
      feePaidBy: 'customer',
    });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(
      'https://api-sandbox.kkiapay.me/api/v1/transactions/status',
    );
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({
      'x-api-key': 'pub',
      'x-private-key': 'priv',
      'x-secret-key': 'sec',
    });
    expect(JSON.parse(init.body)).toEqual({ transactionId: 'tx-1' });
  });

  it('uses the live URL outside the sandbox', async () => {
    const fetch = reply({ status: 'SUCCESS', amount: 1, fees: 0 });
    vi.stubGlobal('fetch', fetch);
    await new KkiapayProvider({ ...keys, sandbox: false }).verify('tx');
    expect(fetch.mock.calls[0][0]).toBe(
      'https://api.kkiapay.me/api/v1/transactions/status',
    );
  });

  it('maps a refused payment to FAILED', async () => {
    vi.stubGlobal(
      'fetch',
      reply({ status: 'INSUFFICIENT_FUND', amount: 5000 }),
    );
    expect((await new KkiapayProvider(keys).verify('tx')).status).toBe(
      'FAILED',
    );
  });

  it('fails only on a final refusal, and waits on anything else', async () => {
    vi.stubGlobal('fetch', reply({ status: 'FAILED', amount: 5000 }));
    expect((await new KkiapayProvider(keys).verify('tx')).status).toBe(
      'FAILED',
    );
    for (const [body, code] of [
      [{ status: 'PENDING', amount: 5000 }, 200],
      [{ status: 'TRANSACTION_NOT_FOUND' }, 200],
      [{ status: 'SOMETHING_NEW' }, 200],
      [{ message: 'Unauthorized' }, 401],
      [{ message: 'Too many requests' }, 429],
    ] as const) {
      vi.stubGlobal('fetch', reply(body, code));
      expect((await new KkiapayProvider(keys).verify('tx')).status).toBe(
        'UNKNOWN',
      );
    }
  });

  it('keeps the payment open when KkiaPay cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    expect((await new KkiapayProvider(keys).verify('tx')).status).toBe(
      'UNKNOWN',
    );
    vi.stubGlobal('fetch', reply({ message: 'oops' }, 502));
    expect((await new KkiapayProvider(keys).verify('tx')).status).toBe(
      'UNKNOWN',
    );
  });
});

describe('FakeProvider.verify', () => {
  const fake = new FakeProvider();

  it('reads the outcome and amount from the transaction id', async () => {
    expect(await fake.verify('fake-SUCCESS-5000')).toEqual({
      status: 'SUCCESS',
      amountXof: 5000,
      feesXof: 0,
      feePaidBy: 'customer',
    });
    expect((await fake.verify('fake-FAILED-5000')).status).toBe('FAILED');
    expect((await fake.verify('anything')).status).toBe('FAILED');
    expect((await fake.verify('fake-UNKNOWN-5000')).status).toBe('UNKNOWN');
  });
});
