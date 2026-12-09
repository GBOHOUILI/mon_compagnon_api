import { describe, expect, it } from 'vitest';
import { shares } from './shares.js';

const m = (
  userId: string,
  role: 'HOLDER' | 'MEMBER' | 'SENIOR',
  fixedShareXof: number | null = null,
) => ({
  userId,
  role,
  fixedShareXof,
});

describe('shares', () => {
  it('splits equally, rounding up, without the senior', () => {
    const result = shares('EQUAL', 22000, [
      m('a', 'HOLDER'),
      m('b', 'MEMBER'),
      m('c', 'MEMBER'),
      m('s', 'SENIOR'),
    ]);
    expect([...result.entries()]).toEqual([
      ['a', 7334],
      ['b', 7334],
      ['c', 7334],
    ]);
  });

  it('uses the fixed amount, 0 when unset', () => {
    const result = shares('FIXED', 22000, [
      m('a', 'HOLDER', 15000),
      m('b', 'MEMBER'),
    ]);
    expect(result.get('a')).toBe(15000);
    expect(result.get('b')).toBe(0);
  });

  it('counts the senior who holds the circle as a payer', () => {
    const result = shares(
      'EQUAL',
      20000,
      [m('s', 'SENIOR'), m('b', 'MEMBER')],
      's',
    );
    expect([...result.entries()]).toEqual([
      ['s', 10000],
      ['b', 10000],
    ]);
  });

  it('gives no share in free mode', () => {
    expect(shares('FREE', 22000, [m('a', 'HOLDER')]).size).toBe(0);
  });
});
