import { DAY, GAP_MARKED } from './timelineScale';

/** The calendar unit that the background names. */
export type PeriodUnit = 'day' | 'month' | 'year';

/** One day, month or year on the trunk. The first and last reach past the ends of the timeline. */
export interface Period {
  start: number;
  from: number;
  to: number;
}

/** A unit is used from the zoom at which one of it is this wide. */
const LEAST_WIDTH = 200;

export const periodUnit = (zoom: number): PeriodUnit =>
  DAY * zoom >= LEAST_WIDTH ? 'day' : 30 * DAY * zoom >= LEAST_WIDTH ? 'month' : 'year';

/** Local calendar, like the date ticks. */
export function periodStart(time: number, unit: PeriodUnit): number {
  const date = new Date(time);
  return new Date(
    date.getFullYear(),
    unit === 'year' ? 0 : date.getMonth(),
    unit === 'day' ? date.getDate() : 1
  ).getTime();
}

/** Counts days, months or years, so that neighbours always differ by one. */
export function periodNumber(start: number, unit: PeriodUnit): number {
  const date = new Date(start);
  if (unit === 'year') return date.getFullYear();
  if (unit === 'month') return date.getFullYear() * 12 + date.getMonth();
  return Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY);
}

/**
 * Cuts the trunk into periods. `starts` holds the period start of each point. Where the trunk
 * keeps to time, a boundary is at its exact place. In a shortened stretch it moves to the middle,
 * where the trunk is broken and names the time it skips, so that the days on both sides get equal
 * room. It gets there gradually, or it would jump while zooming.
 */
export function cutPeriods(
  points: ArrayLike<number>,
  positions: ArrayLike<number>,
  starts: ArrayLike<number>,
  zoom: number
): Period[] {
  const periods: Period[] = [{ start: starts[0], from: -Infinity, to: Infinity }];
  for (let index = 1; index < points.length; index += 1) {
    if (starts[index] === starts[index - 1]) continue;
    const length = points[index] - points[index - 1];
    const [from, to] = [positions[index - 1], positions[index]];
    const exact = from + ((starts[index] - points[index - 1]) / length) * (to - from);
    const broken = Math.min(1, Math.max(0, (length * zoom) / GAP_MARKED - 1));
    const at = exact + ((from + to) / 2 - exact) * broken;
    periods[periods.length - 1].to = at;
    periods.push({ start: starts[index], from: at, to: Infinity });
  }
  return periods;
}
