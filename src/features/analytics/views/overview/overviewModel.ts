import type { ComponentType, ReactNode } from 'react';
import type { TFunction } from 'i18next';
import type { EChartsCoreOption } from 'echarts/core';
import type {
  ActivityBucket,
  AnalyticsActivityQuery,
  AnalyticsSummary,
  TimeseriesPoint,
} from '@/types';
import {
  IconBadgeDollarSign,
  IconDownload,
  IconModelCluster,
  IconSatellite,
  IconTimer,
  type IconProps,
} from '@/components/ui/icons';
import type { MeterTone } from '@/features/dashboard/utils';
import { analyticsRate as rate, formatNumber } from '../../components/analyticsFormatting';
import { healthSuccessPercent } from '../../healthRate';
import { MAX_ANALYTICS_KEY_FILTERS, type AnalyticsRange } from '../../query';
import type { ComparisonMetric } from './comparisonModel';

/** Fixed calendar grid: seven day rows, one column per Sunday-first week, as GitHub draws it. */
export const HEATMAP_ROWS = 7;
/** The rolling contribution window: one year of daily buckets, always. */
export const ACTIVITY_YEAR_DAYS = 365;

/**
 * Activity is a fixed rolling year at daily grain — the operator reads seasonality here, not the
 * page range. The zone still comes from the selected range, so the day boundaries the grid draws
 * are the ones the KPI tiles counted against.
 */
export function buildOverviewActivityQuery(
  keyIds: string[],
  range: AnalyticsRange
): AnalyticsActivityQuery {
  const uniqueKeyIds = [...new Set(keyIds)].slice(0, MAX_ANALYTICS_KEY_FILTERS);
  return {
    schema_version: 2,
    operation: 'activity',
    range: { preset: 'last_n_days', n: ACTIVITY_YEAR_DAYS, time_zone: range.timeZone },
    window: 'year',
    ...(uniqueKeyIds.length ? { key_ids: uniqueKeyIds } : {}),
  };
}

const finite = (value: number | null | undefined) =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;

const numeric = (value: number | string | null | undefined): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

/**
 * Maps bucket totals onto 0-1 over the P5-P95 band on a log scale, so a handful of spikes cannot
 * flatten every other bucket while neighboring days still receive neighboring shades.
 */
export function tokenActivityIntensities(values: readonly number[]): number[] {
  const positive = values
    .filter((value) => Number.isFinite(value) && value > 0)
    .sort((left, right) => left - right);
  if (positive.length === 0) return values.map(() => 0);
  const low = positive[Math.max(0, Math.ceil(positive.length * 0.05) - 1)];
  const high = positive[Math.max(0, Math.ceil(positive.length * 0.95) - 1)];
  if (low === high) {
    return values.map((value) => (Number.isFinite(value) && value > 0 ? 1 : 0));
  }
  const logLow = Math.log1p(low);
  const logRange = Math.log1p(high) - logLow;
  return values.map((value) => {
    if (!Number.isFinite(value) || value <= 0) return 0;
    const clamped = Math.min(Math.max(value, low), high);
    const ratio = (Math.log1p(clamped) - logLow) / logRange;
    // Keep the quietest active day clear of the empty-cell color.
    return Math.min(1, Math.max(0.02, ratio));
  });
}

export function requestHealthIntensity(
  succeeded: number,
  failed: number,
  healthFailed?: number
): number {
  const success = Number.isFinite(succeeded) && succeeded > 0 ? succeeded : 0;
  const rawFailure = Number.isFinite(failed) && failed > 0 ? failed : 0;
  const failure =
    Number.isFinite(healthFailed ?? failed) && (healthFailed ?? failed) > 0
      ? (healthFailed ?? failed)
      : 0;
  const total = success + failure;
  // Negative intensity keeps no-attempt days distinct from real 0% success days in the renderer.
  if (total === 0) return success + rawFailure > 0 ? 1 : -1;
  return success / total;
}

export const requestHealthIntensities = (buckets: readonly ActivityBucket[]): number[] =>
  buckets.map((bucket) =>
    requestHealthIntensity(bucket.succeeded, bucket.failed, bucket.health_failed)
  );

export type OverviewMetricKey = Exclude<ComparisonMetric, 'processing'>;

/** The six trend series plus the bucket starts they share, so tooltips can name the bucket. */
export type OverviewSparklines = Record<OverviewMetricKey, Array<number | null>> & {
  times: string[];
};

