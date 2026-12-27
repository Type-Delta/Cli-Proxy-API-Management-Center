import { describe, expect, test } from 'bun:test';
import type { TFunction } from 'i18next';
import type { BenchmarkResourceSample } from '@/types';
import {
  edgeToEdge,
  runnerResourceChartOptions,
} from '@/features/analytics/views/benchmarks/benchmarkCharts';

const t = ((key: string) => key) as TFunction;
const pool = (index: number) => ({
  cpu_percent: 40 + (index % 20),
  cpus: 8,
  memory_total_mb: 32_768,
  memory_available_mb: 20_000,
});
const samples = (count: number, gapAt?: number): BenchmarkResourceSample[] =>
  Array.from({ length: count }, (_, index) => ({
    at: new Date(
      Date.UTC(2026, 11, 27, 0, 0, index * 10 + (gapAt && index >= gapAt ? 30 : 0))
    ).toISOString(),
    host: pool(index),
    tasks: [],
  }));

type LineSeries = {
  id?: string;
  connectNulls?: boolean;
  data?: Array<[number, number | null]>;
};

const hostCpu = (count: number, gapAt?: number) => {
  const options = runnerResourceChartOptions(samples(count, gapAt), {
    t,
    locale: 'en',
    palette: null,
  });
  return (options.cpu as { series: LineSeries[] }).series.find(
    (series) => series.id === 'host-cpu'
  )!;
};

test('phone charts put axis labels inside and keep their format', () => {
  const { cpu } = runnerResourceChartOptions(samples(3), { t, locale: 'en', palette: null });
  expect(edgeToEdge(cpu, null)).toMatchObject({
    grid: { left: 1, right: 1, containLabel: true },
    yAxis: { max: 100, axisLabel: { inside: true, formatter: '{value}%' } },
  });
});

describe('runner resource charts', () => {
  test('draws all 360 regular samples without manufacturing gaps', () => {
    const series = hostCpu(360);
    expect(series.data).toHaveLength(360);
    expect(series.data?.some(([, value]) => value === null)).toBe(false);
  });

  test('breaks the line when the runner was offline', () => {
    const series = hostCpu(20, 10);
    expect(series.connectNulls).toBe(false);
    expect(series.data?.some(([, value]) => value === null)).toBe(true);
  });
});

describe('resource chart tooltips and next task room', () => {
  const at = (index: number) => Date.parse(samples(index + 1)[index].at);
  const check = { needed_mb: 4_000, reserved_mb: 1_000, cpu_since: new Date(at(5)).toISOString() };
  type Chart = {
    tooltip: { formatter: (params: unknown) => string };
    series: Array<{ markArea?: { data: unknown } }>;
  };
  const charts = (withCheck?: typeof check) =>
    runnerResourceChartOptions(
      samples(20),
      { t, locale: 'en', palette: null },
      withCheck
    ) as unknown as { cpu: Chart; memory: Chart };

  test('a tooltip shows the time although the axis label is already text', () => {
    const point = {
      axisValue: at(3),
      axisValueLabel: '20:50',
      value: [at(3), 43],
      seriesName: 'A',
    };
    expect(charts().cpu.tooltip.formatter([point])).toContain('43%');
  });

  test('shades the averaged time below the threshold and the free room for memory', () => {
    const { cpu, memory } = charts(check);
    const area = (limit: number) => [
      [
        { xAxis: at(5), yAxis: 0 },
        { xAxis: at(19), yAxis: limit },
      ],
    ];
    expect(cpu.series[0].markArea?.data).toEqual(area(60));
    expect(memory.series[0].markArea?.data).toEqual(area(32_768 - 5_000));
    expect(charts().cpu.series[0].markArea).toBeUndefined();
  });
});
