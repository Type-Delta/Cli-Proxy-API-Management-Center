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
