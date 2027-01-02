import { describe, expect, test } from 'bun:test';
import { createBackdrop } from '@/features/analytics/timeline/timelineBackdrop';
import {
  BIOMES,
  WIDE,
  braille,
  eachDot,
  eachLandscapeDot,
  eachLetteringDot,
  landscape,
  lettering,
  pickBiomes,
} from '@/features/analytics/timeline/timelineBraille';
import { createTimelineDates } from '@/features/analytics/timeline/timelineDates';
import {
  cutPeriods,
  periodNumber,
  periodStart,
  periodUnit,
  type PeriodUnit,
} from '@/features/analytics/timeline/timelinePeriods';
import { DAY, GAP_MARKED, createScale } from '@/features/analytics/timeline/timelineScale';

const HOUR = DAY / 24;
const at = (month: number, day: number, hour = 0) => new Date(2026, month - 1, day, hour).getTime();

function cut(times: number[], zoom: number, unit: PeriodUnit = 'day') {
  const points = Float64Array.from(times);
  const scale = createScale(points, zoom);
  const starts = points.map((time) => periodStart(time, unit));
  return { scale, periods: cutPeriods(points, scale.positions, starts, zoom) };
}

describe('timeline background', () => {
  test('zoom picks days, then months, then years', () => {
    const units = [500, 199, 7, 6, 0.1].map((dayWidth) => periodUnit(dayWidth / DAY));
    expect(units).toEqual(['day', 'month', 'month', 'year', 'year']);
  });

  test('a boundary lies exactly on its date where the trunk keeps to time', () => {
    const { scale, periods } = cut([at(3, 1, 20), at(3, 2, 6), at(3, 2, 12)], 100 / DAY);
    expect(periods.map((period) => period.start)).toEqual([at(3, 1), at(3, 2)]);
    expect(periods[1].from).toBeCloseTo(scale.toPixel(at(3, 2)), 6);
  });

  test('a shortened stretch is cut in the middle and skips the days without events', () => {
    const { scale, periods } = cut([at(3, 1, 23), at(3, 9, 1)], 400 / DAY);
    expect(periods.map((period) => new Date(period.start).getDate())).toEqual([1, 9]);
    expect(periods[0].to).toBeCloseTo(scale.size / 2, 6);
  });

  test('a boundary does not jump while zooming makes its stretch a shortened one', () => {
    const times = [at(3, 1, 22), at(3, 2, 20)];
    const zoom = GAP_MARKED / (22 * HOUR);
    const before = cut(times, zoom * 0.999).periods[0].to;
    const after = cut(times, zoom * 1.001).periods[0].to;
    expect(Math.abs(after - before)).toBeLessThan(0.5);
  });

  test('periods join without gaps and reach past both ends', () => {
    const times = Array.from({ length: 60 }, (_, index) => at(1, 1) + index * index * 5 * HOUR);
    for (const unit of ['day', 'month', 'year'] as const) {
      const { periods } = cut(times, 300 / DAY, unit);
      expect(periods[0].from).toBe(-Infinity);
      expect(periods[periods.length - 1].to).toBe(Infinity);
      for (let index = 1; index < periods.length; index += 1) {
        expect(periods[index].from).toBe(periods[index - 1].to);
        expect(periods[index].start).toBeGreaterThan(periods[index - 1].start);
      }
    }
  });

  test('neighbours differ by one over a month, a year and a clock change', () => {
    for (const [unit, step] of [
      ['day', (n: number) => new Date(2026, 1, 20 + n)],
      ['month', (n: number) => new Date(2026, 9 + n, 1)],
      ['year', (n: number) => new Date(2026 + n, 0, 1)],
    ] as const)
      for (let n = 0; n < 60; n += 1)
        expect(
          periodNumber(step(n + 1).getTime(), unit) - periodNumber(step(n).getTime(), unit)
        ).toBe(1);
  });

  test('names a day, month and year, and the small line says what the name leaves out', () => {
    const dates = createTimelineDates('en');
    const time = at(12, 28, 15);
    expect(dates.period(time, 'day')).toEqual({ name: '28', rest: 'MON, DEC 2026' });
    expect(dates.period(time, 'month')).toEqual({ name: 'DEC', rest: '2026' });
    expect(dates.period(time, 'year')).toEqual({ name: '2026', rest: '' });
    expect(createTimelineDates('tr').period(at(4, 1), 'month').name).toBe('NİS');
  });
});

