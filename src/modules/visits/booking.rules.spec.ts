import { fitsAvailability } from './booking.rules.js';

const monday9to12 = [{ weekday: 1, startMin: 540, endMin: 720 }];
// 2026-12-07 is a Monday.
const at = (iso: string) => new Date(iso);

describe('fitsAvailability', () => {
  it('accepts a visit inside a slot, in Bénin time', () => {
    expect(
      fitsAvailability(
        at('2026-12-07T08:00:00Z'),
        at('2026-12-07T10:00:00Z'),
        monday9to12,
      ),
    ).toBe(true);
  });

  it('refuses a visit running past the slot', () => {
    expect(
      fitsAvailability(
        at('2026-12-07T10:30:00Z'),
        at('2026-12-07T12:30:00Z'),
        monday9to12,
      ),
    ).toBe(false);
  });

  it('refuses a visit on another weekday', () => {
    expect(
      fitsAvailability(
        at('2026-12-08T08:00:00Z'),
        at('2026-12-08T10:00:00Z'),
        monday9to12,
      ),
    ).toBe(false);
  });

  it('refuses a visit crossing midnight', () => {
    const allWeek = [7, 1].map((weekday) => ({
      weekday,
      startMin: 0,
      endMin: 1440,
    }));
    expect(
      fitsAvailability(
        at('2026-12-06T22:30:00Z'),
        at('2026-12-07T00:30:00Z'),
        allWeek,
      ),
    ).toBe(false);
  });

  it('accepts a slot ending at midnight', () => {
    const sunday = [{ weekday: 7, startMin: 1200, endMin: 1440 }];
    expect(
      fitsAvailability(
        at('2026-12-06T21:00:00Z'),
        at('2026-12-06T23:00:00Z'),
        sunday,
      ),
    ).toBe(true);
  });
});
