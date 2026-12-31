import { describe, expect, test } from 'bun:test';
import type { TFunction } from 'i18next';
import {
  benchmarkAxisBreaks,
  benchmarkRunAxis,
  metricHistoryOption,
  scoreHistoryOption,
  tradeoffOption,
} from '@/features/analytics/views/benchmarks/benchmarkCharts';
import { modelKey, type TargetSeries } from '@/features/analytics/views/benchmarks/benchmarkModel';
import type { BenchmarkSet, BenchmarkTarget, BenchmarkTargetResult } from '@/types';

const target: BenchmarkTarget = {
  id: 'openai/gpt-6@high',
  model: 'gpt-6',
  providers: ['openai'],
  effort: 'high',
  harness: 'codex',
};
const result: BenchmarkTargetResult = {
  target,
  planned: 20,
  passed: 16,
  graded: 20,
  invalid: 0,
  cli_versions: ['1.0.0'],
  cases: [],
  median_agent_ms: 200_000,
  avg_agent_ms: 200_000,
  avg_cost_usd: 0.1,
  avg_input_tokens: 1_000,
  avg_cached_tokens: 0,
  avg_output_tokens: 500,
  avg_reasoning_tokens: 100,
  avg_total_tokens: 1_600,
  avg_requests: 2,
  samples: { cost: 20, time: 20, usage: 20 },
  total_cost_usd: 2,
  total_tokens: 32_000,
};
const run = (id: string, startedAt: string): BenchmarkSet => ({
  id,
  trigger: 'schedule',
  state: 'completed',
  started_at: startedAt,
  ended_at: startedAt,
  suite_revision: 'deep-swe-v1.1@suite',
  task_count: 20,
  repeats: 1,
  targets: [result],
});
const series: TargetSeries = {
  target,
  colorIndex: 0,
  points: [
    { set: run('dec-02', '2026-12-02T00:00:00Z'), result },
    { set: run('dec-20', '2026-12-20T00:00:00Z'), result },
  ],
  assessment: {
    status: 'normal',
    baseline: null,
    recent: null,
    change_percent: null,
    p_value: null,
  },
  setup: 'deep-swe-v1.1@suite|20',
  official: null,
};
const t = ((key: string) => key) as TFunction;
const context = { t, locale: 'en', palette: null };

