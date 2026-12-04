/** Bénin is UTC+1 all year (no daylight saving). */
export const LOCAL_OFFSET_MIN = 60;

interface Slot {
  weekday: number; // 1 = Monday … 7 = Sunday
  startMin: number;
  endMin: number;
}

function local(date: Date) {
  const shifted = new Date(date.getTime() + LOCAL_OFFSET_MIN * 60_000);
  const weekday = shifted.getUTCDay() === 0 ? 7 : shifted.getUTCDay();
  const day = shifted.toISOString().slice(0, 10);
  return {
    weekday,
    day,
    min: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
  };
}

/** True when the visit sits inside one availability slot, on one local day. */
export function fitsAvailability(
  start: Date,
  end: Date,
  slots: Slot[],
): boolean {
  const s = local(start);
  // The end is exclusive: a visit ending at midnight belongs to its start day.
  const e = local(new Date(end.getTime() - 60_000));
  if (s.day !== e.day) return false;
  const endMin = e.min + 1;
  return slots.some(
    (slot) =>
      slot.weekday === s.weekday &&
      slot.startMin <= s.min &&
      endMin <= slot.endMin,
  );
}
