import { describe, expect, test } from 'bun:test';
import {
  MODEL_LEADERBOARD_RANGE_STORAGE_KEY,
  readModelLeaderboardRange,
  readModelLeaderboardRetainedRange,
  writeModelLeaderboardRange,
} from '@/features/analytics/views/leaderboard/modelLeaderboardRange';
import { buildModelLeaderboardRequest } from '@/services/api/analytics';

const storage = (initial?: string) => {
  const values = new Map<string, string>();
  if (initial !== undefined) values.set(MODEL_LEADERBOARD_RANGE_STORAGE_KEY, initial);
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    value: () => values.get(MODEL_LEADERBOARD_RANGE_STORAGE_KEY),
  };
};

describe('model leaderboard range', () => {
  test('defaults to the rolling week and remembers a viewer choice', () => {
    const target = storage();
    expect(readModelLeaderboardRange(target)).toMatchObject({
      preset: 'last_n_days',
      n: 7,
    });
    const custom = {
      preset: 'custom' as const,
      start: '2026-10-01T00:00:00.000Z',
      end: '2026-10-10T00:00:00.000Z',
      timeZone: 'Asia/Bangkok',
      grain: '1d' as const,
    };
    writeModelLeaderboardRange(custom, target);
    expect(readModelLeaderboardRange(target)).toEqual(custom);
    expect(JSON.parse(target.value()!)).toEqual(custom);
  });

  test('rejects malformed or overlong stored ranges', () => {
    for (const value of [
      '{bad json',
      JSON.stringify({ preset: 'custom', start: '2026-10-10', end: '2026-10-01' }),
      JSON.stringify({
        preset: 'custom',
        start: '2025-01-01T00:00:00Z',
        end: '2026-10-01T00:00:00Z',
        timeZone: 'UTC',
        grain: '1d',
      }),
    ]) {
      expect(readModelLeaderboardRange(storage(value))).toMatchObject({
        preset: 'last_n_days',
        n: 7,
      });
    }
  });

  test('sends explicit bounds for every requested preset and custom range', () => {
    const now = new Date('2026-10-23T12:00:00Z');
    expect(
      buildModelLeaderboardRequest(
        { preset: 'last_n_hours', n: 24, timeZone: 'UTC', grain: '1h' },
        now
      )
    ).toMatchObject({ start: '2026-10-22T12:00:00.000Z', end: now.toISOString() });
    for (const n of [7, 30, 90]) {
      expect(
        buildModelLeaderboardRequest(
          { preset: 'last_n_days', n, timeZone: 'UTC', grain: '1d' },
          now
        )
      ).toMatchObject({ start: new Date(now.getTime() - n * 86_400_000).toISOString() });
    }
    expect(
      buildModelLeaderboardRequest(
        {
          preset: 'custom',
          start: '2026-10-01T00:00:00Z',
          end: '2026-10-10T00:00:00Z',
          timeZone: 'UTC',
          grain: '1d',
        },
        now
      )
    ).toMatchObject({
      start: '2026-10-01T00:00:00Z',
      end: '2026-10-10T00:00:00Z',
    });
  });

  test('recognizes retention rejections by cutoff and keeps the server detail', () => {
    const cutoff = '2026-09-01T00:00:00Z';
    const caught = Object.assign(new Error('The analytics query is invalid.'), {
      status: 400,
      details: {
        error: {
          code: 'analytics_invalid_query',
          message: `Events older than the retention cutoff ${cutoff} were compacted`,
          retention_cutoff: cutoff,
        },
      },
    });
    expect(readModelLeaderboardRetainedRange(caught)).toEqual({
      cutoff,
      message: `Events older than the retention cutoff ${cutoff} were compacted`,
    });
    expect(readModelLeaderboardRetainedRange(new Error('network error'))).toBeNull();
  });
});
