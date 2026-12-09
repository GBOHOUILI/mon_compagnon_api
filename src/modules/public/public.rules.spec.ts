import { describe, expect, it } from 'vitest';
import { shownStats } from './public.rules.js';

describe('shownStats', () => {
  it('shows nothing below the thresholds', () => {
    expect(
      shownStats({
        visitsDone: 19,
        verifiedCompanions: 4,
        cities: ['Cotonou'],
      }),
    ).toEqual({ visitsDone: null, verifiedCompanions: null, cities: [] });
  });

  it('shows each figure from its threshold, cities with the visits', () => {
    expect(
      shownStats({
        visitsDone: 20,
        verifiedCompanions: 5,
        cities: ['Porto-Novo', 'Cotonou'],
      }),
    ).toEqual({
      visitsDone: 20,
      verifiedCompanions: 5,
      cities: ['Cotonou', 'Porto-Novo'],
    });
  });
});
