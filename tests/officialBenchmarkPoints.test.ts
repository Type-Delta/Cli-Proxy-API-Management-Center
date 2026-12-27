import { describe, expect, test } from 'bun:test';
import type { TFunction } from 'i18next';
import {
  officialTargetScores,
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
  publicScores: [
    {
      tracker: 'opus',
      label: 'Opus 5.6 (high)',
      date: '2026-12-25',
      daily: { pass_rate: 0.74, passed: 370, graded: 500 },
      weekly: null,
      monthly: { pass_rate: 0.75, passed: 375, graded: 500 },
      baseline_rate: null,
      avg_runtime_seconds: 280,
    },
    {
      tracker: 'opus',
      label: 'Opus 5.6 (high)',
      date: '2026-12-26',
      daily: { pass_rate: 0.76, passed: 380, graded: 500 },
      weekly: null,
      monthly: { pass_rate: 0.75, passed: 375, graded: 500 },
      baseline_rate: null,
      avg_runtime_seconds: 303.4,
    },
  ],
};
const t = ((key: string, options?: { source?: string }) =>
  options?.source ? options.source : key) as TFunction;
const context = { t, locale: 'en', palette: null, publicSource: 'MarginLab' };
type ChartSeries = { id?: string; type?: string; data?: Array<{ value: [number, number] }> };
const seriesOf = (option: unknown) => (option as { series: ChartSeries[] }).series;

describe('official benchmark values', () => {
  test('uses the latest monthly rate and mean published runtime', () => {
    expect(officialTargetScores([series])).toEqual([
      {
        entry: series,
        rate: 75,
        runtimeMs: 291_700,
        passed: 375,
        graded: 500,
      },
    ]);
  });

  test('adds one translucent runtime point and includes it in the axis extent', () => {
    const option = tradeoffOption([series], 'time', true, false, true, context);
    const official = seriesOf(option).find((entry) => entry.id?.endsWith(':official-time'));
    expect(official?.data?.[0].value).toEqual([291_700, 75]);
    expect(JSON.stringify(option)).toContain('291700');
    expect(official?.data?.[0].tooltip).toContain('analytics.benchmarks.official');
    expect(official?.data?.[0].tooltip).toContain('MarginLab');
    expect(official?.data?.[0].tooltip).toContain('375 / 500');
    expect(official?.data?.[0].tooltip).toContain('analytics.benchmarks.official_runtime');
    expect(tradeoffOption([series], 'time', true, false, false, context)).not.toEqual(option);
  });

  test('uses horizontal dashed lines without inventing an x value for cost and tokens', () => {
    for (const metric of ['cost', 'tokens'] as const) {
      const option = tradeoffOption([series], metric, false, true, true, context);
      const official = seriesOf(option).find((entry) => entry.id?.endsWith(':official-line'));
      expect(official?.type).toBe('line');
      expect(official?.data).toEqual([]);
      expect(official?.markLine?.data).toEqual([
        [{ coord: [0, 75] }, { coord: [expect.any(Number), 75] }],
      ]);
    }
  });
});
