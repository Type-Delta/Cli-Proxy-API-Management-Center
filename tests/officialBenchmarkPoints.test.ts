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
  setup: 'suite|50',
  official: {
    pass_rate: 0.6875,
    tasks: 20,
    same_tasks: true,
    source: 'DeepSWE leaderboard',
    url: 'https://deepswe.datacurve.ai',
    date: '2026-07-06',
  },
};
const t = ((key: string, options?: { source?: string }) =>
  options?.source ? options.source : key) as TFunction;
const context = { t, locale: 'en', palette: null };
type Shape = {
  type: string;
  shape?: { points?: number[][]; x1?: number };
  style?: { text?: string };
};
type ChartSeries = {
  id?: string;
  data: Array<{ value: Array<string | number>; tooltip: string }>;
  renderItem: (params: object, api: object) => { children: Shape[] };
};
const find = (option: unknown, id: string) =>
  (option as { series: ChartSeries[] }).series.find((entry) => entry.id === id);
/** Draws one item on a 400 x 200 plot where a point is 2px high and runs use fixed x positions. */
const runX: Record<number, number> = {
  1: 50,
  2: 110,
};
const draw = (chart: ChartSeries | undefined, dataIndex = 0) =>
  chart?.renderItem(
    { dataIndex, coordSys: { x: 40, y: 20, width: 400, height: 200 } },
    {
      value: () => 0,
      coord: ([x, y]: [string | number, number]) => [
        typeof x === 'number' ? (runX[x] ?? 40) : 40,
        220 - y * 2,
      ],
    }
  ).children ?? [];

describe('official benchmark scores', () => {
  test('span the chart without an invented cost, time or token count', () => {
    for (const metric of ['cost', 'time', 'tokens'] as const) {
      const lines = find(tradeoffOption([series], metric, false, true, true, context), 'official');
      expect(lines?.data.map(({ value }) => value)).toEqual([[68.75]]);
      const [line] = draw(lines);
      expect(line.shape?.points?.every(([, y]) => y === 82.5)).toBe(true);
      expect(line.shape?.points?.at(-1)?.[0]).toBe(40);
    }
  });

  test('have a label, and a tooltip with date, source and tasks', () => {
    const lines = find(scoreHistoryOption([series], true, context), 'official');
    expect(draw(lines).find(({ type }) => type === 'text')?.style?.text).toBe('Opus 5.6 high 69');
    // Inside the plot, so it takes no width from the chart.
    const { x } = draw(lines).find(({ type }) => type === 'text')?.style as { x: number };
    expect(x).toBeGreaterThanOrEqual(40);
    expect(draw(lines)[0].shape?.points?.[0][0]).toBeGreaterThan(x);
    expect(lines?.data[0].tooltip).toContain('DeepSWE leaderboard');
    expect(lines?.data[0].tooltip).toContain('analytics.benchmarks.official_date');
    expect(lines?.data[0].tooltip).toContain('analytics.benchmarks.official_same_tasks');
  });

  test('keep labels of close scores apart', () => {
    const close = {
      ...series,
      official: { ...series.official!, pass_rate: 0.69 },
    };
    const lines = find(scoreHistoryOption([series, close], true, context), 'official');
    const [first, second] = [0, 1].map(
      (index) => (draw(lines, index).find(({ type }) => type === 'text')?.style as { y: number }).y
    );
    expect(Math.abs(first - second)).toBeGreaterThanOrEqual(12);
  });

  test('are absent when hidden or not published', () => {
    expect(find(scoreHistoryOption([series], false, context), 'official')).toBeUndefined();
    const unpublished = { ...series, official: null };
    expect(find(scoreHistoryOption([unpublished], true, context), 'official')).toBeUndefined();
  });
});

test('runs of earlier tasks stay in the chart behind a mark, with no line across it', () => {
  const [newest] = series.points;
  const older = {
    ...newest,
    set: { ...newest.set, id: 'older', suite_revision: 'old', started_at: '2026-12-25T00:00:00Z' },
  };
  const option = scoreHistoryOption([{ ...series, points: [older, newest] }], true, context);
  const model = (option as unknown as { series: ChartSeries[] }).series[0];
  expect(model.data).toHaveLength(2);
  expect(draw(model, 1).some(({ type }) => type === 'line')).toBe(false);
  const marks = find(option, 'setups');
  expect(marks?.data.map(({ value }) => value[0])).toEqual([1, 2]);
  expect(draw(marks, 1).some(({ type }) => type === 'line')).toBe(true);
  // Costs and scores of different tasks are not averaged together.
  const compared = tradeoffOption(
    [{ ...series, points: [older] }],
    'cost',
    false,
    false,
    false,
    context
  );
  expect((compared as unknown as { series: unknown[] }).series).toEqual([]);
});

test('marks of a run stay between its neighbors, however many models ran', () => {
  const day = (date: string, id: string) => ({
    set: { ...series.points[0].set, id, started_at: `${date}T00:00:00Z` },
    result,
  });
  const models = Array.from({ length: 8 }, (_, index) => ({
    ...series,
    target: { ...target, id: `m${index}`, model: `m-${index}`, providers: [] },
    points: [day('2026-12-02', 'one'), day('2026-12-08', 'two')],
  }));
  const charts = (
    scoreHistoryOption(models, false, context) as unknown as { series: ChartSeries[] }
  ).series.filter((entry) => entry.id !== 'axis-breaks');
  const start = (chart: ChartSeries, run: number) => {
    const hit = draw(chart, run).slice(-1)[0].shape as unknown as { x: number; width: number };
    return [hit.x, hit.x + hit.width];
  };
  // The runs are 60px apart, so the middle between them is at 80px.
  expect(Math.max(...charts.map((chart) => start(chart, 0)[1]))).toBeLessThanOrEqual(80);
  expect(Math.min(...charts.map((chart) => start(chart, 1)[0]))).toBeGreaterThanOrEqual(80);
});
