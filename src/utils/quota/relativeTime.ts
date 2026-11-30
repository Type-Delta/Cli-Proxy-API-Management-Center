/**
 * Relative time beside absolute time.
 *
 * A quota card used to say `08-13 14:30` and leave the arithmetic to the
 * reader. The absolute instant is what you need to plan around; the relative
 * one ("in 11d 4h") is what you need to *react* to. Showing both costs one
 * short span and removes the mental subtraction, so every date on a card now
 * carries its own countdown.
 *
 * Pure and clock-free — `nowMs` is always passed in, so every case is directly
 * testable and the caller decides how often it ticks (see `useNow`).
 */

import i18n from '@/i18n';
import { DAY_MS, HOUR_MS, MINUTE_MS } from '@/utils/time/durations';

export interface RelativeDurationUnit {
  value: number;
  unit: 'day' | 'hour' | 'minute';
}

export interface RelativeDuration {
  past: boolean;
  /** The two most significant non-zero units, largest first (`6h 23m`, `2d 5h`, `23m`). */
  units: RelativeDurationUnit[];
}

/**
 * The gap split into its two most significant units, each truncated.
 *
 * Truncation is the ordinary countdown convention ("6h 23m left" holds until the
 * next minute ticks off) and errs in the safe direction for a deadline: it never
 * claims more time than remains. A zero second unit is dropped (`in 6h`, not
 * `in 6h 0m`), and sub-minute gaps floor to one minute so nothing reads "in 0m".
 */
export function relativeDuration(targetMs: number, nowMs: number): RelativeDuration {
  const delta = targetMs - nowMs;
  const totalMinutes = Math.max(1, Math.floor(Math.abs(delta) / MINUTE_MS));
  const days = Math.floor(totalMinutes / (DAY_MS / MINUTE_MS));
  const hours = Math.floor((totalMinutes % (DAY_MS / MINUTE_MS)) / (HOUR_MS / MINUTE_MS));
  const minutes = totalMinutes % (HOUR_MS / MINUTE_MS);
  const all: RelativeDurationUnit[] = [
    { value: days, unit: 'day' },
    { value: hours, unit: 'hour' },
    { value: minutes, unit: 'minute' },
  ];
  const first = all.findIndex((part) => part.value > 0);
  return {
    past: delta < 0,
    units: all.slice(first, first + 2).filter((part) => part.value > 0),
  };
}

export type RelativeTimeStyle = 'narrow' | 'long';

/**
 * Unit formatters are cached per locale and style: this runs once per quota row
 * per minute, and constructing an Intl formatter is the expensive part.
 */
const unitFormatters = new Map<string, Intl.NumberFormat>();

function getUnitFormatter(
  locale: string | undefined,
  unit: RelativeDurationUnit['unit'],
  style: RelativeTimeStyle
): Intl.NumberFormat {
  const key = `${locale ?? ''}|${unit}|${style}`;
  const cached = unitFormatters.get(key);
  if (cached) return cached;

  const options: Intl.NumberFormatOptions = { style: 'unit', unit, unitDisplay: style };
  let formatter: Intl.NumberFormat;
  try {
    formatter = new Intl.NumberFormat(locale, options);
  } catch {
    // An unexpected `resolvedLanguage` throws RangeError rather than falling
    // back on its own. A countdown in the wrong language beats no card at all.
    formatter = new Intl.NumberFormat(undefined, options);
  }
  unitFormatters.set(key, formatter);
  return formatter;
}

/**
 * Localized relative phrase. `narrow` is the card label (`in 6h 23m`, `6小时 23分钟后`);
 * `long` spells the units out for tooltips (`in 6 hours 23 minutes`).
 */
export function formatRelativeInstant(
  targetMs: number,
  nowMs: number,
  locale?: string,
  style: RelativeTimeStyle = 'narrow'
): string {
  const { past, units } = relativeDuration(targetMs, nowMs);
  const duration = units
    .map(({ value, unit }) => getUnitFormatter(locale, unit, style).format(value))
    .join(' ');
  const key = past ? 'quota_management.relative_past' : 'quota_management.relative_future';
  return locale ? i18n.getFixedT(locale)(key, { duration }) : i18n.t(key, { duration });
}

