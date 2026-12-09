import { addMonth } from './billing.service.js';

const at = (iso: string) => new Date(iso);

describe('addMonth', () => {
  it('keeps the day and the time when the next month has it', () => {
    expect(addMonth(at('2027-01-15T09:30:00Z'))).toEqual(
      at('2027-02-15T09:30:00Z'),
    );
  });

  it('stops at the last day of a shorter month instead of spilling over', () => {
    expect(addMonth(at('2027-01-31T09:30:00Z'))).toEqual(
      at('2027-02-28T09:30:00Z'),
    );
    expect(addMonth(at('2028-01-31T09:30:00Z'))).toEqual(
      at('2028-02-29T09:30:00Z'),
    );
    expect(addMonth(at('2027-03-31T00:00:00Z'))).toEqual(
      at('2027-04-30T00:00:00Z'),
    );
  });

  it('crosses the year', () => {
    expect(addMonth(at('2026-12-31T12:00:00Z'))).toEqual(
      at('2027-01-31T12:00:00Z'),
    );
  });
});
