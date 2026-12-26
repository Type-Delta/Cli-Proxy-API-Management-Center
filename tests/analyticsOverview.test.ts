import { beforeAll, describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import {
  ActivityHeatmaps,
  fitActivityHeatmapWindow,
} from '@/features/analytics/views/overview/ActivityHeatmaps';
import { ComparisonNote } from '@/features/analytics/views/overview/ComparisonNote';
import { MetricTiles, OverviewKpis } from '@/features/analytics/views/overview/OverviewKpis';
import { formatAccumulatedDuration } from '@/features/analytics/components/analyticsFormatting';
import i18n from '@/i18n';
import {
  buildOverviewActivityQuery,
  buildOverviewMetrics,
  calendarDay,
  calendarHeatmapCells,
  METRIC_ICONS,
  overviewSparklines,
  requestHealthIntensity,
  sparklineOption,
  summarizeActivityYear,
  summarizeTrend,
  toneForCacheRate,
  tokenActivityIntensities,
} from '@/features/analytics/views/overview/overviewModel';
import {
  buildComparison,
  comparisonBand,
  comparisonBandCounts,
  RESTING_HEARTBEATS_PER_YEAR,
} from '@/features/analytics/views/overview/comparisonModel';
import * as overviewModel from '@/features/analytics/views/overview/overviewModel';
import type { AnalyticsActivity, AnalyticsSummary, TimeseriesPoint, TokenUsage } from '@/types';
import {
  parseAnalyticsUrlState,
  serializeAnalyticsUrlState,
  type AnalyticsRange,
} from '@/features/analytics/query';
import { resolveAnalyticsAsyncState } from '@/features/analytics/components/analyticsAsyncState';

const tokens = (fields: Partial<TokenUsage> = {}): TokenUsage => ({
  input: 0,
  output: 0,
  reasoning: 0,
  cached: 0,
  cache_read: 0,
  cache_creation: 0,
  total: 0,
  accounting_schema: 'v2',
  quality: 'exact',
  ...fields,
});

const summary = (fields: Partial<AnalyticsSummary> = {}): AnalyticsSummary => ({
  meta: {
    schema_version: 2,
    range: {
      start: '2026-09-01T00:00:00Z',
      end: '2026-09-03T12:00:00Z',
      time_zone: 'UTC',
    },
    degraded: false,
    dropped_events: 0,
    last_successful_write_at: '2026-09-03T12:00:00Z',
  },
  proxy_requests: 240,
  upstream_attempts: 250,
  tokens: tokens({
    input: 1_000,
    output: 400,
    reasoning: 100,
    cache_read: 250,
    cache_creation: 50,
    total: 1_800,
  }),
  known_cost_usd: '4.25',
  unpriced_tokens: 25,
  succeeded: 228,
  failed: 12,
  success_rate: '95',
  requests_per_minute: '0.0666666667',
  tokens_per_minute: '0.5',
  cache_read_rate: '25',
  range_days: '2.5',
  avg_requests_per_day: '96',
  avg_tokens_per_day: '720',
  avg_known_cost_usd_per_day: '1.7',
  price_coverage_complete: false,
  ...fields,
});

beforeAll(async () => {
  await i18n.changeLanguage('en');
});

describe('analytics overview model', () => {
  test('keeps stale content during a range-change load', () => {
    expect(resolveAnalyticsAsyncState(true, '', true)).toBe('content');
    expect(resolveAnalyticsAsyncState(true, '', false)).toBe('initial-loading');
  });

  // R6-3: the grid is a fixed rolling year, so the request no longer varies with a control.
  test('always asks for the rolling year at daily grain in the range zone', () => {
    const bangkok: AnalyticsRange = {
      preset: 'last_n_days',
      n: 7,
      timeZone: 'Asia/Bangkok',
      grain: '1d',
    };

    expect(buildOverviewActivityQuery(['key-a'], bangkok)).toEqual({
      schema_version: 2,
      operation: 'activity',
      range: { preset: 'last_n_days', n: 365, time_zone: 'Asia/Bangkok' },
      window: 'year',
      key_ids: ['key-a'],
    });
    expect(buildOverviewActivityQuery([], { ...bangkok, timeZone: 'UTC' })).toEqual({
      schema_version: 2,
      operation: 'activity',
      range: { preset: 'last_n_days', n: 365, time_zone: 'UTC' },
      window: 'year',
    });
  });

  test('cannot be built without a range zone, so it never falls back to the browser zone', () => {
    const range: AnalyticsRange = {
      preset: 'last_n_days',
      n: 7,
      timeZone: 'America/St_Johns',
      grain: '1h',
    };

    expect(buildOverviewActivityQuery(['key-a'], range)).toMatchObject({
      range: { time_zone: 'America/St_Johns' },
    });
    expect(buildOverviewActivityQuery.length).toBe(2);
    expect(overviewModel).not.toHaveProperty('buildActivityQuery');
    expect(overviewModel).not.toHaveProperty('resolvedTimeZone');
  });

  test('derives every KPI and fractional daily average from the v2 summary', () => {
    expect(buildOverviewMetrics(summary())).toMatchObject({
      requests: 240,
      succeeded: 228,
      failed: 12,
      successRate: 95,
      totalTokens: 1_800,
      cacheReadTokens: 250,
      cacheCreationTokens: 50,
      reasoningTokens: 100,
      requestsPerMinute: 0.0666666667,
      tokensPerMinute: 0.5,
      cacheReadRate: 25,
      cost: 4.25,
      unpricedTokens: 25,
      priceCoverageComplete: false,
      rangeDays: 2.5,
      avgRequests: 96,
      avgTokens: 720,
      avgCost: 1.7,
    });

    const fallback = buildOverviewMetrics(
      summary({
        success_rate: null,
        cache_read_rate: null,
        avg_requests_per_day: '',
        avg_tokens_per_day: '',
        avg_known_cost_usd_per_day: '',
      })
    );
    expect(fallback.successRate).toBe(95);
    expect(fallback.cacheReadRate).toBe(25);
    expect(fallback.avgRequests).toBe(96);
    expect(fallback.avgTokens).toBe(720);
    expect(fallback.avgCost).toBe(1.7);
  });

  test('keeps estimated token totals while marking unreported breakdowns unavailable', () => {
    const metrics = buildOverviewMetrics(
      summary({
        tokens: tokens({
          quality: 'estimated',
          input: 1_000,
          total: 1_800,
          cache_read: 0,
          cache_creation: 0,
          reasoning: 0,
        }),
        cache_read_rate: null,
      })
    );
    expect(metrics.totalTokens).toBe(1_800);
    expect(metrics.inputTokens).toBe(1_000);
    expect(metrics.cacheReadTokens).toBeNull();
    expect(metrics.cacheCreationTokens).toBeNull();
    expect(metrics.reasoningTokens).toBeNull();
    expect(metrics.cacheReadRate).toBeNull();

    const points = overviewSparklines([
      {
        start: '2026-09-01T00:00:00Z',
        end: '2026-09-01T01:00:00Z',
        proxy_requests: 1,
        upstream_attempts: 1,
        tokens: tokens({ quality: 'estimated', input: 100 }),
        known_cost_usd: '0',
        unpriced_tokens: 0,
      },
    ]);
    expect(points.cache_rate).toEqual([null]);
  });

  test('keeps exact breakdowns when estimated requests share the range', () => {
    const metrics = buildOverviewMetrics(
      summary({
        tokens: tokens({ quality: 'estimated', input: 2_000, cache_read: 250 }),
        cache_read_rate: '25',
      })
    );
    expect(metrics.cacheReadRate).toBe(25);
    expect(metrics.cacheReadTokens).toBe(250);
    expect(metrics.cacheCreationTokens).toBe(0);
    expect(metrics.reasoningTokens).toBe(0);
  });

  test('keeps timing axes nullable and exposes accumulated processing coverage', () => {
    const metrics = buildOverviewMetrics(
      summary({
        processing_time: {
          e2e_ms: 12_000,
          ttft_ms: 2_000,
          generation_ms: null,
          latency_ms: null,
          provider_latency_ms: null,
          sample_count: 3,
          ttft_sample_count: 3,
          generation_sample_count: 0,
          latency_sample_count: 0,
          provider_latency_sample_count: 0,
          partial: true,
        },
      })
    );

    expect(metrics.processingTime).toMatchObject({ e2e_ms: 12_000, generation_ms: null });
    expect(buildOverviewMetrics(summary()).processingTime).toBeNull();
  });

  test('covers each comparison metric with checked dimensional bands', () => {
    expect(comparisonBandCounts()).toEqual({
      requests: 8,
      tokens: 8,
      rpm: 9,
      tpm: 9,
      cache_rate: 10,
      cost: 21,
      processing: 10,
    });
    expect(comparisonBand('tokens', 1_000_000)?.id).toBe('war_and_peace');
    expect(comparisonBand('tokens', 1_000_000_000_000)?.id).toBe('karman_line');
    expect(buildComparison('processing', null).available).toBe(false);
    expect(buildComparison('cost', 12).formula).toBe('d / 12 USD');
  });

  test('uses the replacement comparison scales at their existing boundaries', () => {
    expect(comparisonBand('tpm', 6_670)?.id).toBe('tweets_per_minute');
    expect(comparisonBand('tpm', 120_000)?.id).toBe('novels');
    expect(comparisonBand('tpm', 783_000)?.id).toBe('days_of_talking');
    expect(comparisonBand('tpm', 33_409_875)?.id).toBe('wikipedias_per_day');
    expect(comparisonBand('cache_rate', 0.1)?.id).toBe('deja_vu');
    expect(comparisonBand('cache_rate', 15)?.id).toBe('batting');
    expect(comparisonBand('cost', 999_999)?.id).toBe('aventador_svj');
    expect(comparisonBand('cost', 1_000_000)?.id).toBe('gravity_jet_suit');
    expect(comparisonBand('cost', 24_999_999)?.id).toBe('f1_car_build');
    expect(comparisonBand('cost', 25_000_000)?.id).toBe('super_bowl');
    expect(comparisonBand('cost', 70_000_000)?.id).toBe('falcon_launches');
  });

  test('switches purchase comparisons at the price boundaries and preserves adjacent bands', () => {
    for (const [value, expected] of [
      [199.99, 'streaming'],
      [200, 'lego_delorean'],
      [999.99, 'lego_delorean'],
      [1_000, 'iphone_17_pro'],
      [3_999.99, 'iphone_17_pro'],
      [4_000, 'vision_pro'],
      [9_999.99, 'vision_pro'],
      [10_000, 'rolex_submariner'],
      [16_999.99, 'rolex_submariner'],
      [17_000, 'rtx_pro_6000'],
      [36_999.99, 'rtx_pro_6000'],
      [37_000, 'tesla_model_3'],
      [47_999.99, 'tesla_model_3'],
      [48_000, 'mustang_gt'],
      [249_999.99, 'mustang_gt'],
      [250_000, 'porsche_gt3_rs'],
      [519_999.99, 'porsche_gt3_rs'],
      [520_000, 'aventador_svj'],
      [999_999.99, 'aventador_svj'],
      [1_000_000, 'gravity_jet_suit'],
      [2_499_999.99, 'gravity_jet_suit'],
      [2_500_000, 'princess_f55'],
      [14_999_999.99, 'princess_f55'],
      [15_000_000, 'f1_car_build'],
      [24_999_999.99, 'f1_car_build'],
      [25_000_000, 'super_bowl'],
      [29_999_999.99, 'super_bowl'],
      [30_000_000, 'ah64e_apache'],
      [39_999_999.99, 'ah64e_apache'],
      [40_000_000, 'mq9a_reaper'],
      [59_999_999.99, 'mq9a_reaper'],
      [60_000_000, 'super_hornet'],
      [69_999_999.99, 'super_hornet'],
      [70_000_000, 'falcon_launches'],
    ] as const) {
      expect(comparisonBand('cost', value)?.id).toBe(expected);
    }
  });

  test('calculates named purchases from their disclosed price benchmarks in all locales', () => {
    for (const [value, name, formula, figure, year, price] of [
      [600, 'LEGO DeLorean', 'd / 200 USD', '3.0', '2026', '199.99'],
      [2_000, 'iPhone 17 Pro 256GB', 'd / 1,000 USD', '2.0', '2025', '1,099'],
      [8_000, 'Apple Vision Pro', 'd / 4,000 USD', '2.0', '2025', '3,499'],
      [15_000, 'Rolex Submariner', 'd / 10,000 USD', '1.5', '2026', '10,050'],
      [34_000, 'NVIDIA RTX PRO 6000 Blackwell', 'd / 17,000 USD', '2.0', '2026', '16,000'],
      [44_400, 'Tesla Model 3 RWD', 'd / 37,000 USD', '1.2', '2026', '36,990'],
      [96_000, 'Ford Mustang GT', 'd / 48,000 USD', '2.0', '2025', '46,560'],
      [500_000, 'Porsche 911 GT3 RS', 'd / 250,000 USD', '2.0', '2025', '241,300'],
      [780_000, 'Lamborghini Aventador SVJ', 'd / 520,000 USD', '1.5', '2019', '517,770'],
      [1_500_000, 'Gravity Jet Suit', 'd / 500,000 USD', '3.0', '2018', '440,000'],
      [5_000_000, 'Princess F55', 'd / 2,500,000 USD', '2.0', '2022', '2,499,000'],
      [18_000_000, 'F1', 'd / 15,000,000 USD', '1.2', '2024', '15M'],
      [35_000_000, 'AH-64E Apache', 'd / 35,000,000 USD', '1.0', '2022', '35,690,000'],
      [50_000_000, 'MQ-9A Reaper', 'd / 50,000,000 USD', '1.0', '2026', '50,000,000'],
      [67_000_000, 'F/A-18E/F Super Hornet', 'd / 67,000,000 USD', '1.0', '2021', '67,400,000'],
    ] as const) {
      const comparison = buildComparison('cost', value, 'en-US');
      expect(comparison.formula).toBe(formula);
      expect(comparison.figure).toBe(figure);
      expect(comparison.tooltipDefault).toContain(year);
      expect(comparison.tooltipDefault).toContain(price);

      for (const lng of ['en', 'zh-CN', 'zh-TW', 'ru', 'vi', 'ko', 'tr']) {
        expect(i18n.exists(comparison.phraseKey, { lng, fallbackLng: false })).toBe(true);
        expect(i18n.exists(comparison.tooltipKey, { lng, fallbackLng: false })).toBe(true);
        expect(i18n.t(comparison.phraseKey, { lng, value: figure })).toContain(name);
        expect(i18n.t(comparison.tooltipKey, { lng })).toContain(year);
      }

      const markup = renderToStaticMarkup(
        createElement(
          I18nextProvider,
          { i18n },
          createElement(ComparisonNote, { metric: 'cost', value })
        )
      );
      expect(markup).toContain(name);
      expect(markup).toContain(`Calculation: ${comparison.calculation}`);
      expect(markup).toContain(comparison.tooltipDefault);
    }
  });

  test('explains the F1 benchmark with a partial historical component breakdown', () => {
    const comparison = buildComparison('cost', 18_000_000);
    const explanation = i18n.t(comparison.tooltipKey, { lng: 'en' });
    expect(explanation).toContain('2024 public estimates');
    expect(explanation).toContain('\nHybrid power unit: 10.3 to 10.6M\n');
    expect(explanation).toContain('\nChassis: 600 to 650k\n');
    expect(explanation).toContain('\nGearbox: 350k\n');
    expect(explanation).toContain('\nFront and rear wings: 250k\n');
    expect(explanation).toContain('\nSteering wheel: 50k\n');
    expect(explanation).toContain('Partial breakdown; estimates vary.');
    expect(explanation).toContain('Excludes research, development, and season operations.');
  });

  test('qualifies the Reaper price as an upper-end sensor configuration', () => {
    const comparison = buildComparison('cost', 50_000_000);
    const explanation = i18n.t(comparison.tooltipKey, { lng: 'en' });
    expect(explanation).toContain('up to 50,000,000 USD per MQ-9A Reaper');
    expect(explanation).toContain('upper-end estimate for a sensor-heavy configuration');
  });

  test('uses computed heartbeat constants and numeric localized substitutions', () => {
    expect(RESTING_HEARTBEATS_PER_YEAR).toBe(70 * 60 * 24 * 365);
    const heartbeat = buildComparison('requests', RESTING_HEARTBEATS_PER_YEAR, 'en-US');
    expect(heartbeat.formula).toBe('n / 36,792,000 beats per year');
    expect(heartbeat.calculation).toBe('36,792,000 / 36,792,000 beats per year = 1.0');

    const paperback = buildComparison('tokens', 120_000, 'en-US');
    expect(paperback.figure).toBe('1.0');
    expect(paperback.calculation).toBe('120,000 / 120,000 tokens per novel = 1.0');
    expect(buildComparison('tokens', 120_000, 'zh-CN').figure).not.toContain('about one');
  });

  test('switches processing comparisons at the Mercury and Mars boundaries', () => {
    for (const [value, expected] of [
      [14 * 86_400 - 0.01, 'iss_orbits'],
      [14 * 86_400, 'work_weeks'],
      [88 * 86_400 - 0.01, 'work_weeks'],
      [88 * 86_400, 'mercury_years'],
      [210 * 86_400 - 0.01, 'mercury_years'],
      [210 * 86_400, 'mars_trips'],
      [31_557_600 - 0.01, 'mars_trips'],
      [31_557_600, 'years'],
    ] as const) {
      expect(comparisonBand('processing', value)?.id).toBe(expected);
    }
  });

  test('calculates planetary processing comparisons and explains their scales in all locales', () => {
    for (const [value, id, formula, figure, days] of [
      [176 * 86_400, 'mercury_years', 's / 7,603,200 seconds per Mercury year', '2.0', '88'],
      [315 * 86_400, 'mars_trips', 's / 18,144,000 seconds per Mars trip', '1.5', '210'],
    ] as const) {
      const comparison = buildComparison('processing', value, 'en-US');
      expect(comparison.bandId).toBe(id);
      expect(comparison.formula).toBe(formula);
      expect(comparison.figure).toBe(figure);

      for (const lng of ['en', 'zh-CN', 'zh-TW', 'ru', 'vi', 'ko', 'tr']) {
        expect(i18n.exists(comparison.phraseKey, { lng, fallbackLng: false })).toBe(true);
        expect(i18n.exists(comparison.tooltipKey, { lng, fallbackLng: false })).toBe(true);
        expect(i18n.t(comparison.tooltipKey, { lng })).toContain(days);
        expect(i18n.t(comparison.phraseKey, { lng, value: figure })).toContain(figure);
      }

      const markup = renderToStaticMarkup(
        createElement(
          I18nextProvider,
          { i18n },
          createElement(ComparisonNote, { metric: 'processing', value })
        )
      );
      expect(markup).toContain(comparison.tooltipDefault);
      expect(markup).toContain(`Calculation: ${comparison.calculation}`);
    }

    expect(buildComparison('processing', 210 * 86_400).tooltipDefault).toContain(
      'during a favorable launch window'
    );
  });

  test('formats accumulated timing in human-sized units and explains coverage', () => {
    expect(formatAccumulatedDuration(31_557_600_000, 'en-US')).toBe('1 yr');
    expect(formatAccumulatedDuration(86_400_000, 'en-US')).toBe('1 day');

    const markup = renderToStaticMarkup(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(OverviewKpis, {
          summary: summary({
            upstream_attempts: 600,
            processing_time: {
              e2e_ms: 31_557_600_000,
              ttft_ms: 2_000,
              generation_ms: null,
              latency_ms: null,
              provider_latency_ms: null,
              sample_count: 600,
              ttft_sample_count: 600,
              generation_sample_count: 0,
              latency_sample_count: 0,
              provider_latency_sample_count: 0,
              partial: true,
            },
          }),
          sparklines: {
            times: [],
            requests: [],
            tokens: [],
            rpm: [],
            tpm: [],
            cache_rate: [],
            cost: [],
          },
          trendsLoading: false,
        })
      )
    );

    expect(markup).toContain('1 yr');
    expect(markup).toContain('E2E timing observed for 600 of 600 upstream attempts.');
    expect(markup).toContain('Some timing fields are unavailable for these attempts.');
    expect(markup).not.toContain('of 240 requests observed');
    expect(markup).not.toContain('Accumulated E2E duration');
    expect(markup).not.toContain('processingCoverage');
    expect(markup).not.toContain('How we compare');
    expect(markup.indexOf('Processing time')).toBeLessThan(markup.indexOf('Daily average'));
  });

  test('makes the full comparison phrase the accessible tooltip trigger', () => {
    const markup = renderToStaticMarkup(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(ComparisonNote, { metric: 'tokens', value: 120_000 })
      )
    );

    expect(markup).toContain('aria-describedby="');
    expect(markup).toContain('Calculation: 120,000 / 120,000 tokens per novel = 1.0');
    expect(markup).toContain('Scale: 0.75 words per token.');
    expect(markup).not.toContain('500 words per page');
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).toContain('aria-hidden="true"');
    expect(markup).not.toContain('title="Explain this comparison"');
  });

  test('keeps paper and dictionary scale assumptions with the matching token comparison', () => {
    const render = (value: number) =>
      renderToStaticMarkup(
        createElement(
          I18nextProvider,
          { i18n },
          createElement(ComparisonNote, { metric: 'tokens', value })
        )
      );

    expect(render(100_000_000_000)).toContain('Scale: 500 words per page and 0.1 mm per page.');
    expect(render(10_000_000)).toContain(
      'Scale: 6,150 characters per page divided by 4 characters per token.'
    );
  });

  test('derives six sparkline series and per-bucket rates', () => {
    const point: TimeseriesPoint = {
      start: '2026-09-03T10:00:00Z',
      end: '2026-09-03T10:30:00Z',
      proxy_requests: 60,
      upstream_attempts: 62,
      tokens: tokens({ input: 1_000, cache_read: 250, total: 3_000 }),
      known_cost_usd: '1.25',
      unpriced_tokens: 0,
    };

    expect(overviewSparklines([point])).toEqual({
      times: ['2026-09-03T10:00:00Z'],
      requests: [60],
      tokens: [3_000],
      rpm: [2],
      tpm: [100],
      cache_rate: [25],
      cost: [1.25],
    });
  });

  test('uses exact-subset cache rates for mixed-quality buckets', () => {
    const point: TimeseriesPoint = {
      start: '2026-09-03T10:00:00Z',
      end: '2026-09-03T10:30:00Z',
      proxy_requests: 60,
      upstream_attempts: 62,
      tokens: tokens({ quality: 'estimated', input: 2_000, total: 3_000 }),
      cache_read_rate: '25',
      known_cost_usd: '1.25',
      unpriced_tokens: 0,
    };

    expect(overviewSparklines([point]).cache_rate).toEqual([25]);
  });

  test('summarizes a trend without exposing its raw point list', () => {
    expect(summarizeTrend([0.09513888888888888, 2, 1], (value) => value.toFixed(1))).toEqual({
      first: '0.1',
      last: '1.0',
      peak: '2.0',
      direction: 'up',
    });
    expect(summarizeTrend([4, 4], String).direction).toBe('flat');
    expect(summarizeTrend([4, 2], String).direction).toBe('down');
    expect(summarizeTrend([], String)).toBeNull();
  });

  test('leaves KPI tooltip placement to the chart adapter', () => {
    const option = sparklineOption({
      data: [['2026-09-04T00:00:00Z', 49]],
      seriesName: 'Requests',
      animationDelay: 140,
      color: 'var(--viz-success)',
      tooltipFormatter: () => 'Requests',
      axisPointer: { type: 'line', snap: true },
    });

    expect(option).toMatchObject({
      animationDuration: Math.round(1000 / 1.85),
      animationDurationUpdate: Math.round(500 / 1.35),
      animationDelay: 140,
    });
    expect(option.tooltip).toMatchObject({ trigger: 'axis', appendToBody: true });
    expect(option.tooltip).not.toHaveProperty('confine');
    expect(option.tooltip).not.toHaveProperty('position');
  });

  test('uses CPAUK cache-rate thresholds without marking a low rate as a failure', () => {
    expect(toneForCacheRate(null)).toBe('idle');
    expect(toneForCacheRate(19.99)).toBe('idle');
    expect(toneForCacheRate(20)).toBe('warning');
    expect(toneForCacheRate(50)).toBe('good');
  });

  test('maps token intensity continuously without letting outliers flatten active buckets', () => {
    const intensities = tokenActivityIntensities([0, 1, 10, 100, 1_000, 10_000, Number.NaN]);
    expect(intensities[0]).toBe(0);
    expect(intensities[6]).toBe(0);
    expect(intensities.slice(1, 6)).toEqual([...intensities.slice(1, 6)].sort((a, b) => a - b));
    expect(intensities[1]).toBeGreaterThan(0);
    expect(intensities[1]).toBeLessThan(intensities[5]);
    expect(intensities[5]).toBe(1);
    expect(tokenActivityIntensities([0, 7, 7])).toEqual([0, 1, 1]);
  });

  test('maps request health continuously from unhealthy to healthy', () => {
    expect(requestHealthIntensity(0, 0)).toBe(-1);
    expect(requestHealthIntensity(0, 10)).toBe(0);
    expect(requestHealthIntensity(4, 6)).toBe(0.4);
    expect(requestHealthIntensity(96, 4)).toBe(0.96);
    expect(requestHealthIntensity(100, 0)).toBe(1);
    expect(requestHealthIntensity(70, 30)).toBe(0.7);
    expect(requestHealthIntensity(0, 10, 0)).toBe(1);
    expect(requestHealthIntensity(96, 4)).toBeLessThan(requestHealthIntensity(100, 0));
    expect(requestHealthIntensity(97, 3)).toBeGreaterThan(requestHealthIntensity(96, 4));
  });

  test('places Sunday first and preserves missing days across year boundaries', () => {
    expect(
      calendarHeatmapCells([
        ['2026-01-04', 5],
        ['2025-12-31', 2],
        ['2026-01-03', 3],
      ])
    ).toEqual([
      { day: '2025-12-31', intensity: 2, row: 3, column: 0 },
      { day: '2026-01-03', intensity: 3, row: 6, column: 0 },
      { day: '2026-01-04', intensity: 5, row: 0, column: 1 },
    ]);
    expect(calendarHeatmapCells([])).toEqual([]);
  });

  test('fits trailing whole-week columns and rebases their grid coordinates', () => {
    const data = Array.from({ length: 365 }, (_, index): [string, number] => [
      new Date(Date.UTC(2025, 8, 5) + index * 86_400_000).toISOString().slice(0, 10),
      index === 364 ? 5 : 0,
    ]);
    const cells = calendarHeatmapCells(data);
    const windowed = fitActivityHeatmapWindow(cells, 47);

    expect(windowed.columnCount).toBe(3);
    expect(windowed.cells).toHaveLength(20);
    expect(windowed.cells[0]).toMatchObject({ column: 0, day: '2026-08-16' });
    expect(windowed.cells.at(-1)).toMatchObject({ column: 2, day: '2026-09-04', intensity: 5 });
    expect(windowed.cells.filter((cell) => cell.intensity === 0)).toHaveLength(19);
    expect(fitActivityHeatmapWindow(cells, 10_000).columnCount).toBe(53);
  });

  test('reads each bucket back as a calendar day in the response zone', () => {
    // 17:00 UTC is already the next local day in Bangkok; the label must follow the response.
    expect(calendarDay({ start: '2026-09-03T17:00:00Z' }, 'Asia/Bangkok')).toBe('2026-09-04');
    expect(calendarDay({ start: '2026-09-03T17:00:00Z' }, 'UTC')).toBe('2026-09-03');
    expect(calendarDay({ start: 'not-a-date' }, 'UTC')).toBe('');
  });

  test('summarizes a year as total, best, worst and per-month rows for AT', () => {
    const day = (start: string, requests: number, total: number) => ({
      start,
      end: start,
      requests,
      succeeded: requests,
      failed: 0,
      input_tokens: 0,
      output_tokens: 0,
      cached_tokens: 0,
      cache_read_tokens: 0,
      cache_creation_tokens: 0,
      reasoning_tokens: 0,
      total_tokens: total,
      known_cost_usd: '0',
    });
    const summary = summarizeActivityYear(
      [
        day('2026-08-30T00:00:00Z', 3, 30),
        day('2026-08-31T00:00:00Z', 0, 0),
        day('2026-09-01T00:00:00Z', 9, 90),
      ],
      (bucket) => bucket.total_tokens,
      'UTC'
    );

    expect(summary.total).toBe(120);
    expect(summary.best).toEqual({ day: '2026-09-01', value: 90 });
    // An empty day is missing data, not a record low.
    expect(summary.worst).toEqual({ day: '2026-08-30', value: 30 });
    expect(summary.months).toEqual([
      { month: '2026-08', requests: 3, tokens: 30 },
      { month: '2026-09', requests: 9, tokens: 90 },
    ]);
  });

  test('gives every KPI an icon so the tone reads without the removed accent rule', () => {
    expect(Object.keys(METRIC_ICONS)).toEqual([
      'requests',
      'tokens',
      'rpm',
      'tpm',
      'cache_rate',
      'cost',
    ]);
    expect(Object.values(METRIC_ICONS).every((icon) => typeof icon === 'function')).toBe(true);
  });

  test('renders each KPI as one named keyboard stop with hidden sparklines', () => {
    const markup = renderToStaticMarkup(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(OverviewKpis, {
          summary: summary(),
          sparklines: {
            times: ['2026-09-03T10:00:00Z', '2026-09-03T11:00:00Z', '2026-09-03T12:00:00Z'],
            requests: [1, 2, 3],
            tokens: [100, 200, 150],
            rpm: [0.09513888888888888, 0.2, 0.1],
            tpm: [10, 20, 15],
            cache_rate: [20, 50, 40],
            cost: [0.01, 0.03, 0.02],
          },
          trendsLoading: false,
        })
      )
    );

    expect(markup.match(/role="group"/g)).toHaveLength(7);
    expect(markup.match(/tabindex="0"/g)).toHaveLength(7);
    expect(markup.match(/aria-hidden="true"/g)?.length).toBeGreaterThanOrEqual(6);
    expect(markup).not.toContain('0.09513888888888888');
    // R6-8: the tone now tints the label icon; the 28x3 accent rule is gone.
    expect(markup).toContain('--metric-accent:var(--text-tertiary)');
    expect(markup).toContain('--metric-accent:var(--amber-color)');
    // One tone-tinted icon per KPI card; comparison help icons stay visually smaller.
    expect(markup.match(/width="15" height="15"/g)).toHaveLength(6);
    expect(
      [...markup.matchAll(/aria-label="([^"]+)"/g)].every((match) => match[1].length < 200)
    ).toBe(true);
  });

  // R6-3 removed the control but left the URL parameter tolerated, so old deep links still load.
  test('still parses a legacy activity window from the hash query without rendering a control', () => {
    const state = parseAnalyticsUrlState('?range=last_n_days&n=7&time_zone=UTC&activity=month');
    expect(state.activityWindow).toBe('month');
    expect(serializeAnalyticsUrlState(state)).toContain('activity=month');
    expect(parseAnalyticsUrlState('?activity=nonsense').activityWindow).toBe('week');
  });

  test('renders shared metric tiles as one keyboard stop with a summarized trend label', () => {
    const markup = renderToStaticMarkup(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(MetricTiles, {
          label: 'Scoped metrics',
          cards: [
            {
              key: 'tokens',
              label: 'Total tokens',
              value: { text: '1.8K', title: '1800' },
              ariaLabel: 'Total tokens: 1.8K.',
              accent: 'var(--text-tertiary)',
              detail: null,
              trend: {
                points: Array.from({ length: 40 }, (_, index) => index / 3),
                formatter: (value: number) => value.toFixed(6),
                loading: false,
              },
            },
          ],
        })
      )
    );

    expect(markup.match(/role="group"/g)).toHaveLength(1);
    expect(markup.match(/tabindex="0"/g)).toHaveLength(1);
    const labels = [...markup.matchAll(/aria-label="([^"]*)"/g)].map((match) => match[1]);
    expect(labels.length).toBeGreaterThan(0);
    expect(labels.every((label) => label.length < 200)).toBe(true);
  });

  test('renders both year heatmaps as one chart each with a hidden month table', () => {
    const day = (
      start: string,
      fields: Partial<AnalyticsActivity['buckets'][number]> = {}
    ): AnalyticsActivity['buckets'][number] => ({
      start,
      end: start,
      requests: 5,
      succeeded: 4,
      failed: 1,
      input_tokens: 1_000,
      output_tokens: 400,
      cached_tokens: 0,
      cache_read_tokens: 250,
      cache_creation_tokens: 50,
      reasoning_tokens: 100,
      total_tokens: 1_800,
      known_cost_usd: '0.10',
      ...fields,
    });
    const activity: AnalyticsActivity = {
      meta: summary().meta,
      grain: '1d',
      zone: 'UTC',
      buckets: [day('2026-08-31T00:00:00Z'), day('2026-09-01T00:00:00Z')],
    };
    const markup = renderToStaticMarkup(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(ActivityHeatmaps, { activity, loading: false, error: '' })
      )
    );

    expect(markup).toContain(i18n.t('analytics.total_tokens'));
    expect(markup).toContain('3,600');
    expect(markup).toContain(i18n.t('analytics.overview.success_rate'));
    expect(markup).toContain('80.0%');
    // R6-3: the pointer readout is gone; the tooltip lives on the cell and AT gets a table.
    expect(markup).not.toContain('role="tooltip"');
    expect(markup).not.toContain('Hover or focus a cell to read its bucket.');
    expect(markup).not.toContain('role="grid"');
    // Two charts, each a single `role=img` stop, each with its per-month table beside it.
    expect(markup.match(/role="img"/g)).toHaveLength(2);
    expect(markup.match(/<caption>/g)).toHaveLength(2);
    // R6-3(a): the hovered cell is mirrored into one visually hidden live region per grid.
    expect(markup.match(/role="status" aria-live="polite"/g)).toHaveLength(2);
    expect(markup).toContain('<caption>Token activity by month</caption>');
    expect(markup).toContain('<caption>Request health by month</caption>');
    expect(markup).toContain('2026-08');
    expect(markup).toContain('2026-09');
    expect(markup).toContain('color-mix(in oklab');
    expect(markup).not.toContain('linear-gradient(in oklab');
    expect(markup).not.toContain('%%');
    expect(markup.match(/<i /g)).toHaveLength(12);
    const ninetyPercentMarkup = renderToStaticMarkup(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(ActivityHeatmaps, {
          activity: {
            ...activity,
            buckets: [day('2026-09-01T00:00:00Z', { succeeded: 9, failed: 1 })],
          },
          loading: false,
          error: '',
        })
      )
    );
    expect(ninetyPercentMarkup).toContain(
      'color-mix(in oklab, var(--viz-health-3) 100%, var(--viz-health-1))'
    );
    const healthBoundaryMarkup = renderToStaticMarkup(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(ActivityHeatmaps, {
          activity: {
            ...activity,
            buckets: [
              day('2026-08-30T00:00:00Z', { succeeded: 0, failed: 0 }),
              day('2026-08-31T00:00:00Z', { succeeded: 0, failed: 10 }),
              day('2026-09-01T00:00:00Z', { succeeded: 4, failed: 6 }),
              day('2026-09-02T00:00:00Z', { succeeded: 41, failed: 59 }),
            ],
          },
          loading: false,
          error: '',
        })
      )
    );
    expect(healthBoundaryMarkup).toContain('background:var(--viz-health-1)');
    expect(healthBoundaryMarkup).toContain(
      'color-mix(in oklab, var(--viz-health-3) 2%, var(--viz-health-1))'
    );
    // R6-3: the window Select is gone from the section header.
    expect(markup).not.toContain(i18n.t('analytics.overview.activity_window'));
    expect(markup).not.toContain('<button');
    expect(
      [...markup.matchAll(/aria-label="([^"]+)"/g)].every((match) => match[1].length < 200)
    ).toBe(true);
  });
});
