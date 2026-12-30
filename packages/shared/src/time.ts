// Apex Watch Dogs v2 — shift times in each property's own time zone (handles daylight saving).

export type ShiftPattern = '3x8' | '2x12' | '1x24';

export const SHIFT_HOURS: Record<ShiftPattern, number> = { '3x8': 8, '2x12': 12, '1x24': 24 };

/** Wall-clock parts of an instant in a time zone, e.g. America/New_York. */
export function zonedParts(atMs: number, timeZone: string) {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
  const p = Object.fromEntries(f.formatToParts(new Date(atMs)).map((x) => [x.type, x.value]));
  return {
    year: Number(p.year),
    month: Number(p.month),
    day: Number(p.day),
    hour: Number(p.hour),
    minute: Number(p.minute),
    second: Number(p.second)
  };
}

/** Offset of the time zone from UTC at that instant, in milliseconds. */
function offsetMs(atMs: number, timeZone: string): number {
  const z = zonedParts(atMs, timeZone);
  const asUtc = Date.UTC(z.year, z.month - 1, z.day, z.hour, z.minute, z.second);
  return asUtc - Math.floor(atMs / 1000) * 1000;
}

/** The instant a wall-clock time happens in a time zone (DST-safe). */
export function zonedTimeToUtc(y: number, mo: number, d: number, h: number, mi: number, timeZone: string): number {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const first = guess - offsetMs(guess, timeZone);
  const second = guess - offsetMs(first, timeZone);
  return second;
}

export interface ShiftWindow {
  /** stable id, e.g. 2026-12-30_2 for the third shift of that day */
  id: string;
  startMs: number;
  endMs: number;
}

/**
 * The shift that contains atMs. shiftStartHour is when the first shift of the day starts (0–23).
 * Example: 3x8 starting at 7 → 07:00–15:00, 15:00–23:00, 23:00–07:00.
 */
export function shiftWindowAt(atMs: number, pattern: ShiftPattern, shiftStartHour: number, timeZone: string): ShiftWindow {
  const len = SHIFT_HOURS[pattern];
  const perDay = 24 / len;
  const z = zonedParts(atMs, timeZone);
  // the "shift day" starts at shiftStartHour; before that we're still in the previous shift day
  let dayStart = zonedTimeToUtc(z.year, z.month, z.day, shiftStartHour, 0, timeZone);
  if (atMs < dayStart) {
    const prev = zonedParts(dayStart - 12 * 3600_000 - 1, timeZone);
    dayStart = zonedTimeToUtc(prev.year, prev.month, prev.day, shiftStartHour, 0, timeZone);
  }
  const dz = zonedParts(dayStart, timeZone);
  for (let i = 0; i < perDay; i++) {
    const startMs = zonedTimeToUtc(dz.year, dz.month, dz.day, shiftStartHour + i * len, 0, timeZone);
    const endMs = zonedTimeToUtc(dz.year, dz.month, dz.day, shiftStartHour + (i + 1) * len, 0, timeZone);
    if (atMs >= startMs && atMs < endMs) {
      const id = `${dz.year}-${String(dz.month).padStart(2, '0')}-${String(dz.day).padStart(2, '0')}_${i}`;
      return { id, startMs, endMs };
    }
  }
  // unreachable for valid input; fall back to a window starting now
  return { id: `x_${atMs}`, startMs: atMs, endMs: atMs + len * 3600_000 };
}
