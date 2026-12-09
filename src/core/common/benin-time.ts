// Bénin is UTC+1 all year (no daylight saving time).
const OFFSET_MS = 60 * 60 * 1000;

/** First instant of the Bénin calendar month containing `now`. */
export function beninMonthStart(now: Date): Date {
  const local = new Date(now.getTime() + OFFSET_MS);
  return new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - OFFSET_MS,
  );
}

/** First instant of the Bénin calendar day containing `now`. */
export function beninDayStart(now: Date): Date {
  const local = new Date(now.getTime() + OFFSET_MS);
  return new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) -
      OFFSET_MS,
  );
}

/** dd/mm/yyyy as read in Bénin. */
export function beninDate(at: Date): string {
  const local = new Date(at.getTime() + OFFSET_MS);
  const dd = String(local.getUTCDate()).padStart(2, '0');
  const mm = String(local.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${local.getUTCFullYear()}`;
}
