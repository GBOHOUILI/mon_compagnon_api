/** Below these, a figure says more about the pilot's size than about us. */
export const MIN_VISITS_SHOWN = 20;
export const MIN_COMPANIONS_SHOWN = 5;
export const MAX_PUBLIC_COMPANIONS = 8;
export const MAX_TESTIMONIALS = 6;

export interface RawStats {
  visitsDone: number;
  verifiedCompanions: number;
  cities: string[];
}

export function shownStats(raw: RawStats) {
  const visits = raw.visitsDone >= MIN_VISITS_SHOWN;
  return {
    visitsDone: visits ? raw.visitsDone : null,
    verifiedCompanions:
      raw.verifiedCompanions >= MIN_COMPANIONS_SHOWN
        ? raw.verifiedCompanions
        : null,
    cities: visits
      ? [...raw.cities].sort((a, b) => a.localeCompare(b, 'fr'))
      : [],
  };
}