export type TrendSummary = {
  first: string;
  last: string;
  peak: string;
  direction: 'up' | 'down' | 'flat';
};

export type FormattedValue = {
  text: string;
  title?: string;
  animatedValue?: number | null;
  animatedScale?: number;
  animatedFormat?: (value: number) => string;
};

/** One KPI tile: label, value, detail rows and an optional decorative trend. */
export type MetricCard<Key extends string = string> = {
  key: Key;
  label: string;
  value: FormattedValue;
  detail: ReactNode;
  ariaLabel: string;
  accent: string;
  /** Sits inline with the label, tinted by `accent`; see METRIC_ICONS. */
  icon?: ComponentType<IconProps>;
  comparison?: { metric: ComparisonMetric; value: number | null };
  trend?: {
    points: Array<number | null>;
    /** Bucket starts, parallel to `points`; the tooltip names the bucket the cursor snapped to. */
    times?: string[];
    formatter: (value: number) => string;
    loading: boolean;
  };
};

/**
 * R6-8: the metric's identity is carried by an icon beside its label rather than by a coloured
 * rule above it, so the tone is still legible without spending a row of the card on it.
 */
export const METRIC_ICONS: Record<OverviewMetricKey, ComponentType<IconProps>> = {
  requests: IconSatellite,
  tokens: IconModelCluster,
  rpm: IconTimer,
  tpm: IconTimer,
  cache_rate: IconDownload,
  cost: IconBadgeDollarSign,
};

export const TONE_ACCENTS: Record<MeterTone, string> = {
  good: 'var(--viz-success)',
  warning: 'var(--amber-color)',
  critical: 'var(--viz-failure)',
  idle: 'var(--text-tertiary)',
};

export const exactNumber = (value: number, locale?: string): FormattedValue => ({
  text: formatNumber(value, locale),
  title: String(value),
});

/**
 * Summarizes a sparkline as first → last, direction and peak, so the label
 * stays short and readable instead of dumping every raw point.
 */
export function trendAriaLabel(
  t: TFunction,
  label: string,
  points: readonly (number | null)[],
  formatter: (value: number) => string
): string {
  const summary = summarizeTrend(points, formatter);
  if (!summary) {
    return `${label}: ${t('analytics.overview.no_timeseries_points', {
      defaultValue: 'No time-series points',
    })}`;
  }
  const direction = summary.direction === 'up' ? '↑' : summary.direction === 'down' ? '↓' : '→';
  const maximumLabel = t('analytics.analysis.maximum', { defaultValue: 'max' });
  return `${label}. ${summary.first} → ${summary.last}. ${direction}. ${maximumLabel}: ${summary.peak}.`;
}

export function summarizeTrend(
  points: readonly (number | null)[],
  formatter: (value: number) => string
): TrendSummary | null {
  const values = points.filter((value): value is number => Number.isFinite(value));
  if (values.length === 0) return null;
  const first = values[0];
  const last = values[values.length - 1];
  return {
    first: formatter(first),
    last: formatter(last),
    peak: formatter(Math.max(...values)),
    direction: last > first ? 'up' : last < first ? 'down' : 'flat',
  };
}

/** CPAUK's shared cache-health thresholds; a low cache rate is neutral, not a failure. */
export function toneForCacheRate(rate: number | null): MeterTone {
  if (rate === null || rate < 20) return 'idle';
  if (rate < 50) return 'warning';
  return 'good';
}

const bucketMinutes = (point: TimeseriesPoint) => {
  const span = new Date(point.end).getTime() - new Date(point.start).getTime();
  return Number.isFinite(span) && span > 0 ? span / 60_000 : 0;
};

/** Sparkline series are per-bucket rates, so RPM/TPM trends read as rates, not volumes. */
export function overviewSparklines(points: readonly TimeseriesPoint[]): OverviewSparklines {
  return {
    times: points.map((point) => point.start),
    requests: points.map((point) => point.proxy_requests),
    tokens: points.map((point) => point.tokens.total),
    rpm: points.map((point) => {
      const minutes = bucketMinutes(point);
      return minutes > 0 ? point.proxy_requests / minutes : 0;
    }),
    tpm: points.map((point) => {
      const minutes = bucketMinutes(point);
      return minutes > 0 ? point.tokens.total / minutes : 0;
    }),
    cache_rate: points.map((point) =>
      point.cache_read_rate !== undefined
        ? numeric(point.cache_read_rate)
        : point.tokens.quality === 'exact'
          ? rate(point.tokens.cache_read, point.tokens.input)
          : null
    ),
    cost: points.map((point) => numeric(point.known_cost_usd) ?? 0),
  };
}

