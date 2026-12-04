import { INDICATORS, type NewAlert, type Scores } from './wellbeing.types.js';

/**
 * Rules of the early signal, without any model: URGENT when the box is
 * ticked; per indicator, SHARP_DROP (−2 since the previous check) else
 * TWO_DROPS (lower than the previous, itself lower than the one before).
 * `previous` is newest first.
 */
export function evaluateAlerts(
  current: Scores & { urgent: boolean },
  previous: Scores[],
): NewAlert[] {
  const alerts: NewAlert[] = [];
  if (current.urgent) alerts.push({ rule: 'URGENT', indicator: null });
  const [last, beforeLast] = previous;
  if (!last) return alerts;
  for (const indicator of INDICATORS) {
    const now = current[indicator];
    if (last[indicator] - now >= 2)
      alerts.push({ rule: 'SHARP_DROP', indicator });
    else if (
      beforeLast &&
      now < last[indicator] &&
      last[indicator] < beforeLast[indicator]
    )
      alerts.push({ rule: 'TWO_DROPS', indicator });
  }
  return alerts;
}
