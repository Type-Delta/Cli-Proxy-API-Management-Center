import { describe, expect, test } from 'bun:test';
import type { TFunction } from 'i18next';
import {
  scoreHistoryOption,
  tradeoffOption,
} from '@/features/analytics/views/benchmarks/benchmarkCharts';
import type { TargetSeries } from '@/features/analytics/views/benchmarks/benchmarkModel';
import type { BenchmarkTargetResult } from '@/types';

const target = {
  id: 'anthropic/claude-opus-5-6@high',
  model: 'claude-opus-5-6',
  providers: ['anthropic'],
  effort: 'high',
  harness: 'claude-code' as const,
};
const result: BenchmarkTargetResult = {
  target,
  planned: 50,
  passed: 38,
  graded: 50,
  invalid: 0,
  cli_versions: ['1.1.0'],
  cases: [],
  median_agent_ms: 280_000,
  avg_agent_ms: 280_000,
  avg_cost_usd: 0.04,
  avg_input_tokens: 1000,
  avg_cached_tokens: 0,
  avg_output_tokens: 500,
  avg_reasoning_tokens: 100,
  avg_total_tokens: 1600,
  avg_requests: 2,
  samples: { cost: 50, time: 50, usage: 50 },
  total_cost_usd: 2,
  total_tokens: 80_000,
};
const series: TargetSeries = {
  target,
  colorIndex: 0,
  points: [
    {
      set: {
        id: 'set-current',
        trigger: 'manual',
        state: 'completed',
        started_at: '2026-12-27T00:00:00Z',
        ended_at: '2026-12-27T01:00:00Z',
        suite_revision: 'suite',
        task_count: 50,
        repeats: 1,
        targets: [result],
      },
      result,
    },
  ],
  assessment: {
    status: 'normal',
    baseline: null,
    recent: null,
    change_percent: null,
    p_value: null,
  },
  official: {
    pass_rate: 0.6875,
    tasks: 20,
    same_tasks: true,
    source: 'DeepSWE leaderboard',
    url: 'https://deepswe.datacurve.ai',
  },
};
const t = ((key: string, options?: { source?: string }) =>
  options?.source ? options.source : key) as TFunction;
const context = { t, locale: 'en', palette: null };
type ChartSeries = {
  id?: string;
  data?: unknown[];
  markLine?: { data: unknown[] };
  tooltip?: { formatter: () => string };
};
const official = (option: unknown) =>
  (option as { series: ChartSeries[] }).series.find(({ id }) => id?.endsWith(':official'));

describe('official benchmark scores', () => {
  test('are horizontal lines without an invented cost, time or token count', () => {
    for (const metric of ['cost', 'time', 'tokens'] as const) {
      const line = official(tradeoffOption([series], metric, false, true, true, context));
      expect(line?.data).toEqual([]);
      expect(line?.markLine?.data).toEqual([
        [{ coord: [0, 68.75] }, { coord: [expect.any(Number), 68.75] }],
      ]);
    }
    expect(official(scoreHistoryOption([series], true, context))?.markLine?.data).toEqual([
      { yAxis: 68.75 },
    ]);
  });

  test('name their source and tasks', () => {
    const tooltip = official(scoreHistoryOption([series], true, context))?.tooltip?.formatter();
    expect(tooltip).toContain('DeepSWE leaderboard');
    expect(tooltip).toContain('analytics.benchmarks.official_same_tasks');
  });

  test('are absent when hidden or not published', () => {
    expect(official(scoreHistoryOption([series], false, context))).toBeUndefined();
    const unpublished = { ...series, official: null };
    expect(official(scoreHistoryOption([unpublished], true, context))).toBeUndefined();
  });
});
