import type { ApiError } from '@/types';
import { optionalLocalStorage } from '@/services/storage/optionalLocalStorage';
import { isRecord } from '@/utils/helpers';
import {
  MAX_ANALYTICS_RANGE_DAYS,
  defaultAnalyticsRange,
  type AnalyticsRange,
  type AnalyticsRangeGrain,
} from '../../query';

export const MODEL_LEADERBOARD_RANGE_STORAGE_KEY = 'cpamc.analytics.modelLeaderboard.range';

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

const DAY_MS = 86_400_000;
const GRAINS = new Set<AnalyticsRangeGrain>(['1h', '1d']);
const CALENDAR_PRESETS = new Set<AnalyticsRange['preset']>([
  'today',
  'yesterday',
  'this_week',
  'prev_week',
  'this_month',
  'prev_month',
  'this_year',
  'prev_year',
]);
const storage = (): StorageLike | undefined =>
  typeof window === 'undefined' ? undefined : optionalLocalStorage;

const validTimeZone = (value: unknown): value is string => {
  if (typeof value !== 'string' || !value.trim() || value.length > 100) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value }).format();
    return true;
  } catch {
    return false;
  }
};

const validDate = (value: unknown): value is string =>
  typeof value === 'string' && Number.isFinite(Date.parse(value));

function parseRange(value: unknown): AnalyticsRange | null {
  if (!isRecord(value) || !validTimeZone(value.timeZone)) return null;
  const timeZone = value.timeZone;
  const grain = GRAINS.has(value.grain as AnalyticsRangeGrain)
    ? (value.grain as AnalyticsRangeGrain)
    : null;
  if (!grain) return null;
  if (value.preset === 'last_n_hours' || value.preset === 'last_n_days') {
    const max =
      value.preset === 'last_n_hours' ? MAX_ANALYTICS_RANGE_DAYS * 24 : MAX_ANALYTICS_RANGE_DAYS;
    return Number.isInteger(value.n) && Number(value.n) >= 1 && Number(value.n) <= max
      ? { preset: value.preset, n: Number(value.n), timeZone, grain }
      : null;
  }
  if (value.preset === 'custom') {
    if (!validDate(value.start) || !validDate(value.end)) return null;
    const start = new Date(value.start);
    const end = new Date(value.end);
    if (start >= end || end.getTime() - start.getTime() > MAX_ANALYTICS_RANGE_DAYS * DAY_MS)
      return null;
    return {
      preset: 'custom',
      start: start.toISOString(),
      end: end.toISOString(),
      timeZone,
      grain,
    };
  }
  return CALENDAR_PRESETS.has(value.preset as AnalyticsRange['preset'])
    ? {
        preset: value.preset as Exclude<
          AnalyticsRange['preset'],
          'last_n_hours' | 'last_n_days' | 'custom'
        >,
        timeZone,
        grain,
      }
    : null;
}

export function defaultModelLeaderboardRange(): AnalyticsRange {
  return defaultAnalyticsRange();
}

/** Read the viewer's last leaderboard range, falling back to the default rolling week. */
export function readModelLeaderboardRange(
  target: StorageLike | undefined = storage()
): AnalyticsRange {
  if (!target) return defaultModelLeaderboardRange();
  try {
    const raw = target.getItem(MODEL_LEADERBOARD_RANGE_STORAGE_KEY);
    return raw
      ? (parseRange(JSON.parse(raw)) ?? defaultModelLeaderboardRange())
      : defaultModelLeaderboardRange();
  } catch {
    return defaultModelLeaderboardRange();
  }
}

export function writeModelLeaderboardRange(
  range: AnalyticsRange,
  target: StorageLike | undefined = storage()
): void {
  if (!target) return;
  try {
    target.setItem(MODEL_LEADERBOARD_RANGE_STORAGE_KEY, JSON.stringify(range));
  } catch {
    // A full or unavailable browser storage must not block changing the range.
  }
}

export type ModelLeaderboardRetainedRange = { cutoff: string; message: string };

/** Extract the machine-readable cutoff from the analytics retention rejection envelope. */
export function readModelLeaderboardRetainedRange(
  caught: unknown
): ModelLeaderboardRetainedRange | null {
  if (!(caught instanceof Error)) return null;
  const apiError = caught as ApiError;
  const details = isRecord(apiError.details)
    ? apiError.details
    : isRecord(apiError.data)
      ? apiError.data
      : null;
  const body = details && isRecord(details.error) ? details.error : details;
  const message =
    body && typeof body.message === 'string'
      ? body.message.trim()
      : typeof apiError.message === 'string'
        ? apiError.message.trim()
        : '';
  const cutoff =
    body && typeof body.retention_cutoff === 'string' ? body.retention_cutoff.trim() : '';
  const retentionFailure =
    Boolean(cutoff) || /retention cutoff|compacted into rollups|retained range/i.test(message);
  return apiError.status === 400 && retentionFailure ? { cutoff, message } : null;
}