describe('benchmark history charts', () => {
  test('keep only benchmark runs on the x axis and retain their real dates', () => {
    const axis = benchmarkRunAxis([series], 'en');
    expect(axis.categories).toEqual(['dec-02', 'dec-20']);
    expect(axis.times).toEqual([
      Date.parse('2026-12-02T00:00:00Z'),
      Date.parse('2026-12-20T00:00:00Z'),
    ]);
    expect(axis.labels).toHaveLength(2);
    expect(axis.markerAxis).toEqual({
      type: 'ordered',
      categories: [
        { value: 1, time: Date.parse('2026-12-02T00:00:00Z') },
        { value: 2, time: Date.parse('2026-12-20T00:00:00Z') },
      ],
    });
  });

  test('use evenly spaced run values and the same fit-all zoom on both time charts', () => {
    for (const option of [
      scoreHistoryOption([series], false, context),
      metricHistoryOption([series], 'cost', context),
    ]) {
      const xAxis = option.xAxis as {
        type: string;
        min: number;
        max: number;
        interval: number;
        axisLabel: { formatter: (value: number) => string };
      };
      expect(xAxis.type).toBe('value');
      expect(xAxis.min).toBe(0);
      expect(xAxis.max).toBe(3);
      expect(xAxis.interval).toBe(1);
      expect(xAxis.axisLabel.formatter(0)).toBe('');
      expect(xAxis.axisLabel.formatter(1)).toBe('Dec 2');
      expect(xAxis.axisLabel.formatter(2)).toBe('Dec 20');
      expect(xAxis.axisLabel.formatter(3)).toBe('');
      expect(option.dataZoom).toHaveLength(2);
    }
  });

  test('marks every interval that skipped calendar days', () => {
    const axis = benchmarkRunAxis([series], 'en');
    expect(benchmarkAxisBreaks(axis)).toEqual([0]);
    const consecutive = {
      ...axis,
      times: [Date.UTC(2026, 11, 2), Date.UTC(2026, 11, 3), Date.UTC(2026, 11, 6)],
    };
    expect(benchmarkAxisBreaks(consecutive)).toEqual([1]);
    expect(benchmarkAxisBreaks({ ...consecutive, times: consecutive.times.slice(0, 2) })).toEqual(
      []
    );
    for (const option of [
      scoreHistoryOption([series], false, context),
      metricHistoryOption([series], 'cost', context),
    ]) {
      const marks = option.series.find((series) => series.id === 'axis-breaks');
      expect(marks?.data).toHaveLength(1);
      expect(renderSeries(marks)).toBeDefined();
    }
  });

  test('draws a clean zigzag in the x-axis colour and stroke width', () => {
    const palette = {
      categorical: ['#111111'],
      categoricalOther: '#222222',
      health: [],
      neutral: [],
      emptyCell: '#ffffff',
      lineCost: '#111111',
      radar: '#111111',
      success: '#111111',
      failure: '#111111',
      textPrimary: '#111111',
      textSecondary: '#999999',
      textTertiary: '#777777',
      border: '#123456',
      borderStrong: '#123456',
      card: '#ffffff',
      tooltipBg: '#ffffff',
      tooltipBorder: '#111111',
      tooltipText: '#111111',
      tooltipTextDim: '#555555',
    };
    const option = scoreHistoryOption([series], false, { ...context, palette });
    const marks = option.series.find((series) => series.id === 'axis-breaks') as
      { renderItem?: (params: object, api: object) => { children: RenderChild[] } } | undefined;
    const group = marks?.renderItem?.(
      { dataIndex: 0, coordSys: { x: 40, y: 20, width: 400, height: 200 } },
      {
        value: () => 0,
        coord: ([x]: [string | number, number]) => [x === 1 ? 100 : x === 2 ? 260 : 180, 220],
      }
    );
    const stroke = group?.children.find(
      (child) => child.type === 'polyline' && child.style?.stroke === palette.border
    );
    const points = stroke?.shape.points ?? [];
    expect(stroke?.style?.lineWidth).toBe(1);
    expect(points).toHaveLength(5);
    expect(points[0]).toEqual([165, 220]);
    expect(points[2][0]).toBe(180);
    expect(points[2][1]).toBeCloseTo(226.3, 1);
    expect(points[4]).toEqual([195, 220]);
    expect(points[1][1]).toBeCloseTo(213.7, 1);
    expect(points[3][1]).toBeCloseTo(213.7, 1);
  });

  test('clips data and published lines to the zoomed plot', () => {
    const official = {
      pass_rate: 0.7,
      tasks: 20,
      same_tasks: true,
      source: 'Mock',
      url: 'https://example.test',
      date: '2026-12-01',
    };
    const score = scoreHistoryOption([{ ...series, official }], true, context);
    expect(seriesById(score, modelKey(target))?.clip).toBe(true);
    expect(seriesById(score, 'official')?.clip).toBe(true);
    expect(seriesById(metricHistoryOption([series], 'cost', context), modelKey(target))?.clip).toBe(
      true
    );
  });

  test('draws points at evenly spaced run positions instead of calendar timestamps', () => {
    const option = scoreHistoryOption([series], false, context) as unknown as {
      series: Array<{ data: Array<{ value: Array<string | number> }> }>;
    };
    expect(option.series[0].data.map(({ value }) => value[0])).toEqual([1, 2]);
  });
});

const secondTarget: BenchmarkTarget = {
  ...target,
  id: 'anthropic/claude-opus-5-6@high',
  model: 'claude-opus-5-6',
  providers: ['anthropic'],
};
const secondResult: BenchmarkTargetResult = {
  ...result,
  target: secondTarget,
  passed: 14,
};
const secondSeries: TargetSeries = {
  ...series,
  target: secondTarget,
  colorIndex: 1,
  points: series.points.map(({ set }) => ({ set, result: secondResult })),
};

