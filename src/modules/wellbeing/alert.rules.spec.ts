import { evaluateAlerts } from './alert.rules.js';
import type { Scores } from './wellbeing.types.js';

const good: Scores = {
  appetite: 3,
  mood: 3,
  mobility: 3,
  memory: 3,
  home: 3,
  medsStock: 3,
};
const with_ = (patch: Partial<Scores>, urgent = false) => ({
  ...good,
  ...patch,
  urgent,
});

describe('evaluateAlerts', () => {
  it('raises URGENT without indicator when the box is ticked', () => {
    expect(evaluateAlerts(with_({}, true), [good])).toEqual([
      { rule: 'URGENT', indicator: null },
    ]);
  });

  it('raises SHARP_DROP for a fall of two points', () => {
    expect(evaluateAlerts(with_({ mood: 1 }), [good])).toEqual([
      { rule: 'SHARP_DROP', indicator: 'mood' },
    ]);
  });

  it('raises TWO_DROPS after two falls in a row', () => {
    expect(
      evaluateAlerts(with_({ appetite: 1 }), [{ ...good, appetite: 2 }, good]),
    ).toEqual([{ rule: 'TWO_DROPS', indicator: 'appetite' }]);
  });

  it('stays quiet when nothing changes', () => {
    expect(evaluateAlerts(with_({}), [good, good])).toEqual([]);
  });

  it('only checks URGENT on the first check ever', () => {
    expect(evaluateAlerts(with_({ mood: 1 }), [])).toEqual([]);
    expect(evaluateAlerts(with_({ mood: 1 }, true), [])).toEqual([
      { rule: 'URGENT', indicator: null },
    ]);
  });

  it('gives one alert per indicator, SHARP_DROP first', () => {
    expect(
      evaluateAlerts(with_({ memory: 1 }), [good, { ...good, memory: 3 }]),
    ).toEqual([{ rule: 'SHARP_DROP', indicator: 'memory' }]);
    expect(
      evaluateAlerts(with_({ memory: 1 }), [
        { ...good, memory: 3 },
        { ...good, memory: 3 },
      ]),
    ).toEqual([{ rule: 'SHARP_DROP', indicator: 'memory' }]);
  });

  it('does not count a rise then a fall as two drops', () => {
    expect(
      evaluateAlerts(with_({ home: 2 }), [
        { ...good, home: 3 },
        { ...good, home: 2 },
      ]),
    ).toEqual([]);
  });
});
