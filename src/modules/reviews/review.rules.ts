const DAY = 86_400_000;

/** How long after the visit its circle may write, change or withdraw a review. */
export const REVIEW_WINDOW_DAYS = 14;
/** Below this many reviews, families see "new" rather than an average. */
export const MIN_REVIEWS_SHOWN = 3;
/** At or below this, the team looks at the review. */
export const LOW_RATING = 2;

/** End of the review window of a done visit, else null. */
export function reviewOpenUntil(visit: {
  status: string;
  scheduledEnd: Date;
  checkOutAt: Date | null;
}): Date | null {
  if (visit.status !== 'DONE') return null;
  const end = visit.checkOutAt ?? visit.scheduledEnd;
  return new Date(end.getTime() + REVIEW_WINDOW_DAYS * DAY);
}

/** One decimal, as shown with the stars. */
export function average(ratings: number[]): number | null {
  if (ratings.length === 0) return null;
  const sum = ratings.reduce((a, b) => a + b, 0);
  return Math.round((sum / ratings.length) * 10) / 10;
}
