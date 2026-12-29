import { MARKER_LABEL_CLEARANCE } from '../../timeline/chartMarkers';
import type { EChartsCoreOption } from 'echarts/core';
import type { RequestHealthSeries } from '@/types';

const HOUR_MS = 60 * 60 * 1000;
/** Rates below this print as 0.0%. */
const MIN_VISIBLE_RATE = 0.0005;

/** Stack order from the baseline up. Fixed, so a class keeps its colour in every range and model. */
export const HEALTH_CLASSES = [
  'provider.overloaded',
  'provider.quota_exhausted',
  'provider.rate_limited',
  'provider.auth_rejected',
  'provider.unavailable',
  'provider.timeout',
  'provider.connection',
  'provider.model_unavailable',
  'provider.service_denied',
  'provider.other',
] as const;

export type HealthPoint = {
  time: number;
  /** Share of eligible attempts that failed, per class; null when there was no traffic. */
  rates: Record<string, number> | null;
  total: number | null;
  attempts: number;
  counts: Record<string, number>;
  partial: boolean;
};

export type HealthForecastPoint = {
  time: number;
  rates: Record<string, number>;
  total: number;
  low: number;
  high: number;
};

export type HealthStack = {
  /** Classes that occur in the history or the forecast, in stack order. */
  classes: string[];
  points: HealthPoint[];
  forecast: HealthForecastPoint[];
};

export function requestHealthGrain(start: string, end: string): 'hour' | 'day' {
  return Date.parse(end) - Date.parse(start) > 8 * 24 * HOUR_MS ? 'day' : 'hour';
}

const sum = (values: Record<string, number>) =>
  HEALTH_CLASSES.reduce((total, key) => total + (values[key] ?? 0), 0);

/**
 * Splits one series into stackable failure rates. All classes share one denominator (successes plus
 * every provider failure), so the stack height is the provider failure rate.
 */
export function requestHealthStack(
  series: RequestHealthSeries,
  grain: 'hour' | 'day',
  now: number | null
): HealthStack {
  const bucketMs = grain === 'day' ? 24 * HOUR_MS : HOUR_MS;
  const points = (series.buckets ?? []).map((bucket): HealthPoint => {
    const time = Date.parse(bucket.start);
    const failures = sum(bucket.failures);
    const eligible = bucket.succeeded + failures;
    return {
      time,
      // Client, cached or CPA failures alone are traffic without a provider failure.
      rates:
        bucket.attempts > 0
          ? Object.fromEntries(
              HEALTH_CLASSES.map((key) => [
                key,
                eligible > 0 ? (bucket.failures[key] ?? 0) / eligible : 0,
              ])
            )
          : null,
      total: bucket.attempts > 0 ? (eligible > 0 ? failures / eligible : 0) : null,
      attempts: bucket.attempts,
      counts: bucket.failures,
      partial: now !== null && time <= now && now < time + bucketMs,
    };
  });
  const lastTime = points[points.length - 1]?.time ?? Number.NEGATIVE_INFINITY;
  const forecast =
    series.forecast_status === 'ok'
      ? (series.forecast ?? []).flatMap((point): HealthForecastPoint[] => {
          const time = Date.parse(point.start);
          if (time <= lastTime) return [];
          return [
            {
              time,
              rates: point.by_class,
              total: point.failure_rate,
              low: point.low,
              high: point.high,
            },
          ];
        })
      : [];
  const classes = HEALTH_CLASSES.filter(
    (key) =>
      points.some((point) => (point.counts[key] ?? 0) > 0) ||
      forecast.some((point) => (point.rates[key] ?? 0) >= MIN_VISIBLE_RATE)
  );
  return { classes, points, forecast };
}

/** One class's part of the observed range: of all provider failures, and of all eligible attempts. */
export function requestHealthShare(series: RequestHealthSeries, key: string) {
  let count = 0;
  let failures = 0;
  let eligible = 0;
  for (const bucket of series.buckets ?? []) {
    const failed = sum(bucket.failures);
    count += bucket.failures[key] ?? 0;
    failures += failed;
    eligible += bucket.succeeded + failed;
  }
  return {
    count,
    ofFailures: failures > 0 ? count / failures : 0,
    ofRequests: eligible > 0 ? count / eligible : 0,
  };
}