export type OverviewMetrics = {
  requests: number;
  upstreamAttempts: number;
  succeeded: number;
  failed: number;
  successRate: number | null;
  totalTokens: number;
  inputTokens: number;
  cacheReadTokens: number | null;
  cacheCreationTokens: number | null;
  reasoningTokens: number | null;
  requestsPerMinute: number;
  tokensPerMinute: number;
  cacheReadRate: number | null;
  cost: number | null;
  costLabel: string;
  unpricedTokens: number;
  priceCoverageComplete: boolean;
  rangeDays: number | null;
  avgRequests: number | null;
  avgTokens: number | null;
  avgCost: number | null;
  avgCostLabel: string;
  processingTime: NonNullable<AnalyticsSummary['processing_time']> | null;
};

/**
 * Reads the v2 summary DTO into display numbers, recomputing the rates CPAUK
 * shows when an older server leaves them out rather than printing a dash.
 */
export function buildOverviewMetrics(summary: AnalyticsSummary): OverviewMetrics {
  const succeeded = finite(summary.succeeded);
  const failed = finite(summary.failed);
  const inputTokens = finite(summary.tokens.input);
  const reportedCacheReadTokens = finite(summary.tokens.cache_read);
  const breakdownAvailable = summary.tokens.quality === 'exact' || summary.cache_read_rate !== null;
  const cacheReadTokens = breakdownAvailable ? reportedCacheReadTokens : null;
  const requests = finite(summary.proxy_requests);
  const upstreamAttempts = finite(summary.upstream_attempts);
  const totalTokens = finite(summary.tokens.total);
  const cost = numeric(summary.known_cost_usd);
  const rangeDays = numeric(summary.range_days);
  const perDay = (value: number | null) =>
    value !== null && rangeDays !== null && rangeDays > 0 ? value / rangeDays : null;
  const avgRequests = numeric(summary.avg_requests_per_day) ?? perDay(requests);
  const avgTokens = numeric(summary.avg_tokens_per_day) ?? perDay(totalTokens);
  const avgCost = numeric(summary.avg_known_cost_usd_per_day) ?? perDay(cost);
  return {
    requests,
    upstreamAttempts,
    succeeded,
    failed,
    successRate:
      healthSuccessPercent(succeeded, failed, summary.health_failed) ??
      numeric(summary.success_rate) ??
      null,
    totalTokens,
    inputTokens,
    cacheReadTokens,
    cacheCreationTokens: breakdownAvailable ? finite(summary.tokens.cache_creation) : null,
    reasoningTokens: breakdownAvailable ? finite(summary.tokens.reasoning) : null,
    requestsPerMinute: numeric(summary.requests_per_minute) ?? 0,
    tokensPerMinute: numeric(summary.tokens_per_minute) ?? 0,
    cacheReadRate: breakdownAvailable
      ? (numeric(summary.cache_read_rate) ?? rate(reportedCacheReadTokens, inputTokens))
      : null,
    cost,
    costLabel: summary.known_cost_usd ?? '',
    unpricedTokens: finite(summary.unpriced_tokens),
    priceCoverageComplete: summary.price_coverage_complete !== false,
    rangeDays,
    avgRequests,
    avgTokens,
    avgCost,
    avgCostLabel:
      numeric(summary.avg_known_cost_usd_per_day) === null
        ? (avgCost?.toString() ?? '')
        : summary.avg_known_cost_usd_per_day,
    processingTime: summary.processing_time ?? null,
  };
}

/** One decimal is enough to make a partial day visible without pretending to precision. */
export const roundToTenth = (value: number) => Math.round(value * 10) / 10;

/* ------------------------------------------------------------------ chart options */

/** One heatmap cell: the local day, and its continuous color intensity. */
export type CalendarDatum = [string, number];

const calendarDayFormats = new Map<string, Intl.DateTimeFormat>();

const calendarDayFormat = (zone: string) => {
  let format = calendarDayFormats.get(zone);
  if (!format) {
    if (calendarDayFormats.size >= 64) {
      const oldest = calendarDayFormats.keys().next().value;
      if (oldest !== undefined) calendarDayFormats.delete(oldest);
    }
    format = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    calendarDayFormats.set(zone, format);
  }
  return format;
};

