import { describe, expect, test } from 'bun:test';
import {
  mergeRecentRequestBucketGroups,
  normalizeRecentRequestUsageEntry,
} from '@/utils/recentRequests';

describe('recent request health counts', () => {
  test('falls back to raw failures for buckets without health_failed when groups mix', () => {
    expect(
      mergeRecentRequestBucketGroups([
        [{ success: 3, failed: 2, health_failed: 1 }],
        [{ success: 4, failed: 3 }],
      ])
    ).toEqual([{ success: 7, failed: 5, health_failed: 4 }]);
  });
});

test('normalizes lifetime health_failed beside success and failed', () => {
  expect(
    normalizeRecentRequestUsageEntry({ success: '8', failed: '4', health_failed: '2' })
  ).toMatchObject({ success: 8, failed: 4, healthFailed: 2 });
});
