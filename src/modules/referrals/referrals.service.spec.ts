import { personalCode } from './referrals.service.js';

describe('personalCode', () => {
  it('keeps the first name letters and two digits', () => {
    expect(personalCode('Nadège', () => 0.07)).toBe('NADEGE07');
  });

  it('drops accents, hyphens and keeps six letters at most', () => {
    expect(personalCode('Éloïse-Marie', () => 0.5)).toBe('ELOISE50');
  });

  it('falls back to X for a name without latin letters', () => {
    expect(personalCode('', () => 0.99)).toBe('XX99');
  });

  it('always matches the code format', () => {
    expect(personalCode('Al', () => 0)).toMatch(/^[A-Z0-9-]{4,24}$/);
  });
});