/** A local YYYY-MM-DD key; the calendar coordinate matches cells to days by this string. */
export const calendarDay = (bucket: Pick<ActivityBucket, 'start'>, zone?: string): string => {
  const date = new Date(bucket.start);
  if (Number.isNaN(date.getTime())) return '';
  // The server already emits bucket starts at local midnight, so reading the parts back in the
  // response zone recovers the calendar day the operator is looking at.
  return calendarDayFormat(zone || 'UTC').format(date);
};

/** Places calendar dates in Sunday-first columns, preserving gaps and year boundaries. */
export function calendarHeatmapCells(data: CalendarDatum[]) {
  const sorted = [...data].sort(([a], [b]) => a.localeCompare(b));
  if (!sorted.length) return [];
  const first = new Date(`${sorted[0][0]}T00:00:00Z`);
  const origin = first.getTime() - first.getUTCDay() * 86_400_000;
  return sorted.map(([day, level]) => {
    const date = new Date(`${day}T00:00:00Z`);
    return {
      day,
      intensity: level,
      row: date.getUTCDay(),
      column: Math.floor((date.getTime() - origin) / 604_800_000),
    };
  });
}

/** The sparkline option shared by every KPI tile: line, soft area, no chrome. */
export function sparklineOption(input: {
  animationDelay?: number;
  /** [bucket start ISO, value] so the tooltip can name the bucket the cursor snapped to. */
  data: Array<[string, number | null]>;
  seriesName: string;
  color: string;
  tooltipFormatter: (params: unknown) => string;
  axisPointer: unknown;
}): EChartsCoreOption {
  return {
    animationDuration: Math.round(1000 / 1.85),
    animationDurationUpdate: Math.round(500 / 1.35),
    animationDelay: input.animationDelay ?? 0,
    grid: { top: 2, right: 0, bottom: 0, left: 0, containLabel: false },
    // KPI cards clip their contents to preserve rounded corners; the chart adapter portals this
    // panel outside that boundary while ECharts still owns its placement and transitions.
    tooltip: {
      trigger: 'axis',
      appendToBody: true,
      formatter: input.tooltipFormatter,
      axisPointer: input.axisPointer,
    },
    xAxis: { type: 'category', show: false, boundaryGap: false, data: input.data.map(([x]) => x) },
    yAxis: { type: 'value', show: false, scale: true },
    series: [
      {
        type: 'line',
        name: input.seriesName,
        data: input.data.map(([, y]) => y),
        showSymbol: false,
        cursor: 'default',
        // ECharts cannot derive emphasis colours from CSS var() strings.
        emphasis: {
          lineStyle: { color: input.color, width: 1.5 },
          itemStyle: { color: input.color },
          areaStyle: { color: input.color, opacity: 0.16 },
        },
        smooth: 0.25,
        lineStyle: { width: 1.5, color: input.color },
        itemStyle: { color: input.color },
        areaStyle: { color: input.color, opacity: 0.16 },
      },
    ],
  };
}

/** Per-month totals for the visually-hidden table that stands in for the grid. */
export type MonthTotal = { month: string; requests: number; tokens: number };

/** Year summary the heatmap's aria-label and hidden table are built from. */
export type YearSummary = {
  total: number;
  best: { day: string; value: number } | null;
  worst: { day: string; value: number } | null;
  months: MonthTotal[];
};

/**
 * Reduces a year of daily buckets to what assistive technology gets instead of 365 cells:
 * the total, the busiest and quietest recorded days, and one row per calendar month.
 */
export function summarizeActivityYear(
  buckets: readonly ActivityBucket[],
  value: (bucket: ActivityBucket) => number,
  zone?: string
): YearSummary {
  const months = new Map<string, MonthTotal>();
  let total = 0;
  let best: YearSummary['best'] = null;
  let worst: YearSummary['worst'] = null;
  for (const bucket of buckets) {
    const day = calendarDay(bucket, zone);
    if (!day) continue;
    const amount = finite(value(bucket));
    total += amount;
    const month = day.slice(0, 7);
    const row = months.get(month) ?? { month, requests: 0, tokens: 0 };
    row.requests += finite(bucket.requests);
    row.tokens += finite(bucket.total_tokens);
    months.set(month, row);
    // "Best" and "worst" only mean something among days that recorded traffic; an empty day is
    // absence of data, not a record low.
    if (amount <= 0) continue;
    if (!best || amount > best.value) best = { day, value: amount };
    if (!worst || amount < worst.value) worst = { day, value: amount };
  }
  return { total, best, worst, months: [...months.values()] };
}
