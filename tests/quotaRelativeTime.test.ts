/**
 * Relative-time formatting for quota cards.
 */

import { describe, expect, test } from 'bun:test';
import {
  buildResetDisplay,
  formatInstantShort,
  formatQuotaResetTime,
  formatResetInstant,
  formatRelativeInstant,
  relativeDuration,
} from '@/utils/quota';
import { DAY_MS, HOUR_MS, MINUTE_MS } from '@/utils/time/durations';

const NOW = new Date(2026, 7, 2, 12, 0, 0).getTime();

describe('relativeDuration', () => {
  const units = (targetMs: number) => relativeDuration(targetMs, NOW).units;

  test('keeps the two most significant units', () => {
    expect(units(NOW + 6 * HOUR_MS + 23 * MINUTE_MS)).toEqual([
      { value: 6, unit: 'hour' },
      { value: 23, unit: 'minute' },
    ]);
    expect(units(NOW + 2 * DAY_MS + 5 * HOUR_MS + 59 * MINUTE_MS)).toEqual([
      { value: 2, unit: 'day' },
      { value: 5, unit: 'hour' },
    ]);
    expect(units(NOW + 23 * MINUTE_MS)).toEqual([{ value: 23, unit: 'minute' }]);
  });

  test('drops a zero second unit instead of printing "0m"', () => {
    expect(units(NOW + 6 * HOUR_MS + 10_000)).toEqual([{ value: 6, unit: 'hour' }]);
    expect(units(NOW + 3 * DAY_MS + 20 * MINUTE_MS)).toEqual([{ value: 3, unit: 'day' }]);
  });

  test('truncates, so a deadline never appears further off than it is', () => {
    // Rounding up would turn these into "24h" and "60m".
    expect(units(NOW + DAY_MS - 1)).toEqual([
      { value: 23, unit: 'hour' },
      { value: 59, unit: 'minute' },
    ]);
    expect(units(NOW + HOUR_MS - 1)).toEqual([{ value: 59, unit: 'minute' }]);
  });

  test('past instants are flagged rather than clamped to the future', () => {
    expect(relativeDuration(NOW - 3 * DAY_MS, NOW)).toEqual({
      past: true,
      units: [{ value: 3, unit: 'day' }],
    });
  });

  test('sub-minute gaps floor to one minute in both directions', () => {
    expect(units(NOW + 1)).toEqual([{ value: 1, unit: 'minute' }]);
    expect(units(NOW)).toEqual([{ value: 1, unit: 'minute' }]);
    expect(relativeDuration(NOW - 1, NOW).past).toBe(true);
  });
});

describe('formatRelativeInstant', () => {
  const gap = NOW + 6 * HOUR_MS + 23 * MINUTE_MS;

  test('labels use compact units', () => {
    expect(formatRelativeInstant(gap, NOW, 'en')).toBe('in 6h 23m');
    expect(formatRelativeInstant(gap, NOW, 'zh-CN')).toContain('小时');
    expect(formatRelativeInstant(NOW + 11 * DAY_MS, NOW, 'zh-TW')).toContain('天');
    expect(formatRelativeInstant(gap, NOW, 'ru')).toBeTruthy();
  });

  test('tooltips spell the units out', () => {
    expect(formatRelativeInstant(gap, NOW, 'en', 'long')).toBe('in 6 hours 23 minutes');
    expect(formatRelativeInstant(NOW + 2 * HOUR_MS, NOW, 'en', 'long')).toBe('in 2 hours');
  });

  test('distinguishes past from future', () => {
    expect(formatRelativeInstant(NOW - 3 * DAY_MS, NOW, 'en')).toBe('3d ago');
  });

  test('falls back instead of throwing on an unusable locale tag', () => {
    expect(() => formatRelativeInstant(NOW + DAY_MS, NOW, 'not-a-locale!!')).not.toThrow();
    expect(formatRelativeInstant(NOW + DAY_MS, NOW, 'not-a-locale!!')).toBeTruthy();
  });
});

describe('formatInstantShort', () => {
  test('matches the shape the baked reset labels already use', () => {
    const iso = new Date(2026, 7, 13, 14, 30).toISOString();
    expect(formatInstantShort(new Date(iso).getTime())).toBe(formatQuotaResetTime(iso));
  });

  test('degrades to a dash rather than "Invalid Date"', () => {
    expect(formatInstantShort(Number.NaN)).toBe('-');
  });
});