/**
 * Leaves out a class while it stays at zero, so its outline does not cover the class below it.
 * Zeros next to a failure stay, because the area rises from and falls back to them.
 */
const visibleRate = (
  points: ReadonlyArray<{ rates: Record<string, number> | null }>,
  index: number,
  key: string
): number | null => {
  const rate = (offset: number) => points[index + offset]?.rates?.[key] ?? 0;
  if (!points[index]?.rates) return null;
  return rate(0) > 0 || rate(-1) > 0 || rate(1) > 0 ? rate(0) : null;
};

const escapeHtml = (value: string) =>
  value.replace(/[&<>'"]/g, (character) => `&#${character.charCodeAt(0)};`);

export type RequestHealthLabels = {
  now: string;
  rate: string;
  attempts: string;
  estimate: string;
  range: string;
  partial: string;
};

export function requestHealthOption(input: {
  stack: HealthStack;
  hidden: ReadonlySet<string>;
  colorOf: (value: string) => string;
  bandColor: string;
  now: number | null;
  /** Fewer dates on the axis, for phones. */
  compact?: boolean;
  labels: RequestHealthLabels;
  classLabel: (value: string) => string;
  formatTick: (time: number) => string;
  formatTime: (time: number) => string;
  formatRate: (value: number) => string;
  formatCount: (value: number) => string;
}): EChartsCoreOption {
  const { stack, labels } = input;
  const classes = stack.classes.filter((key) => !input.hidden.has(key));
  const visibleTotal = (rates: Record<string, number>) =>
    classes.reduce((total, key) => total + (rates[key] ?? 0), 0);
  const { points, forecast } = stack;
  // The estimate starts at the last observation so that the two areas meet.
  const last = [...points].reverse().find((point) => point.rates !== null);
  const joined: Array<{ time: number; rates: Record<string, number> }> =
    forecast.length > 0 && last?.rates
      ? [{ time: last.time, rates: last.rates }, ...forecast]
      : forecast;
  const showBand = forecast.length > 0 && classes.length === stack.classes.length;
  const peak = Math.max(
    0,
    ...points.map((point) => (point.rates ? visibleTotal(point.rates) : 0)),
    ...forecast.map((point) => (showBand ? point.high : visibleTotal(point.rates)))
  );
  const step = [0.02, 0.05, 0.1].find((value) => peak <= value * 4) ?? 0.25;
  // A bucket with idle neighbours has no area to fill, so it gets a dot.
  const isolated = (index: number) => !points[index - 1]?.rates && !points[index + 1]?.rates;

  const areas = classes.flatMap((key) => {
    const color = input.colorOf(key);
    const base = { type: 'line', smooth: false, connectNulls: false, itemStyle: { color } };
    return [
      {
        ...base,
        name: key,
        stack: 'actual',
        data: points.map((point, index) => ({
          value: [point.time, visibleRate(points, index, key)],
          symbol: point.rates && point.rates[key] > 0 && isolated(index) ? 'circle' : 'none',
        })),
        symbolSize: 5,
        lineStyle: { color, width: 1.5 },
        areaStyle: { color, opacity: 0.35 },
      },
      ...(joined.length > 0
        ? [
            {
              ...base,
              name: `${key}:forecast`,
              stack: 'forecast',
              symbol: 'none',
              data: joined.map((point, index) => [point.time, visibleRate(joined, index, key)]),
              lineStyle: { color, width: 1, type: 'dashed' },
              areaStyle: { color, opacity: 0.15 },
            },
          ]
        : []),
    ];
  });
  const bandEdge = (name: string, value: (point: HealthForecastPoint) => number, fill: number) => ({
    name,
    type: 'line',
    stack: 'band',
    symbol: 'none',
    silent: true,
    z: 3,
    data: forecast.map((point) => [point.time, value(point)]),
    lineStyle: { opacity: 0 },
    areaStyle: { color: input.bandColor, opacity: fill },
  });
  // Carries the "now" marker even when no class is visible, and anchors the tooltip.
  const anchor = {
    name: 'anchor',
    type: 'line',
    symbol: 'none',
    silent: true,
    data: [...points, ...forecast].map((point) => [point.time, 0]),
    lineStyle: { opacity: 0 },
    markLine:
      input.now === null
        ? undefined
        : {
            silent: true,
            symbol: 'none',
            animation: false,
            data: [{ xAxis: input.now }],
            label: { formatter: labels.now, color: input.bandColor, textBorderWidth: 0 },
          },
  };

  const start = points[0]?.time ?? 0;
  const end = (forecast[forecast.length - 1] ?? points[points.length - 1])?.time ?? start;
  const lastLabel = end - (end - start) * 0.12;

  const row = (label: string, value: string, color?: string) =>
    `<div style="display:flex;justify-content:space-between;gap:16px"><span>${
      color
        ? `<i style="display:inline-block;width:8px;height:8px;margin-right:6px;border-radius:2px;background:${color}"></i>`
        : ''
    }${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`;
  const tooltip = (time: number): string => {
    const actual = points.find((point) => point.time === time);
    const estimate = actual ? undefined : forecast.find((point) => point.time === time);
    const rates = actual ? actual.rates : estimate?.rates;
    if (!actual && !estimate) return '';
    const rows = [
      `<div>${escapeHtml(input.formatTime(time))}${actual?.partial ? ` · ${escapeHtml(labels.partial)}` : ''}</div>`,
      row(
        actual ? labels.rate : labels.estimate,
        rates ? input.formatRate(visibleTotal(rates)) : '—'
      ),
    ];
    if (estimate && showBand) {
      rows.push(
        row(labels.range, `${input.formatRate(estimate.low)}–${input.formatRate(estimate.high)}`)
      );
    }
    // Top of the stack first, matching what the pointer crosses.
    for (const key of [...classes].reverse()) {
      const rate = rates?.[key] ?? 0;
      if (rate < MIN_VISIBLE_RATE) continue;
      const count = actual ? ` (${input.formatCount(actual.counts[key] ?? 0)})` : '';
      rows.push(
        row(input.classLabel(key), `${input.formatRate(rate)}${count}`, input.colorOf(key))
      );
    }
    if (actual) rows.push(row(labels.attempts, input.formatCount(actual.attempts)));
    return rows.join('');
  };

  return {
    animationDuration: 300,
    // Full width: the rate labels sit inside the plot, on their grid lines.
    grid: { left: 0, right: 0, top: 24 + MARKER_LABEL_CLEARANCE, bottom: 24 },
    xAxis: {
      type: 'time',
      splitNumber: input.compact ? 4 : undefined,
      axisLabel: {
        hideOverlap: true,
        // A label starts at its tick, so one close to the right edge would be cut off.
        align: 'left',
        padding: [0, 10, 0, 0],
        formatter: (time: number) => (time > lastLabel ? '' : input.formatTick(time)),
      },
    },
    yAxis: {
      type: 'value',
      min: 0,
      max: step * Math.max(2, Math.ceil(peak / step)),
      interval: step,
      z: 5,
      axisLabel: {
        inside: true,
        margin: 0,
        verticalAlign: 'bottom',
        padding: [0, 0, 2, 0],
        showMinLabel: false,
        formatter: (value: number) => `${Math.round(value * 100)}%`,
      },
    },
    tooltip: {
      trigger: 'axis',
      appendToBody: true,
      formatter: (params: unknown) => {
        const first = (Array.isArray(params) ? params[0] : params) as
          { axisValue?: number | string } | undefined;
        return tooltip(Number(first?.axisValue));
      },
    },
    series: [
      anchor,
      ...areas,
      ...(showBand
        ? [
            bandEdge('band:low', (point) => point.low, 0),
            bandEdge('band', (point) => point.high - point.low, 0.14),
          ]
        : []),
    ],
  };
}
