import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { apiClient } from '@/services/api/client';
import { benchmarksApi, normalizeBenchmarkStreamMessage } from '@/services/api/benchmarks';

const restore: Array<() => void> = [];
afterEach(() => {
  while (restore.length > 0) restore.pop()?.();
});

const rawStatus = {
  settings: {
    models: [],
    interval_days: 7,
    start_time: '03:00',
    time_zone: 'UTC',
    task_count: 50,
    repeats: 1,
    concurrency: 3,
    excluded_credentials: [],
    drop_percent: 10,
    max_cost_usd: 0,
  },
  paused: false,
  next_run_at: null,
  active: {
    id: 'set-1',
    trigger: 'manual',
    started_at: '2026-12-27T01:00:00Z',
    current_target: 'gpt-test@high',
    total: 50,
    done: 3,
    cost_usd: 1.25,
    targets: [
      {
        target: {
          id: 'gpt-test@high',
          model: 'gpt-test',
          effort: 'high',
          harness: 'codex',
        },
        total: 50,
        done: 3,
        running: 1,
        settling: 0,
        passed: 2,
        failed: 0,
        invalid: 1,
        skipped: 0,
        state: 'running',
      },
    ],
  },
  runner: {
    configured: true,
    online: true,
    last_seen_at: '2026-12-27T01:05:00Z',
    host: 'runner-1',
    version: '1.0.0',
    suite_revision: 'suite',
    task_count: 50,
  },
  key: { id: 'key-1', label: 'Benchmark', present: true, active: true },
};

describe('benchmark API compatibility normalization', () => {
  test('fills new status fields omitted by older CPA builds', async () => {
    const read = spyOn(apiClient, 'get').mockResolvedValue(rawStatus as never);
    restore.push(() => read.mockRestore());
    const status = await benchmarksApi.status();

    expect(status.settings.task_headroom_mb).toBe(2048);
    expect(status.active?.wait).toBeNull();
    expect(status.active?.parallel).toEqual({
      running: 1,
      limit: 3,
      hold: '',
      needed_mb: 0,
      available_mb: 0,
      cpu_percent: 0,
      reserved_mb: 0,
      cpu_since: null,
    });
    expect(status.active?.targets[0].retry_at).toBeNull();
    expect(status.active?.targets[0].estimate).toBeNull();
  });

  test('fills new log fields and keeps runner detail optional', async () => {
    const read = spyOn(apiClient, 'get').mockResolvedValue({
      entries: [
        {
          id: 'try-1',
          set_id: 'set-1',
          trigger: 'manual',
          target: rawStatus.active.targets[0].target,
          case: 'instance_owner__repo-abcdef0',
          repeat: 1,
          try: 1,
          result: 'fail',
          retried: false,
          cli_version: '1.0.0',
          session_id: 'session-1',
          started_at: '2026-12-27T01:00:00Z',
          ended_at: '2026-12-27T01:05:00Z',
          agent_ms: 300000,
          usage: null,
        },
        {
          id: 'set:1:1',
          target: { id: 'gpt-6.2-sol@high', model: 'gpt-6.2-sol', effort: 'high' },
          result: 'pass',
          scan: {
            findings: [
              { kind: 'github', count: 2, example: 'curl https://github.com/a/b' },
              { kind: 'later_kind', count: 1, example: '' },
            ],
          },
        },
      ],
      total: 2,
      totals: {},
    } as never);
    restore.push(() => read.mockRestore());
    const page = await benchmarksApi.logs({ page: 1, page_size: 50 });

    expect(page.entries[0]).toMatchObject({
      postponed: false,
      resources: null,
      has_telemetry: false,
      detail: undefined,
      findings: null,
    });
    expect(page.entries[1].findings).toEqual([
      { kind: 'github', count: 2, example: 'curl https://github.com/a/b' },
    ]);
    expect(page.totals).toEqual({
      cost_usd: 0,
      tokens: 0,
      requests: 0,
      passed: 0,
      failed: 0,
      invalid: 0,
    });
  });

  test('normalizes stream frames independently of older status shapes', () => {
    expect(normalizeBenchmarkStreamMessage({ type: 'ping' })).toEqual({ type: 'ping' });
    expect(
      normalizeBenchmarkStreamMessage({
        type: 'status',
        status: rawStatus,
      })
    ).toMatchObject({
      type: 'status',
      status: { settings: { task_headroom_mb: 2048 } },
    });
    expect(
      normalizeBenchmarkStreamMessage({
        type: 'events',
        reset: true,
        events: [
          {
            id: 4,
            at: '2026-12-27T01:05:00Z',
            kind: 'model_skipped',
            reason: 'quota_exhausted',
          },
        ],
      })
    ).toEqual({
      type: 'events',
      reset: true,
      events: [
        {
          id: 4,
          at: '2026-12-27T01:05:00Z',
          kind: 'model_skipped',
          target_id: undefined,
          case: undefined,
          result: undefined,
          reason: 'quota_exhausted',
          detail: undefined,
          retry_at: undefined,
        },
      ],
    });
  });
});

test('results refetch only for terminal benchmark events', async () => {
  const { benchmarkEventNeedsResultsRefresh } =
    await import('@/features/analytics/views/benchmarks/useBenchmarkResultsRefresh');
  const event = (kind: 'task_finished' | 'task_started' | 'run_ended' | 'model_resumed') =>
    ({ id: 1, at: '2026-12-27T01:00:00Z', kind }) as const;
  expect(benchmarkEventNeedsResultsRefresh(event('task_finished'))).toBe(true);
  expect(benchmarkEventNeedsResultsRefresh(event('run_ended'))).toBe(true);
  expect(benchmarkEventNeedsResultsRefresh(event('task_started'))).toBe(false);
  expect(benchmarkEventNeedsResultsRefresh(event('model_resumed'))).toBe(false);
});