/** The raised dots of a picture, as `x,y`. */
function dotsOf(rows: string[]): Set<string> {
  const dots = new Set<string>();
  eachDot(rows, (x, y) => dots.add(`${x},${y}`));
  return dots;
}

describe('braille art', () => {
  test('a dot comes back at the place it was raised', () => {
    const places = ['0,0', '1,0', '0,3', '1,3', '5,6'];
    const rows = braille(3, 2, (x, y) => (places.includes(`${x},${y}`) ? 1 : 0));
    expect(rows.length).toBe(2);
    expect(rows[0]).toBe('\u28c9\u2800\u2800');
    expect([...dotsOf(rows)].sort()).toEqual([...places].sort());
  });

  test('shade is the share of raised dots', () => {
    for (const shade of [0, 0.25, 0.5, 1])
      expect(dotsOf(braille(16, 8, () => shade)).size / (32 * 32)).toBe(shade);
  });

  test('every biome fills its grid, stays the same and keeps clear of the page controls', () => {
    BIOMES.forEach((_, biome) => {
      const rows = landscape(biome, 60);
      expect(rows).toEqual(landscape(biome, 60));
      expect(rows.length).toBe(60);
      expect(rows.every((row) => row.length === WIDE / 2)).toBe(true);
      expect(dotsOf(rows.slice(0, 4)).size).toBe(0);
      expect(dotsOf(rows.slice(45)).size).toBeGreaterThan(500);
    });
  });

  test('a biome repeats without a seam', () => {
    BIOMES.forEach((_, biome) => {
      const dots = dotsOf(landscape(biome, 60));
      /** Dots that differ between a column and the one a dither pattern further. */
      const change = (x: number) => {
        let count = 0;
        for (let y = 0; y < 240; y += 1)
          if (dots.has(`${x},${y}`) !== dots.has(`${(x + 8) % WIDE},${y}`)) count += 1;
        return count;
      };
      const inside = Array.from({ length: WIDE - 8 }, (_, x) => change(x));
      const seam = Array.from({ length: 8 }, (_, index) => change(WIDE - 8 + index));
      expect(Math.max(...seam)).toBeLessThanOrEqual(Math.max(...inside));
    });
  });

  test('two different biomes never look alike at any height', () => {
    const pictures = BIOMES.map((_, biome) => landscape(biome, 60));
    for (const [from, to] of [
      [8, 20],
      [20, 34],
      [34, 60],
    ])
      for (let a = 0; a < pictures.length; a += 1)
        for (let b = a + 1; b < pictures.length; b += 1) {
          const [one, other] = [pictures[a], pictures[b]].map((rows) =>
            dotsOf(rows.slice(from, to))
          );
          const shared = [...one].filter((dot) => other.has(dot)).length;
          expect(shared / (one.size + other.size - shared)).toBeLessThan(0.45);
        }
  });

  test('neighbouring periods never share a biome, also across skipped days', () => {
    const week = Array.from({ length: 30 }, (_, day) => 20_000 + day);
    const own = pickBiomes(week);
    expect(own.slice(0, 7).sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
    for (const days of [week, [3, 10, 17, 24, 25], [-7, 0, 7, 8, 15]]) {
      const biomes = pickBiomes(days);
      for (let index = 1; index < biomes.length; index += 1)
        expect(biomes[index]).not.toBe(biomes[index - 1]);
    }
  });

  test('letters keep their shape and get lighter downwards', () => {
    const rows = lettering(20, 20, (x) => (x < 20 ? 1 : 0));
    const dots = [...dotsOf(rows)];
    expect(dots.every((dot) => Number(dot.split(',')[0]) < 20)).toBe(true);
    expect(dotsOf(rows.slice(0, 2)).size).toBeGreaterThan(dotsOf(rows.slice(18)).size * 1.5);
  });

  test('direct dot streaming matches braille packing for every biome and lettering', () => {
    BIOMES.forEach((_, biome) => {
      const packed = dotsOf(landscape(biome, 30));
      const streamed = new Set<string>();
      eachLandscapeDot(biome, 30, (x, y) => streamed.add(`${x},${y}`));
      expect(streamed).toEqual(packed);
    });

    const cover = (x: number, y: number) => ((x + y) % 5 < 3 ? 0.8 : 0.2);
    const packedLetters = dotsOf(lettering(12, 10, cover));
    const streamedLetters = new Set<string>();
    eachLetteringDot(12, 10, cover, (x, y) => streamedLetters.add(`${x},${y}`));
    expect(streamedLetters).toEqual(packedLetters);
  });

  test('backdrop preserves cache on no-op setStyle and reuses cached art while resizing', () => {
    let createdCanvases = 0;
    const makeCtx = (owner: { width: number; height: number }) => ({
      canvas: owner,
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      fillStyle: '',
      strokeStyle: '',
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      lineWidth: 1,
      lineJoin: 'round',
      save() {},
      restore() {},
      beginPath() {},
      rect() {},
      clip() {},
      scale() {},
      translate() {},
      setTransform() {},
      clearRect() {},
      fillText() {},
      strokeText() {},
      roundRect() {},
      fill() {},
      drawImage() {},
      measureText(text: string) {
        return { width: text.length * 60, actualBoundingBoxAscent: 80 };
      },
      getImageData(_x: number, _y: number, w: number, h: number) {
        return { data: new Uint8ClampedArray(Math.max(1, w * h * 4)) };
      },
    });
    const makeCanvas = () => {
      createdCanvases += 1;
      const canvas = { width: 100, height: 100, getContext: () => ctx };
      const ctx = makeCtx(canvas);
      return canvas as unknown as HTMLCanvasElement;
    };

    const prevDocument = globalThis.document;
    const prevWindow = globalThis.window;
    globalThis.document = {
      createElement: () => makeCanvas(),
    } as unknown as Document;
    globalThis.window = {
      matchMedia: () => ({ matches: false }),
      setTimeout: () => 0,
      clearTimeout() {},
    } as unknown as Window & typeof globalThis;

    try {
      const target = makeCanvas();
      const backdrop = createBackdrop(target, () => ({ name: 'DEC', rest: '2026' }));
      const style = { ink: '#336699', font: 'sans-serif', mono: 'monospace' };
      backdrop.setStyle(style);

      const scale = createScale(Float64Array.from([at(12, 1), at(12, 20)]), 10 / DAY);
      const baseView = {
        scale,
        camera: 0,
        width: 1200,
        height: 600,
        floor: 520,
        top: 90,
        cards: 240,
        first: 0,
        last: scale.size,
        column: 100,
        ratio: 1,
        vertical: false,
      };

      // First draw builds the visible biome + name sprite (art + mask).
      backdrop.draw({ ...baseView, resizing: false }, 0);
      const afterFirstDraw = createdCanvases;
      expect(afterFirstDraw).toBeGreaterThan(2);

      // Re-applying identical style tokens must not invalidate the cache.
      backdrop.setStyle({ ...style });
      backdrop.draw({ ...baseView, resizing: false }, 16);
      expect(createdCanvases).toBe(afterFirstDraw);

      // Resizing with intermediate dimensions reuses cached biome and name sprites without allocating.
      backdrop.draw({ ...baseView, width: 1050, height: 540, floor: 460, resizing: true }, 32);
      backdrop.draw({ ...baseView, width: 960, height: 500, floor: 420, resizing: true }, 48);
      expect(createdCanvases).toBe(afterFirstDraw);

      // Once resize settles, exact art for the final dimensions is built.
      backdrop.draw({ ...baseView, width: 960, height: 500, floor: 420, resizing: false }, 200);
      expect(createdCanvases).toBeGreaterThan(afterFirstDraw);

      backdrop.destroy();
    } finally {
      globalThis.document = prevDocument;
      globalThis.window = prevWindow;
    }
  });
});
