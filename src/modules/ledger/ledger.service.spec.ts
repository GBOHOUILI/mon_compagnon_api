import { describe, expect, it } from 'vitest';
import { assertBalanced } from './ledger.service.js';

const pot = { type: 'CIRCLE_POT' as const, ownerId: 'c1' };
const clearing = { type: 'PSP_CLEARING' as const };
const posting = (...amounts: number[]) => ({
  kind: 'CONTRIBUTION',
  entries: amounts.map((amountXof, i) => ({
    account: i === 0 ? pot : clearing,
    amountXof,
  })),
});

describe('assertBalanced', () => {
  it('accepts entries that sum to zero', () => {
    expect(() => assertBalanced(posting(5000, -5000))).not.toThrow();
  });

  it.each([
    ['a single entry', [5000]],
    ['a zero entry', [5000, -5000, 0]],
    ['entries that do not sum to zero', [100, -99]],
    ['a decimal amount', [10.5, -10.5]],
  ])('refuses %s', (_label, amounts) => {
    expect(() => assertBalanced(posting(...amounts))).toThrow(
      'Unbalanced posting',
    );
  });
});
