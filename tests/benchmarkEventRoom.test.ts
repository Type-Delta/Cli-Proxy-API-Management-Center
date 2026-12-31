import { describe, expect, test } from 'bun:test';
import {
  dateRange,
  historyOverlayTop,
  withEventRoom,
} from '@/features/analytics/views/benchmarks/benchmarkCharts';
import type { TargetSeries } from '@/features/analytics/views/benchmarks/benchmarkModel';

const DAY = 86_400_000;
const series = (...days: number[]) =>
  ({
    points: days.map((day) => ({ set: { started_at: new Date(day * DAY).toISOString() } })),
  }) as unknown as TargetSeries;

describe('timeline events on the benchmark charts', () => {
  test('asks for the time the date axis shows, over every series', () => {
    expect(dateRange([series(100, 110), series(105, 200)])).toEqual({
      start: 92 * DAY,
      end: 208 * DAY,
    });
    // One run still has half a day on both sides.
    expect(dateRange([series(100)])).toEqual({ start: 99.5 * DAY, end: 100.5 * DAY });
    expect(dateRange([series()])).toEqual({ start: 0, end: 0 });
  });

  test('raises only the top of the plot', () => {
    expect(withEventRoom({ grid: { left: 8, top: 24 }, series: [] })).toEqual({
      grid: { left: 8, top: 40 },
      series: [],
    });
  });

  test('places controls inside the plot below the event and setup band', () => {
    expect(historyOverlayTop(true)).toBe(44);
    expect(historyOverlayTop(false)).toBe(28);
  });
});
