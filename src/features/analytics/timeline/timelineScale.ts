/*
 * The squeezed time scale. Pixels follow time until a stretch without events grows past
 * `GAP_LIMIT`; from there it grows only with its logarithm, at every zoom. Between two
 * neighbouring points the scale is linear, so time and pixels convert both ways exactly.
 */

export const GAP_LIMIT = 130;
const GAP_GROWTH = 26;

/** A shortened stretch must hide a clear amount of time before it is drawn as one. */
export const GAP_MARKED = GAP_LIMIT * 1.35;

export const squeeze = (pixels: number) =>
  pixels <= GAP_LIMIT ? pixels : GAP_LIMIT + GAP_GROWTH * Math.log(pixels / GAP_LIMIT);

export const unsqueeze = (pixels: number) =>
  pixels <= GAP_LIMIT ? pixels : GAP_LIMIT * Math.exp((pixels - GAP_LIMIT) / GAP_GROWTH);

/** How many entries of the sorted `values` are at or below `value`. */
export function countUpTo(values: ArrayLike<number>, value: number): number {
  let low = 0;
  let high = values.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (values[middle] <= value) low = middle + 1;
    else high = middle;
  }
  return low;
}

export interface TimelineScale {
  /** Sorted, distinct times with something at them. Never empty. */
  points: Float64Array;
  /** Pixel position of each point; the first is 0. */
  positions: Float64Array;
  /** Pixels per millisecond where nothing is squeezed. */
  zoom: number;
  size: number;
  toPixel: (time: number) => number;
  toTime: (pixel: number) => number;
}

export function createScale(points: Float64Array, zoom: number): TimelineScale {
  const count = points.length;
  const positions = new Float64Array(count);
  for (let index = 1; index < count; index += 1) {
    positions[index] = positions[index - 1] + squeeze((points[index] - points[index - 1]) * zoom);
  }
  const size = positions[count - 1];
  return {
    points,
    positions,
    zoom,
    size,
    toPixel(time) {
      const index = countUpTo(points, time) - 1;
      if (index < 0) return -squeeze((points[0] - time) * zoom);
      if (index === count - 1) return size + squeeze((time - points[index]) * zoom);
      const share = (time - points[index]) / (points[index + 1] - points[index]);
      return positions[index] + share * (positions[index + 1] - positions[index]);
    },
    toTime(pixel) {
      if (pixel < 0) return points[0] - unsqueeze(-pixel) / zoom;
      const index = countUpTo(positions, pixel) - 1;
      if (index === count - 1) return points[index] + unsqueeze(pixel - size) / zoom;
      const share = (pixel - positions[index]) / (positions[index + 1] - positions[index]);
      return points[index] + share * (points[index + 1] - points[index]);
    },
  };
}

/** The zoom at which `points` span `width` pixels, within the given limits. */
export function zoomToFit(points: Float64Array, width: number, min: number, max: number): number {
  let low = Math.log(min);
  let high = Math.log(max);
  for (let step = 0; step < 40; step += 1) {
    const middle = (low + high) / 2;
    const zoom = Math.exp(middle);
    let size = 0;
    for (let index = 1; index < points.length; index += 1) {
      size += squeeze((points[index] - points[index - 1]) * zoom);
    }
    if (size > width) high = middle;
    else low = middle;
  }
  return Math.exp(low);
}

const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** Tick steps from fine to coarse. Days and longer follow the calendar, not a fixed length. */
const TICK_STEPS = [
  ...[SECOND, 5 * SECOND, 15 * SECOND, MINUTE, 5 * MINUTE, 15 * MINUTE],
  ...[HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR, DAY, 2 * DAY, 7 * DAY],
  ...[30 * DAY, 91 * DAY, 365 * DAY, 3650 * DAY],
];

export const tickStep = (zoom: number, minPixels: number) =>
  TICK_STEPS.find((step) => step * zoom >= minPixels) ?? 3650 * DAY;

/** Local calendar ticks in `[from, to)`. */
export function ticksBetween(from: number, to: number, step: number): number[] {
  const ticks: number[] = [];
  if (step < DAY) {
    const offset = new Date(from).getTimezoneOffset() * MINUTE;
    const first = Math.ceil((from - offset) / step) * step + offset;
    for (let time = first; time < to; time += step) ticks.push(time);
    return ticks;
  }
  const date = new Date(from);
  date.setHours(0, 0, 0, 0);
  if (step >= 30 * DAY) date.setDate(1);
  if (step >= 365 * DAY) date.setMonth(0);
  while (date.getTime() < to) {
    const day = date.getDate() - 1;
    const wanted =
      step <= DAY ||
      (step === 2 * DAY && day % 2 === 0 && day < 30) ||
      (step === 7 * DAY && day % 7 === 0 && day < 28) ||
      step === 30 * DAY ||
      (step === 91 * DAY && date.getMonth() % 3 === 0) ||
      step === 365 * DAY ||
      (step > 365 * DAY && date.getFullYear() % 10 === 0);
    if (wanted && date.getTime() >= from) ticks.push(date.getTime());
    if (step >= 365 * DAY) date.setFullYear(date.getFullYear() + 1);
    else if (step >= 30 * DAY) date.setMonth(date.getMonth() + 1);
    else date.setDate(date.getDate() + 1);
  }
  return ticks;
}
