import type { AlertRule } from '../../generated/prisma/client.js';

export const INDICATORS = [
  'appetite',
  'mood',
  'mobility',
  'memory',
  'home',
  'medsStock',
] as const;
export type Indicator = (typeof INDICATORS)[number];
export type Scores = Record<Indicator, number>;
export interface NewAlert {
  rule: AlertRule;
  indicator: Indicator | null;
}