type RenderChild = {
  type?: string;
  style?: { opacity?: number; lineWidth?: number; stroke?: string };
  shape?: { pathData?: string; points?: number[][] };
  children?: RenderChild[];
};
type RenderGroup = { children: RenderChild[]; z: number };
type OptionSeries = {
  id?: string;
  clip?: boolean;
  z?: number;
  renderItem?: (params: object, api: object) => RenderGroup;
  lineStyle?: { opacity?: number };
  data?: Array<{ itemStyle?: { opacity?: number }; label?: { opacity?: number } }>;
};
const seriesById = (option: unknown, id: string) =>
  (option as { series: OptionSeries[] }).series.find((entry) => entry.id === id);
const renderSeries = (entry: OptionSeries | undefined, dataIndex = 0) =>
  entry?.renderItem?.(
    { dataIndex, coordSys: { x: 40, y: 20, width: 400, height: 200 } },
    {
      value: () => 0,
      coord: ([x, y]: [string | number, number]) => [typeof x === 'string' ? 40 : 40, 220 - y * 2],
    }
  );
const opacities = (node: RenderChild | undefined): number[] =>
  node
    ? [
        ...(typeof node.style?.opacity === 'number' ? [node.style.opacity] : []),
        ...(node.children ?? []).flatMap(opacities),
      ]
    : [];

describe('benchmark model hover emphasis', () => {
  const highlighted = { ...context, highlightedModel: modelKey(target) };

  test('dims other models in both history charts and keeps the hovered model at full strength', () => {
    const option = scoreHistoryOption([series, secondSeries], false, highlighted);
    const active = seriesById(option, modelKey(target));
    const other = seriesById(option, modelKey(secondTarget));
    expect(active?.z).toBe(10);
    expect(other?.z).toBe(3);
    expect(Math.max(...opacities(renderSeries(active)))).toBe(1);
    expect(Math.max(...opacities(renderSeries(other)))).toBeLessThanOrEqual(0.2);

    const metric = metricHistoryOption([series, secondSeries], 'cost', highlighted);
    expect(Math.max(...opacities(renderSeries(seriesById(metric, modelKey(target)))))).toBe(1);
    expect(
      Math.max(...opacities(renderSeries(seriesById(metric, modelKey(secondTarget)))))
    ).toBeLessThanOrEqual(0.2);
  });

  test('dims published lines and tradeoff points from other models', () => {
    const official = {
      pass_rate: 0.7,
      tasks: 20,
      same_tasks: true,
      source: 'Mock',
      url: 'https://example.test',
      date: '2026-12-01',
    };
    const option = scoreHistoryOption(
      [
        { ...series, official },
        { ...secondSeries, official: { ...official, pass_rate: 0.65 } },
      ],
      true,
      highlighted
    );
    const lines = seriesById(option, 'official');
    expect(Math.max(...opacities(renderSeries(lines, 0)))).toBe(1);
    expect(Math.max(...opacities(renderSeries(lines, 1)))).toBeLessThanOrEqual(0.2);

    const tradeoff = tradeoffOption(
      [series, secondSeries],
      'cost',
      false,
      false,
      false,
      highlighted
    );
    const active = seriesById(tradeoff, `tradeoff:${modelKey(target)}`);
    const other = seriesById(tradeoff, `tradeoff:${modelKey(secondTarget)}`);
    expect(active?.lineStyle?.opacity).toBe(1);
    expect(active?.data?.[0].itemStyle?.opacity).toBe(1);
    expect(active?.data?.[0].label?.opacity).toBe(1);
    expect(other?.lineStyle?.opacity).toBe(0.2);
    expect(other?.data?.[0].itemStyle?.opacity).toBe(0.2);
    expect(other?.data?.[0].label?.opacity).toBe(0.2);
  });
});
