// When is a tour due, and was a time slot missed? Pure functions in the property's time zone.
import { zonedParts, zonedTimeToUtc } from '@awd/shared';

export interface TourSchedule {
  everyMin: number;
  windows: { startMin: number; endMin: number }[];
}

export const minuteOfDay = (atMs: number, tz: string) => {
  const z = zonedParts(atMs, tz);
  return z.hour * 60 + z.minute;
};

export function inWindows(min: number, windows: TourSchedule['windows']): boolean {
  if (!windows.length) return true;
  return windows.some((w) =>
    w.startMin <= w.endMin ? min >= w.startMin && min < w.endMin : min >= w.startMin || min < w.endMin // overnight
  );
}

/** Start of the local day (midnight) containing atMs. */
function dayStartMs(atMs: number, tz: string) {
  const z = zonedParts(atMs, tz);
  return zonedTimeToUtc(z.year, z.month, z.day, 0, 0, tz);
}

/**
 * The slot that just ended, if we're within `checkWithinMin` of its end and it was inside the tour's windows.
 * Slots line up with local midnight: every 120 min → 00:00, 02:00, 04:00…
 */
export function slotJustEnded(
  nowMs: number,
  tz: string,
  s: TourSchedule,
  checkWithinMin = 10
): { id: string; startMs: number; endMs: number } | null {
  if (s.everyMin <= 0) return null;
  const day0 = dayStartMs(nowMs, tz);
  const slotMs = s.everyMin * 60_000;
  const idx = Math.floor((nowMs - day0) / slotMs);
  const curStart = day0 + idx * slotMs;
  if (nowMs - curStart >= checkWithinMin * 60_000) return null;
  const startMs = curStart - slotMs;
  if (!inWindows(minuteOfDay(startMs, tz), s.windows)) return null;
  return { id: String(startMs), startMs, endMs: curStart };
}

/** Was any patrol of this tour started inside the slot? */
export const slotCovered = (slot: { startMs: number; endMs: number }, runStarts: number[]) =>
  runStarts.some((t) => t >= slot.startMs && t < slot.endMs);