/**
 * Formatters for the near-term reset shape are cached per locale for the same
 * reason as the relative ones: this runs once per quota row per minute.
 */
const resetWeekdayFormatters = new Map<string, Intl.DateTimeFormat>();
const resetClockFormatters = new Map<string, Intl.DateTimeFormat>();

function getResetFormatter(
  cache: Map<string, Intl.DateTimeFormat>,
  locale: string | undefined,
  options: Intl.DateTimeFormatOptions
): Intl.DateTimeFormat {
  const key = locale ?? '';
  const cached = cache.get(key);
  if (cached) return cached;

  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat(locale, options);
  } catch {
    formatter = new Intl.DateTimeFormat(undefined, options);
  }
  cache.set(key, formatter);
  return formatter;
}

/**
 * Absolute instant in the shape every quota row already uses (`MM-DD HH:mm`,
 * browser-local, 24-hour). Kept in one place so the reset labels baked at fetch
 * time and the ones formatted at render time can never drift apart.
 */
export function formatInstantShort(ms: number): string {
  if (!Number.isFinite(ms)) return '-';
  return new Date(ms).toLocaleString(undefined, {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

/**
 * Reset/expiry instant in the shape the reader needs at that distance.
 *
 * A reset inside the next six local calendar days reads better as `Mon, 10:32`
 * than as a bare date; anything further out — or already past — keeps the
 * year-less `MM/DD, HH:mm` compact form, so a weekday alone never has to carry
 * the ambiguity of "which Monday". The comparison is between local midnights,
 * not elapsed hours: a reset next Monday at 00:05 is seven calendar days away
 * even though it is under 168 hours from Monday noon.
 */
export function formatResetInstant(ms: number, nowMs: number, locale?: string): string {
  if (!Number.isFinite(ms)) return '-';
  const target = new Date(ms);
  const today = new Date(nowMs);
  target.setHours(0, 0, 0, 0);
  today.setHours(0, 0, 0, 0);
  const calendarDays = Math.round((target.getTime() - today.getTime()) / DAY_MS);
  if (calendarDays < 0 || calendarDays > 6) return formatInstantShort(ms);
  const weekday = getResetFormatter(resetWeekdayFormatters, locale, { weekday: 'short' }).format(
    ms
  );
  const time = getResetFormatter(resetClockFormatters, locale, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(ms);
  return `${weekday}, ${time}`;
}

export interface ResetDisplay {
  absolute: string;
  /** Null when no usable instant was available — render the absolute half alone. */
  relative: string | null;
  /** `relative` with units spelled out, for tooltips. */
  relativeFull: string | null;
}

/**
 * Pair a freshly formatted absolute half with a freshly computed relative one.
 *
 * Whenever an instant is usable it wins for both halves, so every provider body
 * renders the absolute half through the shared `formatResetInstant` rule at
 * render time. The baked label is then only the fallback for entries that have
 * no instant: providers that bake at fetch time (`formatCodexResetLabel`
 * resolves `reset_after_seconds` against the fetch-time clock) and store
 * entries cached by an older build with no `resetAtMs` field.
 *
 * Returns null when there is nothing worth rendering at all.
 */
export function buildResetDisplay(
  absoluteLabel: string | undefined | null,
  atMs: number | undefined | null,
  nowMs: number,
  locale?: string
): ResetDisplay | null {
  const trimmed = typeof absoluteLabel === 'string' ? absoluteLabel.trim() : '';
  const baked = trimmed && trimmed !== '-' ? trimmed : null;
  const usableMs = typeof atMs === 'number' && Number.isFinite(atMs) ? atMs : null;

  if (baked === null && usableMs === null) return null;

  return {
    absolute: usableMs === null ? (baked as string) : formatResetInstant(usableMs, nowMs, locale),
    relative: usableMs === null ? null : formatRelativeInstant(usableMs, nowMs, locale),
    relativeFull: usableMs === null ? null : formatRelativeInstant(usableMs, nowMs, locale, 'long'),
  };
}