describe('formatResetInstant', () => {
  // Monday, so the "today is Monday" calendar-day cases read directly.
  const MONDAY = new Date(2026, 7, 3, 12, 0, 0).getTime();

  test('uses the short weekday for instants inside six calendar days', () => {
    expect(formatResetInstant(MONDAY, MONDAY, 'en')).toBe('Mon, 12:00');
    expect(formatResetInstant(MONDAY + DAY_MS, MONDAY, 'en')).toBe('Tue, 12:00');
    expect(formatResetInstant(MONDAY + 6 * DAY_MS, MONDAY, 'en')).toBe('Sun, 12:00');
  });

  test('falls back to the compact date at seven calendar days', () => {
    // Next Monday at 00:05 is seven calendar days out even though it is under
    // 168 hours from Monday noon.
    const nextMonday = new Date(2026, 7, 10, 0, 5).getTime();
    expect(formatResetInstant(nextMonday, MONDAY, 'en')).toBe(formatInstantShort(nextMonday));
  });

  test('keeps the compact date for an instant in the past', () => {
    const past = new Date(2026, 7, 1, 9, 30).getTime();
    expect(formatResetInstant(past, MONDAY, 'en')).toBe(formatInstantShort(past));
  });

  test('distinguishes Sunday (six days) from the next Monday (seven days)', () => {
    const sunday = new Date(2026, 7, 9, 23, 59).getTime();
    const nextMonday = new Date(2026, 7, 10, 0, 5).getTime();
    expect(formatResetInstant(sunday, MONDAY, 'en')).toBe('Sun, 23:59');
    expect(formatResetInstant(nextMonday, MONDAY, 'en')).toBe(formatInstantShort(nextMonday));
  });

  test('renders the weekday in the requested language', () => {
    const german = formatResetInstant(MONDAY, MONDAY, 'de');
    expect(german).toContain(new Intl.DateTimeFormat('de', { weekday: 'short' }).format(MONDAY));
    expect(german).toContain('12:00');
    expect(german).not.toBe(formatResetInstant(MONDAY, MONDAY, 'en'));
  });

  test('degrades to a dash for a non-finite instant', () => {
    expect(formatResetInstant(Number.NaN, MONDAY, 'en')).toBe('-');
  });
});

describe('buildResetDisplay', () => {
  test('prefers the instant over a baked label so the format stays shared', () => {
    const at = NOW + 11 * DAY_MS;
    const display = buildResetDisplay('08-13 14:30', at, NOW, 'en');
    expect(display).not.toBeNull();
    expect(display?.absolute).toBe(formatResetInstant(at, NOW, 'en'));
    expect(display?.absolute).toBe(formatInstantShort(at));
    expect(display?.relative).toBe('in 11d');
  });

  test('keeps the baked label alone when the instant is missing', () => {
    // A store entry cached by an older build carries resetLabel but no resetAtMs.
    expect(buildResetDisplay('08-13 14:30', null, NOW, 'en')).toEqual({
      absolute: '08-13 14:30',
      relative: null,
      relativeFull: null,
    });
    expect(buildResetDisplay('08-13 14:30', undefined, NOW, 'en')?.relative).toBeNull();
  });

  test('derives the absolute half from the instant when no label was baked', () => {
    const at = NOW + 2 * HOUR_MS;
    const display = buildResetDisplay(undefined, at, NOW, 'en');
    expect(display?.absolute).toBe(formatResetInstant(at, NOW, 'en'));
    expect(display?.relative).toBe('in 2h');
    expect(display?.relativeFull).toBe('in 2 hours');
  });

  test('returns null when there is nothing to render', () => {
    expect(buildResetDisplay(undefined, null, NOW, 'en')).toBeNull();
    expect(buildResetDisplay('', null, NOW, 'en')).toBeNull();
    expect(buildResetDisplay('   ', null, NOW, 'en')).toBeNull();
    // '-' is the providers' own placeholder for "no reset known".
    expect(buildResetDisplay('-', null, NOW, 'en')).toBeNull();
  });

  test('treats a placeholder label with a real instant as renderable', () => {
    const display = buildResetDisplay('-', NOW + DAY_MS, NOW, 'en');
    expect(display?.absolute).toBe(formatResetInstant(NOW + DAY_MS, NOW, 'en'));
    expect(display?.relative).toBe('in 1d');
  });

  test('rejects a non-finite instant', () => {
    expect(buildResetDisplay(undefined, Number.NaN, NOW, 'en')).toBeNull();
    expect(buildResetDisplay('08-13 14:30', Number.POSITIVE_INFINITY, NOW, 'en')?.relative).toBeNull();
  });
});
