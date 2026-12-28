import { beforeAll, describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  TokenUsageChart,
  TopModelsChart,
} from '@/features/analytics/views/analysis/TimeSeriesCharts';
import { CostBreakdown, ModelEfficiency } from '@/features/analytics/views/analysis/CostInsights';
import { KeyModelHeatmap } from '@/features/analytics/views/analysis/KeyModelHeatmap';
import { LatencyDiagnostics } from '@/features/analytics/views/analysis/LatencyDiagnostics';
import i18n from '@/i18n';
import {
  axisLabelInterval,
  buildDistributionRows,
  buildHeatmapMatrix,
  buildLogAxis,
  buildModelEfficiency,
  buildTokenSeries,
  buildTopModelSeries,
  costRadarScale,
  cellInk,
  contrastRatio,
  deriveUnclassifiedTokens,
  distributionChartHeight,
  distributionOption,
  heatmapChartHeight,
  keyModelHeatmapOption,
  heatmapCellMetricValue,
  latencyOption,
  latencyRadarAxisOffset,
  latencyRadarOption,
  logScaleTooltipTitle,
  median,
  rampColor,
  resolveLatencyPresentation,
  resolveTimingMetrics,
  selectHeatmapModels,
  slowestLatencySamples,
  TIMING_METRIC_KEYS,
  tokenUsageOption,
  topModelColor,
  topModelsOption,
  wrapRadarLabel,
  ANALYSIS_CHART_HEIGHT,
  ANALYSIS_GRID,
  CELL_INK_CONTRAST,
  LATENCY_SAMPLE_BROWSE_LIMIT,
  TOKEN_CATEGORY_KEYS,
} from '@/features/analytics/views/analysis/analysisModel';
import { readAnalyticsPalette } from '@/features/analytics/components/chartTheme';
import {
  filterModelCostEfficiency,
  paginateModelCostEfficiency,
  sortModelCostEfficiency,
} from '@/features/analytics/views/analysis/modelCostEfficiency';
import { parseAnalyticsUrlState, serializeAnalyticsUrlState } from '@/features/analytics/query';
import type {
  ActivityBucket,
  AnalysisKeyModelMatrix,
  AnalysisLatency,
  AnalysisModel,
  AnalysisModelByTime,
  DimensionRow,
} from '@/types';

const tokenUsage = (total: number) => ({
  input: total,
  output: 0,
  reasoning: 0,
  cached: 0,
  cache_read: 0,
  cache_creation: 0,
  total,
  accounting_schema: 'v1',
  quality: 'exact' as const,
});

const tokenBucket = {
  start: '2026-09-01T00:00:00Z',
  end: '2026-09-01T01:00:00Z',
  requests: 9,
  succeeded: 8,
  failed: 1,
  input_tokens: 1_000,
  output_tokens: 450,
  cached_tokens: 300,
  cache_read_tokens: 200,
  cache_creation_tokens: 100,
  reasoning_tokens: 50,
  total_tokens: 1_450,
  known_cost_usd: '0.0145',
} satisfies ActivityBucket;

// Assertions below check English copy; pin the language so the file passes in isolation too.
beforeAll(async () => {
  await i18n.changeLanguage('en');
});

describe('analytics Analysis models', () => {
  test('builds true decade latency axes with labelled boundary ticks', () => {
    expect(buildLogAxis([95, 120, 1_100, 12_400])).toEqual({
      min: 10,
      max: 100_000,
      ticks: [10, 100, 1_000, 10_000, 100_000],
    });
  });

  test('renders an empty token chart without inventing a bucket', () => {
    const markup = renderToStaticMarkup(
      createElement(TokenUsageChart, {
        section: { meta: { partial: false }, buckets: [] },
        loading: false,
        error: '',
        onRetry: () => {},
        locale: i18n.resolvedLanguage,
      })
    );
    expect(markup).toContain('empty-state');
    expect(markup).not.toContain('time buckets of token usage');
  });

  test('constructs mutually exclusive token series with request and cost overlays', () => {
    expect(buildTokenSeries([tokenBucket])).toEqual([
      {
        start: tokenBucket.start,
        end: tokenBucket.end,
        categories: {
          input: 700,
          output: 400,
          cache_read: 200,
          cache_creation: 100,
          reasoning: 50,
          unclassified: 0,
        },
        reportedInput: 1_000,
        reportedOutput: 450,
        total: 1_450,
        requests: 9,
        knownCost: 0.0145,
      },
    ]);
  });

  test('aligns ranked model totals with their time buckets', () => {
    const model = {
      model: 'model-a',
      requests: 2,
      input_tokens: 90,
      output_tokens: 10,
      cached_tokens: 0,
      cache_read_tokens: 0,
      cache_creation_tokens: 0,
      reasoning_tokens: 0,
      total_tokens: 100,
      known_cost_usd: '0.001',
    } satisfies AnalysisModel;
    const section = {
      meta: { partial: false },
      models: [model, { ...model, model: 'model-b', total_tokens: 300 }],
      buckets: [
        { start: '2026-09-01T00:00:00Z', models: [{ ...model, total_tokens: 40 }] },
        {
          start: '2026-09-01T01:00:00Z',
          models: [
            { ...model, total_tokens: 60 },
            { ...model, model: 'model-b', total_tokens: 300 },
          ],
        },
      ],
    } satisfies AnalysisModelByTime;

    expect(buildTopModelSeries(section)).toMatchObject([
      { model: 'model-b', totalTokens: 300, share: 75, values: [0, 300] },
      { model: 'model-a', totalTokens: 100, share: 25, values: [40, 60] },
    ]);
    const markup = renderToStaticMarkup(
      createElement(TopModelsChart, {
        section,
        loading: false,
        error: '',
        onRetry: () => {},
        locale: 'en',
      })
    );
    // Chart, metric selector, and the active ranking row.
    expect((markup.match(/tabindex="0"/g) ?? []).length).toBe(3);
  });

  test('calculates token share and cost per million without rounding the source values', () => {
    const rows = [
      {
        value: 'model-a',
        proxy_requests: 3,
        upstream_attempts: 3,
        tokens: tokenUsage(300),
        known_cost_usd: '0.0006',
        unpriced_tokens: 0,
      },
      {
        value: 'model-b',
        proxy_requests: 1,
        upstream_attempts: 1,
        tokens: tokenUsage(100),
        known_cost_usd: '0.0004',
        unpriced_tokens: 0,
      },
    ] satisfies DimensionRow[];
    expect(buildDistributionRows(rows).map((row) => row.percent)).toEqual([75, 25]);

    const models = [
      {
        model: 'model-a',
        requests: 2,
        input_tokens: 750_000,
        output_tokens: 250_000,
        cached_tokens: 0,
        cache_read_tokens: 0,
        cache_creation_tokens: 0,
        reasoning_tokens: 0,
        total_tokens: 1_000_000,
        known_cost_usd: '2.125',
        unpriced_tokens: 0,
      },
    ] satisfies AnalysisModel[];
    expect(buildModelEfficiency(models)[0]?.costPerMillion).toBe(2.125);
  });

  test('keeps wholly unpriced models out of the cheapest efficiency rank', () => {
    const models = [
      {
        model: 'unpriced',
        requests: 1,
        input_tokens: 100,
        output_tokens: 0,
        cached_tokens: 0,
        cache_read_tokens: 0,
        cache_creation_tokens: 0,
        reasoning_tokens: 0,
        total_tokens: 100,
        known_cost_usd: '0',
        unpriced_tokens: 100,
      },
      {
        model: 'known',
        requests: 1,
        input_tokens: 100,
        output_tokens: 0,
        cached_tokens: 0,
        cache_read_tokens: 0,
        cache_creation_tokens: 0,
        reasoning_tokens: 0,
        total_tokens: 100,
        known_cost_usd: '0.001',
        unpriced_tokens: 0,
      },
    ] satisfies AnalysisModel[];

    const rows = buildModelEfficiency(models);
    expect(rows.find((row) => row.model === 'unpriced')).toMatchObject({
      costPerMillion: null,
      pricingStatus: 'unknown',
    });
    expect(sortModelCostEfficiency(rows, 'cost', 'asc').map((row) => row.model)).toEqual([
      'known',
      'unpriced',
    ]);

    const markup = renderToStaticMarkup(
      createElement(ModelEfficiency, {
        section: { meta: { partial: false }, buckets: [], models },
        loading: false,
        error: '',
        onRetry: () => {},
        locale: 'en',
      })
    );
    expect(markup).toContain('Price unknown');
  });

  test('does not let one unpriced model hide pricing for other models', () => {
    const models = [
      {
        model: 'unpriced',
        requests: 1,
        input_tokens: 100,
        output_tokens: 0,
        cached_tokens: 0,
        cache_read_tokens: 0,
        cache_creation_tokens: 0,
        reasoning_tokens: 0,
        total_tokens: 100,
        known_cost_usd: '0',
        unpriced_tokens: 100,
      },
      {
        model: 'known',
        requests: 1,
        input_tokens: 100,
        output_tokens: 0,
        cached_tokens: 0,
        cache_read_tokens: 0,
        cache_creation_tokens: 0,
        reasoning_tokens: 0,
        total_tokens: 100,
        known_cost_usd: '0.001',
        unpriced_tokens: 0,
      },
      {
        model: 'partial',
        requests: 1,
        input_tokens: 100,
        output_tokens: 0,
        cached_tokens: 0,
        cache_read_tokens: 0,
        cache_creation_tokens: 0,
        reasoning_tokens: 0,
        total_tokens: 200,
        known_cost_usd: '0.001',
        unpriced_tokens: 100,
      },
    ] satisfies AnalysisModel[];

    const rows = buildModelEfficiency(models);
    expect(rows.find((row) => row.model === 'known')).toMatchObject({
      costPerMillion: 10,
      pricingStatus: 'complete',
    });
    expect(rows.find((row) => row.model === 'unpriced')).toMatchObject({
      costPerMillion: null,
      pricingStatus: 'unknown',
    });
    expect(rows.find((row) => row.model === 'partial')).toMatchObject({
      costPerMillion: null,
      pricingStatus: 'partial',
    });
    expect(filterModelCostEfficiency(rows, '').map((row) => row.model)).toEqual([
      'known',
      'partial',
      'unpriced',
    ]);
  });

  test('derives the unclassified remainder from the authoritative total', () => {
    const sparseBucket = {
      ...tokenBucket,
      input_tokens: 0,
      output_tokens: 0,
      cached_tokens: 0,
      cache_read_tokens: 0,
      cache_creation_tokens: 0,
      reasoning_tokens: 0,
      total_tokens: 100,
    };
    const [point] = buildTokenSeries([sparseBucket]);

    expect(deriveUnclassifiedTokens(100, 0, 0)).toBe(100);
    expect(point.categories.unclassified).toBe(100);
    expect(Object.values(point.categories).reduce((sum, value) => sum + value, 0)).toBe(100);
  });

  test('filters, sorts, and paginates model cost rows without mutating source data', () => {
    const models = Array.from({ length: 11 }, (_, index) => ({
      model: index === 0 ? 'Claude-3' : `model-${index}`,
      requests: index + 1,
      input_tokens: 0,
      output_tokens: 0,
      cached_tokens: 0,
      cache_read_tokens: 0,
      cache_creation_tokens: 0,
      reasoning_tokens: 0,
      total_tokens: (index + 1) * 1_000_000,
      known_cost_usd: String(11 - index),
      unpriced_tokens: 0,
    })) satisfies AnalysisModel[];
    const costs = models.map((model, index) => ({
      model: model.model,
      uncached_input_usd: String(index + 1),
      cache_read_usd: String(index + 1),
      cache_creation_usd: String(index + 1),
      output_usd: String(index + 1),
      total_usd: String(index + 1),
    }));
    const rows = buildModelEfficiency(models, costs);
    const filtered = filterModelCostEfficiency(rows, 'CLAUDE');

    expect(filtered.map((row) => row.model)).toEqual(['Claude-3']);
    expect(sortModelCostEfficiency(rows, 'cost', 'asc')[0]?.model).toBe('model-10');
    expect(sortModelCostEfficiency(rows, 'requests', 'desc')[0]?.requests).toBe(11);
    expect(sortModelCostEfficiency(rows, 'input', 'desc')[0]?.model).toBe('model-10');
    expect(sortModelCostEfficiency(rows, 'output', 'desc')[0]?.model).toBe('model-10');
    expect(sortModelCostEfficiency(rows, 'cache_read', 'desc')[0]?.model).toBe('model-10');
    expect(sortModelCostEfficiency(rows, 'cache_hit', 'desc')[0]?.cacheHitRate).toBeNull();
    expect(sortModelCostEfficiency(rows, 'total_cost', 'desc')[0]?.model).toBe('model-10');
    expect(sortModelCostEfficiency(rows, 'tokens', 'desc')[0]?.total_tokens).toBe(11_000_000);
    expect(sortModelCostEfficiency(rows, 'model', 'asc')[0]?.model).toBe('Claude-3');

    const page = paginateModelCostEfficiency(rows, 2);
    expect(page).toMatchObject({ currentPage: 2, totalPages: 2 });
    expect(page.pageItems).toHaveLength(1);
    expect(rows).toHaveLength(11);

    const markup = renderToStaticMarkup(
      createElement(ModelEfficiency, {
        section: { meta: { partial: false }, buckets: [], models },
        loading: false,
        error: '',
        onRetry: () => {},
        locale: 'en',
      })
    );
    const body = markup.match(/<tbody[\s\S]*?<\/tbody>/)?.[0] ?? '';
    expect(body.match(/<tr/g)).toHaveLength(10);
    expect(markup).toContain('Page 1 of 2');
  });

  test('separates unsupported latency from usable partial samples', () => {
    const base = {
      meta: { partial: true },
      samples: [],
      p95_ttft_ms: null,
      p95_latency_ms: null,
      max_ttft_ms: null,
      max_latency_ms: null,
      sample_count: 0,
      sampled: false,
    } satisfies AnalysisLatency;
    expect(
      resolveLatencyPresentation({
        ...base,
        unsupported_reason: 'latency diagnostics support ranges up to 30 days',
      })
    ).toMatchObject({ state: 'unsupported', partial: true });

    expect(
      resolveLatencyPresentation({
        ...base,
        samples: [
          {
            requested_at: '2026-09-01T00:00:00Z',
            ttft_ms: 120,
            latency_ms: 900,
            model: 'model-a',
            succeeded: true,
          },
          {
            requested_at: '2026-09-01T00:01:00Z',
            ttft_ms: null,
            latency_ms: 500,
            model: 'model-b',
            succeeded: true,
          },
        ],
      })
    ).toMatchObject({ state: 'ready', partial: true, samples: [{ ttft_ms: 120 }] });
  });

  test('maps sparse heatmap cells onto the declared key and model matrix', () => {
    const matrix = {
      meta: { partial: false },
      keys: ['key-a', 'key-b'],
      models: ['model-a', 'model-b'],
      cells: [
        {
          key_id: 'key-b',
          model: 'model-a',
          requests: 2,
          input_tokens: 80,
          output_tokens: 20,
          cached_tokens: 0,
          cache_read_tokens: 0,
          cache_creation_tokens: 0,
          reasoning_tokens: 0,
          total_tokens: 100,
          known_cost_usd: '0.001',
        },
      ],
    } satisfies AnalysisKeyModelMatrix;

    const mapped = buildHeatmapMatrix(matrix);
    expect(mapped.rows).toHaveLength(2);
    expect(mapped.rows[0]?.cells.map((cell) => cell.value)).toEqual([null, null]);
    expect(mapped.rows[1]?.cells[0]?.value?.total_tokens).toBe(100);
    expect(mapped.rows[1]?.cells[1]?.value).toBeNull();
    expect(mapped.maxTokens).toBe(100);
    expect(selectHeatmapModels(mapped, 1)).toEqual({
      models: ['model-a'],
      totalModels: 1,
    });
  });

  test('shows zero for empty heatmap intersections but keeps requested gaps unavailable', () => {
    const cell = {
      key_id: 'key-a',
      model: 'model-a',
      requests: 2,
      input_tokens: 10,
      output_tokens: 5,
      cached_tokens: 0,
      cache_read_tokens: 0,
      cache_creation_tokens: 0,
      reasoning_tokens: 0,
      total_tokens: 15,
      known_cost_usd: '0',
      generation_time_ms: null,
    } satisfies NonNullable<AnalysisKeyModelMatrix['cells']>[number];

    expect(heatmapCellMetricValue(null, 'tokens')).toBe(0);
    expect(heatmapCellMetricValue(null, 'cost')).toBe(0);
    expect(heatmapCellMetricValue(null, 'generation')).toBe(0);
    expect(heatmapCellMetricValue({ ...cell, requests: 0 }, 'generation')).toBe(0);
    expect(heatmapCellMetricValue(cell, 'generation')).toBeNull();
    expect(heatmapCellMetricValue(cell, 'cost')).toBe(0);
    expect(heatmapCellMetricValue({ ...cell, known_cost_usd: '0.25' }, 'cost')).toBe(0.25);
  });

  test('renders latency as one chart stop with a separate sample browser', () => {
    const section = {
      meta: { partial: false },
      samples: [
        {
          requested_at: '2026-09-01T00:00:00Z',
          ttft_ms: 100,
          latency_ms: 1_000,
          model: 'model-a',
          succeeded: true,
        },
        {
          requested_at: '2026-09-01T00:01:00Z',
          ttft_ms: 1_000,
          latency_ms: 10_000,
          model: 'model-b',
          succeeded: false,
        },
      ],
      p95_ttft_ms: 1_000,
      p95_latency_ms: 10_000,
      max_ttft_ms: 1_000,
      max_latency_ms: 10_000,
      sample_count: 2,
      sampled: false,
    } satisfies AnalysisLatency;
    const markup = renderToStaticMarkup(
      createElement(LatencyDiagnostics, {
        section,
        loading: false,
        error: '',
        onRetry: () => {},
        locale: 'en',
      })
    );

    expect(markup).toContain('TTFT 100 ms');
    expect(markup).toContain('>1 sec<');
    expect(markup).toContain('Browse samples');
    // Six metric tiles expose their definitions, two ECharts hosts expose their summaries, and
    // the selected mode button owns the selector's single tab stop.
    expect((markup.match(/<span tabindex="0" title="/g) ?? []).length).toBe(6);
    expect((markup.match(/role="img"/g) ?? []).length).toBe(2);
    expect((markup.match(/aria-pressed="true"/g) ?? []).length).toBe(1);
    expect((markup.match(/tabindex="0"/g) ?? []).length).toBe(9);
    const ariaLabels = [...markup.matchAll(/aria-label="([^"]+)"/g)].map((match) => match[1]);
    expect(Math.max(...ariaLabels.map((label) => label.length))).toBeLessThan(200);
  });

  test('renders every analysis card without a hand-rolled SVG chart', () => {
    const markup = [
      renderToStaticMarkup(
        createElement(TokenUsageChart, {
          section: { meta: { partial: false }, buckets: [tokenBucket] },
          loading: false,
          error: '',
          onRetry: () => {},
          locale: 'en',
        })
      ),
      renderToStaticMarkup(
        createElement(CostBreakdown, {
          section: {
            meta: { partial: false },
            uncached_input_usd: '1',
            cache_read_usd: '2',
            cache_creation_usd: '3',
            output_usd: '4',
            blended_usd_per_million: '5',
          },
          loading: false,
          error: '',
          onRetry: () => {},
          locale: 'en',
        })
      ),
      renderToStaticMarkup(
        createElement(KeyModelHeatmap, {
          section: {
            meta: { partial: false },
            keys: ['key-a'],
            models: ['model-a'],
            cells: [
              {
                key_id: 'key-a',
                model: 'model-a',
                requests: 1,
                input_tokens: 10,
                output_tokens: 0,
                cached_tokens: 0,
                cache_read_tokens: 0,
                cache_creation_tokens: 0,
                reasoning_tokens: 0,
                total_tokens: 10,
                known_cost_usd: '0',
              },
            ],
          },
          loading: false,
          error: '',
          onRetry: () => {},
          locale: 'en',
        })
      ),
    ].join('');
    // R6-4: the hand-rolled chart paths are gone; ECharts paints into an empty host after mount.
    expect(markup).not.toContain('<svg');
    expect(markup).not.toContain('<circle');
    expect(markup).not.toContain('<rect');
  });

  test('includes credit cost in the mixed cost breakdown', () => {
    const markup = renderToStaticMarkup(
      createElement(CostBreakdown, {
        section: {
          meta: { partial: false },
          uncached_input_usd: '1',
          output_usd: '2',
          cache_read_usd: '3',
          cache_creation_usd: '4',
          credit_based_usd: '5',
          blended_usd_per_million: '0',
        },
        loading: false,
        error: '',
        onRetry: () => {},
        locale: 'en',
      })
    );
    expect(markup).not.toContain('Credit-based');
    expect(markup).toContain('15 USD');
    expect(markup).toContain('4 pricing categories');
    expect(markup).toContain('Partial data');
    expect(markup).toContain('6.7%');
    expect(markup).toContain('26.7%');
  });

  test('renders honest model cost components for mixed, credit-only, and token-only costs', () => {
    const names = ['mixed', 'credit-only', 'token-only'];
    const models = names.map((model) => ({
      model,
      requests: 1,
      input_tokens: 1_000_000,
      output_tokens: 0,
      cached_tokens: 0,
      cache_read_tokens: 0,
      cache_creation_tokens: 0,
      reasoning_tokens: 0,
      total_tokens: 1_000_000,
      known_cost_usd: model === 'mixed' ? '10' : '5',
      unpriced_tokens: 0,
    }));
    const costs = names.map((model) => ({
      model,
      uncached_input_usd: model === 'credit-only' ? '0' : '5',
      output_usd: '0',
      cache_read_usd: '0',
      cache_creation_usd: '0',
      credit_based_usd: model === 'token-only' ? '0' : '5',
      total_usd: model === 'mixed' ? '10' : '5',
    }));
    const markup = renderToStaticMarkup(
      createElement(ModelEfficiency, {
        section: { meta: { partial: false }, buckets: [], models },
        costs,
        loading: false,
        error: '',
        onRetry: () => {},
        locale: 'en',
      })
    );
    const rows = markup.match(/<tr[^>]*>[\s\S]*?<\/tr>/g) ?? [];
    const row = (name: string) => rows.find((item) => item.includes(`title="${name}"`)) ?? '';
    expect(markup).not.toContain('Credit-based');
    expect(markup).toContain('Partial data');
    expect(row('mixed')).toContain('50.0%');
    expect(row('mixed')).toContain('$10.00');
    expect(row('credit-only').match(/—/g)).toHaveLength(3);
    expect(markup).toContain('Cache hit');
    expect(markup.match(/<thead[\s\S]*?<\/thead>/)?.[0]).not.toContain('Cache write');
    expect(row('credit-only')).toContain('0.0%');
    expect(row('credit-only')).toContain('$5.00');
    expect(row('token-only')).toContain('100.0%');
    expect(
      buildModelEfficiency(models, costs).find((item) => item.model === 'mixed')?.costPerMillion
    ).toBe(10);

    const tokenOnly = renderToStaticMarkup(
      createElement(ModelEfficiency, {
        section: { meta: { partial: false }, buckets: [], models: [models[2]] },
        costs: [costs[2]],
        loading: false,
        error: '',
        onRetry: () => {},
        locale: 'en',
      })
    );
    expect(tokenOnly).not.toContain('Partial data');
  });

  test('round-trips the distribution dimension through the hash query', () => {
    const state = parseAnalyticsUrlState('?range=last_n_days&n=7&time_zone=UTC&distribution=model');
    expect(state.distribution).toBe('model');
    expect(serializeAnalyticsUrlState(state)).toContain('distribution=model');
    expect(parseAnalyticsUrlState(serializeAnalyticsUrlState(state)).distribution).toBe('model');
    expect(parseAnalyticsUrlState('?distribution=nonsense').distribution).toBe('key');
  });

  test('caps the browsable sample list at the slowest N and reports the total', () => {
    const samples = Array.from({ length: 120 }, (_, index) => ({
      requested_at: `2026-09-01T00:${String(index % 60).padStart(2, '0')}:00Z`,
      ttft_ms: 100,
      latency_ms: index,
      model: `model-${index}`,
      succeeded: true,
    }));

    const capped = slowestLatencySamples(samples);
    expect(capped.total).toBe(120);
    expect(capped.shown).toBe(LATENCY_SAMPLE_BROWSE_LIMIT);
    expect(capped.rows).toHaveLength(LATENCY_SAMPLE_BROWSE_LIMIT);
    expect(capped.rows[0].latency_ms).toBe(119);
    expect(capped.rows.at(-1)?.latency_ms).toBe(95);

    const small = slowestLatencySamples(samples.slice(0, 3));
    expect(small).toMatchObject({ shown: 3, total: 3 });

    const section = {
      meta: { partial: false },
      samples,
      p95_ttft_ms: 100,
      p95_latency_ms: 110,
      max_ttft_ms: 100,
      max_latency_ms: 119,
      sample_count: samples.length,
      sampled: false,
    } satisfies AnalysisLatency;
    const markup = renderToStaticMarkup(
      createElement(LatencyDiagnostics, {
        section,
        loading: false,
        error: '',
        onRetry: () => {},
        locale: 'en',
      })
    );

    expect((markup.match(/<li>/g) ?? []).length).toBe(LATENCY_SAMPLE_BROWSE_LIMIT);
    expect(markup).toContain('Showing the 25 slowest of 120 samples.');
    // Six metric tiles expose their definitions, two ECharts hosts expose their summaries, and
    // the selected mode button owns the selector's single tab stop.
    expect((markup.match(/<span tabindex="0" title="/g) ?? []).length).toBe(6);
    expect((markup.match(/role="img"/g) ?? []).length).toBe(2);
    expect((markup.match(/aria-pressed="true"/g) ?? []).length).toBe(1);
    expect((markup.match(/tabindex="0"/g) ?? []).length).toBe(9);
  });

  test('keeps exact values visible for compact and currency output', () => {
    const costMarkup = renderToStaticMarkup(
      createElement(CostBreakdown, {
        section: {
          meta: { partial: false },
          uncached_input_usd: '1.123456789',
          cache_read_usd: '2.234567891',
          cache_creation_usd: '3.345678912',
          output_usd: '4.456789123',
          blended_usd_per_million: '5.567891234',
        },
        loading: false,
        error: '',
        onRetry: () => {},
        locale: 'en',
      })
    );
    expect(costMarkup).toContain('title="1.123456789 USD"');
    expect(costMarkup).toContain('%</dd>');

    const models = {
      meta: { partial: false },
      buckets: [],
      models: [
        {
          model: 'model-a',
          requests: 2,
          input_tokens: 900_000,
          output_tokens: 100_000,
          cached_tokens: 0,
          cache_read_tokens: 0,
          cache_creation_tokens: 0,
          reasoning_tokens: 0,
          total_tokens: 1_000_000,
          known_cost_usd: '2.125',
        },
      ],
    } satisfies AnalysisModelByTime;
    const efficiencyMarkup = renderToStaticMarkup(
      createElement(ModelEfficiency, {
        section: models,
        loading: false,
        error: '',
        onRetry: () => {},
        locale: 'en',
      })
    );
    expect(efficiencyMarkup).toContain('title="1,000,000"');
  });

  test('renders the key model matrix as a single-stop roving grid', () => {
    const matrix = {
      meta: { partial: false },
      keys: ['key-a'],
      models: ['model-a', 'model-b'],
      cells: [
        {
          key_id: 'key-a',
          model: 'model-a',
          requests: 1,
          input_tokens: 10,
          output_tokens: 0,
          cached_tokens: 0,
          cache_read_tokens: 0,
          cache_creation_tokens: 0,
          reasoning_tokens: 0,
          total_tokens: 10,
          known_cost_usd: '0',
        },
        {
          key_id: 'key-a',
          model: 'model-b',
          requests: 1,
          input_tokens: 20,
          output_tokens: 0,
          cached_tokens: 0,
          cache_read_tokens: 0,
          cache_creation_tokens: 0,
          reasoning_tokens: 0,
          total_tokens: 20,
          known_cost_usd: '0',
        },
      ],
    } satisfies AnalysisKeyModelMatrix;
    const markup = renderToStaticMarkup(
      createElement(KeyModelHeatmap, {
        section: matrix,
        loading: false,
        error: '',
        onRetry: () => {},
        locale: 'en',
      })
    );
    // R6-4: one ECharts image with one tab stop, not 2 keys x 2 models of roving gridcells.
    expect(markup).toContain('role="img"');
    expect(markup).not.toContain('role="gridcell"');
    expect((markup.match(/tabindex="0"/g) ?? []).length).toBe(2);
    expect((markup.match(/tabindex="-1"/g) ?? []).length).toBe(2);
    expect(markup).toContain('aria-label="1 API keys across 2 models by token volume"');
  });
});

type Series = {
  name?: string;
  type: string;
  stack?: string;
  yAxisIndex?: number;
  itemStyle?: { color?: string; opacity?: number; borderColor?: string; borderWidth?: number };
  lineStyle?: { color?: string; type?: unknown; opacity?: number };
  areaStyle?: { color?: string; opacity?: number };
  connectNulls?: boolean;
  smooth?: boolean;
  data: unknown[];
  markLine?: { data: Array<{ name: string; xAxis?: number; yAxis?: number }> };
  label?: { show?: boolean };
};
type Axis = { type: string; min?: number; max?: number; data?: string[]; axisLabel?: unknown };
type Option = {
  series: Series[];
  xAxis: Axis | Axis[];
  yAxis: Axis | Axis[];
  grid: Record<string, number | boolean>;
  tooltip: { trigger: string; axisPointer?: unknown; formatter: (input: unknown) => string };
  visualMap?: { min: number; max: number; inRange: { color: string[] } };
};

// The builders take a resolved palette, so a stub with distinguishable values is enough to assert
// that each series reads the slot it is supposed to.
const PALETTE = readAnalyticsPalette({
  getPropertyValue: (name: string) =>
    name === '--viz-neutral-1'
      ? '#c3d1e2'
      : name === '--viz-neutral-2'
        ? '#9ab0cd'
        : name === '--viz-neutral-3'
          ? '#6f8db4'
          : name === '--viz-neutral-4'
            ? '#4a6b96'
            : name === '--viz-neutral-5'
              ? '#2b4870'
              : name.startsWith('--viz-cat-other')
                ? '#8e867f'
                : name.startsWith('--viz-cat-')
                  ? `#cat${name.slice(10).padStart(3, '0')}`
                  : name === '--viz-line-cost'
                    ? '#b10e3a'
                    : name === '--viz-success'
                      ? '#10b981'
                      : name === '--viz-failure'
                        ? '#c65746'
                        : name === '--text-secondary'
                          ? '#6d6760'
                          : '#000000',
});

const identity = (value: number | string) => String(value);
const points = buildTokenSeries([
  {
    start: '2026-09-01T00:00:00Z',
    end: '2026-09-01T01:00:00Z',
    requests: 9,
    succeeded: 9,
    failed: 0,
    input_tokens: 1_000,
    output_tokens: 450,
    cached_tokens: 0,
    cache_read_tokens: 200,
    cache_creation_tokens: 100,
    reasoning_tokens: 50,
    total_tokens: 1_450,
    known_cost_usd: '0.5',
  },
]);

describe('analysis ECharts options', () => {
  test('stacks token categories in palette order under two overlay lines', () => {
    const option = tokenUsageOption({
      points,
      categories: TOKEN_CATEGORY_KEYS.map((key) => ({ key, label: key })),
      palette: PALETTE,
      requestsLabel: 'Proxy requests',
      costLabel: 'Known cost',
      totalLabel: 'Total',
      formatBucket: identity,
      formatTokens: identity,
      formatCount: identity,
      formatCost: identity,
    }) as unknown as Option;

    expect(option.series).toHaveLength(TOKEN_CATEGORY_KEYS.length + 2);
    for (const series of option.series.slice(0, TOKEN_CATEGORY_KEYS.length)) {
      expect(series.itemStyle).toMatchObject({ borderColor: PALETTE.card, borderWidth: 1 });
    }
    expect(option.series.slice(0, TOKEN_CATEGORY_KEYS.length).map((series) => series.type)).toEqual(
      Array(TOKEN_CATEGORY_KEYS.length).fill('bar')
    );
    expect(
      option.series
        .slice(0, TOKEN_CATEGORY_KEYS.length)
        .every((series) => series.stack === 'tokens')
    ).toBe(true);
    // Stack order is array order, never modulo: category N takes categorical slot N.
    expect(
      option.series.slice(0, TOKEN_CATEGORY_KEYS.length).map((series) => series.itemStyle?.color)
    ).toEqual(['#cat001', '#cat002', '#cat003', '#cat004', '#cat005', '#cat006']);
    const [requests, cost] = option.series.slice(TOKEN_CATEGORY_KEYS.length);
    expect(requests.type).toBe('line');
    // The request line is achromatic and dashed so it never competes with a category hue.
    expect(requests.lineStyle?.color).toBe('#6d6760');
    expect(requests.lineStyle?.type).toEqual([6, 5]);
    expect(cost.lineStyle?.color).toBe('#b10e3a');
    // Cost is dollars against millions of tokens, so it owns the right-hand axis.
    expect(cost.yAxisIndex).toBe(1);
    expect(option.tooltip.trigger).toBe('axis');
    expect(option.tooltip.axisPointer).toEqual({ type: 'line', snap: true });
  });

  test('draws no legend over the plot and switches off series hidden in the HTML legend', () => {
    const option = tokenUsageOption({
      points,
      categories: TOKEN_CATEGORY_KEYS.map((key) => ({ key, label: key })),
      palette: PALETTE,
      requestsLabel: 'Proxy requests',
      costLabel: 'Known cost',
      totalLabel: 'Total',
      formatBucket: identity,
      formatTokens: identity,
      formatCount: identity,
      formatCost: identity,
      hiddenSeries: new Set(['input', 'Known cost']),
    }) as unknown as Option & { legend: { show: boolean; selected: Record<string, boolean> } };

    // A wrapping ECharts legend covered the plot on phones; the card renders it in flow instead.
    expect(option.legend.show).toBe(false);
    expect(option.grid.top).toBe(24); // Reserved for timeline handles.
    expect(option.legend.selected).toEqual({
      ...Object.fromEntries(TOKEN_CATEGORY_KEYS.map((key) => [key, key !== 'input'])),
      'Proxy requests': true,
      'Known cost': false,
    });
  });

  test('totals only the stacked bands, not the overlay lines', () => {
    const option = tokenUsageOption({
      points,
      categories: TOKEN_CATEGORY_KEYS.map((key) => ({ key, label: key })),
      palette: PALETTE,
      requestsLabel: 'Proxy requests',
      costLabel: 'Known cost',
      totalLabel: 'Total',
      formatBucket: identity,
      formatTokens: identity,
      formatCount: identity,
      formatCost: identity,
    }) as unknown as Option;
    const html = option.tooltip.formatter([
      { seriesIndex: 0, seriesName: 'input', axisValueLabel: 'Sep 1', value: 700, marker: '' },
      { seriesIndex: 1, seriesName: 'output', axisValueLabel: 'Sep 1', value: 400, marker: '' },
      {
        seriesIndex: TOKEN_CATEGORY_KEYS.length,
        seriesName: 'Proxy requests',
        axisValueLabel: 'Sep 1',
        value: 9,
      },
      {
        seriesIndex: TOKEN_CATEGORY_KEYS.length + 1,
        seriesName: 'Known cost',
        axisValueLabel: 'Sep 1',
        value: 0.5,
      },
    ]);
    expect(html).toContain('data-tt-total="true"');
    // 700 + 400 — the 9 requests and $0.50 are in different units and must not be summed in.
    expect(html).toContain('>1100<');
  });

  test('keeps each Top Models colour when the metric reorders the ranking', () => {
    const entry = (name: string, tokens: number, cost: string) => ({
      model: name,
      requests: 1,
      input_tokens: tokens,
      output_tokens: 0,
      cached_tokens: 0,
      cache_read_tokens: 0,
      cache_creation_tokens: 0,
      reasoning_tokens: 0,
      total_tokens: tokens,
      known_cost_usd: cost,
    });
    // Token order is a, b, c; cost order is the reverse.
    const section = {
      meta: { partial: false },
      models: [entry('model-a', 300, '1'), entry('model-b', 200, '2'), entry('model-c', 100, '3')],
      buckets: [],
    } satisfies AnalysisModelByTime;
    const byTokens = buildTopModelSeries(section, 'tokens');
    const byCost = buildTopModelSeries(section, 'cost');
    expect(byCost.map((item) => item.model)).toEqual(['model-c', 'model-b', 'model-a']);
    const colors = (ranked: typeof byTokens) =>
      Object.fromEntries(
        ranked.map((item) => [item.model, topModelColor(PALETTE, item.colorIndex)])
      );
    expect(colors(byCost)).toEqual(colors(byTokens));
    expect(new Set(Object.values(colors(byTokens))).size).toBe(3);
  });

  test('ranks Top Models onto the palette slots after the token categories', () => {
    const ranked = buildTopModelSeries({
      meta: { partial: false },
      models: Array.from({ length: 8 }, (_, index) => ({
        model: `model-${index}`,
        requests: 1,
        input_tokens: 0,
        output_tokens: 0,
        cached_tokens: 0,
        cache_read_tokens: 0,
        cache_creation_tokens: 0,
        reasoning_tokens: 0,
        total_tokens: 100 - index,
        known_cost_usd: '0',
      })),
      buckets: [],
    });
    const option = topModelsOption({
      ranked,
      buckets: ['2026-09-01T00:00:00Z'],
      metric: 'tokens',
      palette: PALETTE,
      otherLabel: 'Other models',
      totalLabel: 'Total',
      highlighted: 'model-0',
      formatBucket: identity,
      formatValue: identity,
    }) as unknown as Option;

    // Six ranks plus the folded "Other" band, which takes the achromatic slot.
    expect(option.series).toHaveLength(7);
    expect(
      option.series.every((series) => series.type === 'line' && series.stack === 'models')
    ).toBe(true);
    for (const series of option.series) {
      expect(series.areaStyle?.color).toBe(series.itemStyle?.color);
    }
    expect(option.series[0].itemStyle?.color).toBe(PALETTE.categorical[5]);
    expect(option.series.at(-1)?.name).toBe('Other models');
    expect(option.series.at(-1)?.itemStyle?.color).toBe('#8e867f');
    expect(topModelColor(PALETTE, 0, true)).toBe('#8e867f');
    // The ranking's hover dims every other band rather than hiding it.
    expect(option.series[0].itemStyle?.opacity).toBe(1);
    expect(option.series[1].itemStyle?.opacity).toBe(0.18);
    expect(option.series[0].areaStyle?.opacity).toBe(1);
    expect(option.series[1].areaStyle?.opacity).toBe(0.18);
    expect(option.series[1].lineStyle?.opacity).toBe(0.18);
  });

  test.each(['tokens', 'cost'] as const)(
    'normalizes Top Models %s areas per bucket and preserves tooltip amounts',
    (metric) => {
      const ranked = ['model-a', 'model-b', 'other'].map((model, index) => ({
        model,
        totalTokens: 0,
        totalCost: 0,
        generationTimeMS: 0,
        generationSampleCount: 0,
        metricValue: 0,
        share: 0,
        colorIndex: index,
        other: index === 2,
        values: [
          [60, 2, 0],
          [30, 6, 0],
          [10, 2, 0],
        ][index],
      }));
      const option = topModelsOption({
        ranked,
        buckets: ['first', 'second', 'empty'],
        metric,
        palette: PALETTE,
        otherLabel: 'Other models',
        totalLabel: 'Total',
        formatBucket: identity,
        formatValue: (value) => `${value} ${metric}`,
      }) as unknown as Option;

      expect(option.yAxis).toMatchObject({ min: 0, max: 100, interval: 25 });
      expect(option.xAxis).toMatchObject({ boundaryGap: false });
      expect(option.series.every((series) => series.smooth === false)).toBe(true);
      expect(option.series.map((series) => series.data)).toEqual([
        [
          { value: 60, rawValue: 60 },
          { value: 20, rawValue: 2 },
          { value: 0, rawValue: 0 },
        ],
        [
          { value: 30, rawValue: 30 },
          { value: 60, rawValue: 6 },
          { value: 0, rawValue: 0 },
        ],
        [
          { value: 10, rawValue: 10 },
          { value: 20, rawValue: 2 },
          { value: 0, rawValue: 0 },
        ],
      ]);
      const html = option.tooltip.formatter(
        option.series.map((series) => ({
          seriesName: series.name,
          axisValue: 'second',
          value: 0,
          data: series.data[1],
        }))
      );
      expect(html).toContain(`>2 ${metric}<`);
      expect(html).toContain(`>6 ${metric}<`);
      expect(html).toContain('Other models');
      expect(html).toContain('data-tt-total="true"');
      expect(html).toContain(`>10 ${metric}<`);
      expect(html).not.toContain(`>100 ${metric}<`);
    }
  );

  test('switches Top Models between cost and observed generation time', () => {
    const model = {
      requests: 1,
      input_tokens: 0,
      output_tokens: 0,
      cached_tokens: 0,
      cache_read_tokens: 0,
      cache_creation_tokens: 0,
      reasoning_tokens: 0,
    };
    const section = {
      meta: { partial: false },
      models: [
        {
          ...model,
          model: 'model-a',
          total_tokens: 100,
          known_cost_usd: '1',
          generation_time_ms: 1_000,
          generation_sample_count: 2,
        },
        {
          ...model,
          model: 'model-b',
          total_tokens: 300,
          known_cost_usd: '3',
          generation_time_ms: 3_000,
          generation_sample_count: 3,
        },
      ],
      buckets: [
        {
          start: '2026-09-01T00:00:00Z',
          models: [
            {
              ...model,
              model: 'model-a',
              total_tokens: 40,
              known_cost_usd: '0.4',
              generation_time_ms: 400,
              generation_sample_count: 1,
            },
            {
              ...model,
              model: 'model-b',
              total_tokens: 120,
              known_cost_usd: '1.2',
              generation_time_ms: 900,
              generation_sample_count: 1,
            },
          ],
        },
        {
          start: '2026-09-01T01:00:00Z',
          models: [
            {
              ...model,
              model: 'model-a',
              total_tokens: 60,
              known_cost_usd: '0.6',
              generation_time_ms: 600,
              generation_sample_count: 1,
            },
            {
              ...model,
              model: 'model-b',
              total_tokens: 180,
              known_cost_usd: '1.8',
              generation_time_ms: 2_100,
              generation_sample_count: 2,
            },
          ],
        },
      ],
    } satisfies AnalysisModelByTime;

    expect(buildTopModelSeries(section, 'cost')).toMatchObject([
      { model: 'model-b', metricValue: 3, values: [1.2, 1.8], share: 75 },
      { model: 'model-a', metricValue: 1, values: [0.4, 0.6], share: 25 },
    ]);

    const ranked = buildTopModelSeries(section, 'generation');
    expect(ranked).toMatchObject([
      {
        model: 'model-b',
        metricValue: 1_000,
        generationSampleCount: 3,
        values: [900, 1_050],
      },
      {
        model: 'model-a',
        metricValue: 500,
        generationSampleCount: 2,
        values: [400, 600],
      },
    ]);
    const option = topModelsOption({
      ranked: ranked.map((model) => ({ ...model, values: [...model.values, null] })),
      buckets: ['2026-09-01T00:00:00Z', '2026-09-01T01:00:00Z', '2026-09-01T02:00:00Z'],
      metric: 'generation',
      palette: PALETTE,
      otherLabel: 'Other models',
      totalLabel: 'Total',
      formatBucket: identity,
      formatValue: identity,
    }) as unknown as Option;
    // Output windows share one duration axis without summing per-bucket averages.
    expect(option.series.every((series) => series.type === 'line')).toBe(true);
    expect(option.series.every((series) => series.smooth === false)).toBe(true);
    expect(option.series.every((series) => series.stack === undefined)).toBe(true);
    expect(option.series.every((series) => series.areaStyle === undefined)).toBe(true);
    expect(option.series.map((series) => series.data)).toEqual([
      [900, 1_050, null],
      [400, 600, null],
    ]);
    expect(option.series.every((series) => series.connectNulls === false)).toBe(true);
    expect(
      option.tooltip.formatter([
        { seriesName: 'model-b', value: 900 },
        { seriesName: 'model-a', value: null },
      ])
    ).not.toContain('data-tt-total');
  });

  test('puts latency on decade log axes with labelled p95 markLines', () => {
    const option = latencyOption({
      samples: [
        {
          requested_at: '2026-09-01T00:00:00Z',
          ttft_ms: 120,
          latency_ms: 900,
          model: 'model-a',
          succeeded: true,
        },
        {
          requested_at: '2026-09-01T00:01:00Z',
          ttft_ms: 0,
          latency_ms: 12_400,
          model: 'model-b',
          succeeded: false,
        },
      ],
      p95Ttft: 1_100,
      p95Latency: 12_000,
      palette: PALETTE,
      succeededLabel: 'Succeeded',
      failedLabel: 'Failures',
      ttftLabel: 'TTFT',
      latencyLabel: 'Latency',
      p95TtftLabel: 'p95 TTFT',
      p95LatencyLabel: 'p95 latency',
      formatDuration: (value) => `${value}ms`,
      formatTimestamp: identity,
    }) as unknown as Option;

    const x = option.xAxis as Axis;
    const y = option.yAxis as Axis;
    expect(x.type).toBe('log');
    expect(y.type).toBe('log');
    expect([x.min, x.max]).toEqual([100, 10_000]);
    expect([y.min, y.max]).toEqual([100, 100_000]);
    // Success and failure are separate series so the legend can name both colours.
    expect(option.series.map((series) => series.itemStyle?.color)).toEqual(['#10b981', '#c65746']);
    expect(option.series[0].data).toHaveLength(1);
    expect(option.series[1].data).toHaveLength(1);
    // A log axis cannot plot 0; the sample lands on the decade floor instead of vanishing.
    expect((option.series[1].data[0] as number[])[0]).toBe(100);
    expect(option.series[0].markLine?.data).toMatchObject([
      // Past the log midpoint of 100..10000, so the label grows left, into the plot.
      { name: 'p95 TTFT 1100ms', xAxis: 1_100, label: { align: 'right' } },
      { name: 'p95 latency 12000ms', yAxis: 12_000 },
    ]);
    expect(option.tooltip.trigger).toBe('item');
    expect(option.tooltip.formatter([{ value: [120, 900, 'model-a', 'ts'] }])).toContain('900ms');
  });

  test('grows the TTFT marker label into the plot when the marker sits at the axis floor', () => {
    const option = latencyOption({
      samples: [
        {
          requested_at: '2026-09-01T00:00:00Z',
          ttft_ms: 1,
          latency_ms: 2,
          model: 'model-a',
          succeeded: true,
        },
        {
          requested_at: '2026-09-01T00:01:00Z',
          ttft_ms: 8,
          latency_ms: 9,
          model: 'model-b',
          succeeded: true,
        },
      ],
      p95Ttft: 1,
      p95Latency: 2,
      palette: PALETTE,
      succeededLabel: 'Succeeded',
      failedLabel: 'Failures',
      ttftLabel: 'TTFT',
      latencyLabel: 'Latency',
      p95TtftLabel: 'p95 TTFT',
      p95LatencyLabel: 'p95 latency',
      formatDuration: (value) => `${value}ms`,
      formatTimestamp: identity,
    }) as unknown as Option;

    // Right-aligned at the left edge, the label ran past the chart and was clipped.
    expect(option.series[0].markLine?.data[0]).toMatchObject({
      xAxis: 1,
      label: { align: 'left' },
    });
  });

  test('uses shared log10 latency radar axes and omits an incomplete polygon', () => {
    // The custom radar follows the visual clockwise order E2E, provider, generation, TTFT,
    // latency even though ECharts exposes the axes in its counterclockwise data order.
    expect(TIMING_METRIC_KEYS.map((_, index) => latencyRadarAxisOffset(index))).toEqual([
      0, 720, 540, 360, 180,
    ]);

    const metric = (p95: number | null, max: number | null, medianValue: number | null) => ({
      p95_ms: p95,
      max_ms: max,
      median_ms: medianValue,
      total_ms: null,
      sample_count: p95 == null ? 0 : 2,
      source: 'observed',
    });
    const metrics = {
      e2e: metric(150, 200, 100),
      latency: metric(40, 50, 30),
      ttft: metric(60, 80, 40),
      generation: metric(100, 120, 90),
      provider_latency: metric(20, 30, 15),
    };
    const labels = {
      e2e: 'E2E latency',
      latency: 'Latency',
      ttft: 'TTFT',
      generation: 'Generation time',
      provider_latency: 'Provider latency',
    } as const;
    const complete = latencyRadarOption({
      metrics,
      mode: 'max',
      labels,
      unavailableLabel: 'Unavailable',
      palette: PALETTE,
      formatDuration: (value) => `${value}ms`,
    }) as unknown as {
      radar: { indicator: Array<{ max: number }> };
      series: Array<{
        data: unknown[];
        lineStyle?: { color: string };
        itemStyle?: { color: string };
        areaStyle?: { color: string };
      }>;
      tooltip: { formatter: (input: unknown) => string };
    };
    // The polygon takes the radar colour (a palette's accent), not the cost line's.
    expect(PALETTE.radar).not.toBe(PALETTE.lineCost);
    const [polygon] = complete.series;
    for (const style of [polygon.lineStyle, polygon.itemStyle, polygon.areaStyle]) {
      expect(style?.color).toBe(PALETTE.radar);
    }
    // Log10 keeps short timings visible beside the slowest one: the shared axis max is the log
    // of the slowest maximum, so 120ms still lands at 88% of the radius instead of a linear 52%.
    expect(complete.radar.indicator.map((indicator) => indicator.max)).toEqual(
      expect.arrayContaining([expect.closeTo(Math.log10(230), 1e-9)])
    );
    expect(new Set(complete.radar.indicator.map((indicator) => Math.round(indicator.max)))).toEqual(
      new Set([Math.round(Math.log10(230))])
    );
    expect(complete.series[0].data).toEqual([
      { value: [200, 50, 80, 120, 30].map((value) => Math.log10(value)) },
    ]);

    const partialMetrics = { ...metrics, provider_latency: metric(null, null, null) };
    const partial = latencyRadarOption({
      metrics: partialMetrics,
      mode: 'p95',
      labels,
      unavailableLabel: 'Unavailable',
      palette: PALETTE,
      formatDuration: (value) => `${value}ms`,
    }) as unknown as {
      radar: { indicator: Array<{ name: string }> };
      series: Array<{ data: unknown[] }>;
    };
    expect(partial.series[0].data).toEqual([]);
    expect(partial.radar.indicator.at(-1)?.name).toBe('Provider\nlatency\n· Unavailable');
    expect(logScaleTooltipTitle('MAX')).toBe('MAX (log10)');
    expect((complete.tooltip as { formatter: (input: unknown) => string }).formatter({})).toContain(
      'MAX (log10)'
    );
    expect(wrapRadarLabel('Generation time')).toBe('Generation\ntime');
    const custom = partial.series[1] as unknown as {
      renderItem: (
        params: unknown,
        api: { getWidth: () => number; getHeight: () => number }
      ) => { children: Array<{ type: string; shape?: { x2?: number } }> };
    };
    const rendered = custom.renderItem({}, { getWidth: () => 500, getHeight: () => 300 });
    const spokeEnds = rendered.children
      .filter((child) => child.type === 'line')
      .map((child) => child.shape?.x2 ?? 0);
    // 90° + index * 360°/5 matches ECharts' counterclockwise radar indicator order.
    expect(spokeEnds).toHaveLength(4);
    expect(spokeEnds[0]).toBeCloseTo(250);
    expect(spokeEnds[1]).toBeLessThan(250);
    expect(spokeEnds[2]).toBeLessThan(250);
    expect(spokeEnds[3]).toBeGreaterThan(250);
  });

  test('uses shifted log10 cost geometry with a finite zero baseline', () => {
    const scale = costRadarScale([0, 0.001, 0.01, 1]);

    expect(scale.floor).toBe(0.0001);
    expect(scale.toRadarScale(0)).toBe(0);
    expect(scale.toRadarScale(Number.NaN)).toBe(0);
    expect(scale.toRadarScale(0.001)).toBeCloseTo(1, 10);
    expect(scale.toRadarScale(0.01)).toBeCloseTo(2, 10);
    expect(scale.toRadarScale(1)).toBeCloseTo(4, 10);
    expect(scale.maximum).toBeCloseTo(Math.log10(1 / 0.0001) + Math.log10(1.15), 10);
  });

  test('uses a true median and avoids inferring population stats from sampled legacy data', () => {
    expect(median([4, 2])).toBe(3);
    expect(median([7, 1, 4])).toBe(4);
    const base = {
      meta: { partial: false },
      samples: [
        {
          requested_at: '2026-09-01T00:00:00Z',
          ttft_ms: 20,
          latency_ms: 40,
          model: 'model-a',
          succeeded: true,
        },
        {
          requested_at: '2026-09-01T00:01:00Z',
          ttft_ms: 40,
          latency_ms: 80,
          model: 'model-a',
          succeeded: true,
        },
        {
          requested_at: '2026-09-01T00:02:00Z',
          ttft_ms: 60,
          latency_ms: 120,
          model: 'model-a',
          succeeded: true,
        },
      ],
      p95_ttft_ms: null,
      p95_latency_ms: null,
      max_ttft_ms: null,
      max_latency_ms: null,
      sample_count: 3,
    };
    const full = resolveTimingMetrics({ ...base, sampled: false });
    expect(full?.e2e).toMatchObject({ p95_ms: 120, max_ms: 120, median_ms: 80 });
    expect(full?.ttft).toMatchObject({ p95_ms: 60, max_ms: 60, median_ms: 40 });
    const sampled = resolveTimingMetrics({ ...base, sampled: true });
    expect(sampled?.e2e).toMatchObject({ p95_ms: null, max_ms: null, median_ms: null });
    expect(sampled?.ttft).toMatchObject({ p95_ms: null, max_ms: null, median_ms: null });
  });

  test('shapes the key x model heatmap as [model, key, tokens] over the neutral ramp', () => {
    const option = keyModelHeatmapOption({
      keys: ['key-a', 'key-b'],
      models: ['model-a', 'model-b'],
      cells: [
        [0, 0, 100],
        [1, 0, 0],
        [0, 1, 50],
        [1, 1, 25],
      ],
      maxTokens: 100,
      palette: PALETTE,
      formatTokens: identity,
      formatKey: identity,
      tooltip: (modelIndex, keyIndex) => ({
        header: `k${keyIndex}/m${modelIndex}`,
        rows: [{ name: 'tokens', text: '100' }],
      }),
    }) as unknown as Option;

    expect(option.series[0].type).toBe('heatmap');
    expect(option.visualMap).toMatchObject({
      min: 0,
      max: 100,
      inRange: { color: PALETTE.neutral },
    });
    const data = option.series[0].data as Array<{ value: number[]; label: { color: string } }>;
    expect(data.map((datum) => datum.value)).toEqual([
      [0, 0, 100],
      [1, 0, 0],
      [0, 1, 50],
      [1, 1, 25],
    ]);
    // The label ink is derived from the fill the visualMap paints, so every cell clears 4.5:1.
    for (const datum of data) {
      const fill = rampColor(PALETTE.neutral, datum.value[2] / 100);
      expect(contrastRatio(datum.label.color, fill)).toBeGreaterThanOrEqual(4.5);
    }
    // Dark ink on the quiet (light) end, light ink on the busy (dark) end.
    expect(cellInk('#c3d1e2')).toBe(cellInk(rampColor(PALETTE.neutral, 0)));
    expect(contrastRatio(cellInk('#c3d1e2'), '#ffffff')).toBeGreaterThan(
      contrastRatio(cellInk('#2b4870'), '#ffffff')
    );
    // The target carries headroom over the 4.5:1 gate: the bisection rounds to 8-bit channels
    // and the browser antialiases the glyph, both of which cost a few hundredths on real pixels.
    // Measured worst case on the live app is 4.61 (light/white) and 5.20 (dark).
    expect(CELL_INK_CONTRAST).toBeGreaterThan(4.5);
    expect(option.tooltip.trigger).toBe('item');
    expect(option.tooltip.formatter([{ value: [1, 0, 0] }])).toContain('k0/m1');
  });

  test('renders unavailable heatmap cells as labelled placeholders and preserves small cost scales', () => {
    const option = keyModelHeatmapOption({
      keys: ['key-a'],
      models: ['model-a'],
      cells: [[0, 0, null]],
      maxValue: 0.04,
      palette: PALETTE,
      formatTokens: identity,
      formatValue: identity,
      formatKey: identity,
      unavailableLabel: 'Unavailable',
      tooltip: () => ({
        header: 'key-a / model-a',
        rows: [{ name: 'cost', text: 'Unavailable' }],
      }),
    }) as unknown as Option & {
      series: Array<{
        data: Array<{ value: number[]; unavailable?: boolean; itemStyle?: { opacity?: number } }>;
      }>;
    };
    expect(option.visualMap?.max).toBe(0.04);
    expect(option.series[0].data[0]).toMatchObject({
      value: [0, 0, 0],
      unavailable: true,
      itemStyle: { opacity: 0.7 },
    });
    expect(option.tooltip.formatter([{ value: [0, 0, 0] }])).toContain('Unavailable');
  });

  test('stacks Usage Distribution rows by category and reserves a band per row', () => {
    const option = distributionOption({
      rows: [
        { label: 'key-a', categories: [10, 5, 0, 0, 0, 0] },
        { label: 'key-b', categories: [4, 1, 0, 0, 0, 0] },
      ],
      categoryLabels: [...TOKEN_CATEGORY_KEYS],
      palette: PALETTE,
      formatTokens: identity,
      tooltip: (index) => ({ header: `row-${index}`, rows: [{ name: 'share', text: '75%' }] }),
    }) as unknown as Option;

    expect(option.series).toHaveLength(TOKEN_CATEGORY_KEYS.length);
    expect((option.yAxis as Axis).data).toEqual(['key-b', 'key-a']);
    expect(option.series[0].data).toEqual([4, 10]);
    // Only the closing band labels the row, so the total prints once.
    expect(option.series.filter((series) => series.label?.show).length).toBe(1);
    expect(option.tooltip.trigger).toBe('item');
    // dataIndex 0 is the bottom (reversed) row, which is the last ranked row.
    expect(option.tooltip.formatter([{ dataIndex: 0 }])).toContain('row-1');
    expect(distributionChartHeight(2)).toBeGreaterThan(distributionChartHeight(1));
    expect(heatmapChartHeight(4)).toBeGreaterThan(heatmapChartHeight(2));
  });

  test('filters Usage Distribution categories while keeping closing labels on visible totals', () => {
    const base = {
      rows: [
        { label: 'key-a', categories: [10, 5, 2, 1, 3, 4] },
        { label: 'key-b', categories: [4, 1, 1, 0, 2, 1] },
      ],
      categoryLabels: [...TOKEN_CATEGORY_KEYS],
      palette: PALETTE,
      formatTokens: identity,
      tooltip: (index: number) => ({
        header: `row-${index}`,
        rows: [{ name: 'share', text: '75%' }],
      }),
    };
    const option = distributionOption({
      ...base,
      selectedCategories: [true, true, true, true, false, false],
    }) as unknown as Option;

    expect(option.series.map((series) => series.data)).toEqual([
      [4, 10],
      [1, 5],
      [1, 2],
      [0, 1],
      [0, 0],
      [0, 0],
    ]);
    expect(option.series[3].label?.show).toBe(true);
    expect(option.series[4].label?.show).toBe(false);
    expect(option.series[3].label?.formatter({ dataIndex: 0 })).toBe('6');
  });

  test('keeps an all-disabled Usage Distribution chart reenableable and labelled as zero', () => {
    const option = distributionOption({
      rows: [{ label: 'key-a', categories: [10, 5, 2, 1, 3, 4] }],
      categoryLabels: [...TOKEN_CATEGORY_KEYS],
      selectedCategories: TOKEN_CATEGORY_KEYS.map(() => false),
      palette: PALETTE,
      formatTokens: identity,
      tooltip: () => ({ header: 'row', rows: [] }),
    }) as unknown as Option;

    expect(option.series.every((series) => series.data.every((value) => value === 0))).toBe(true);
    expect(option.series.at(-1)?.label?.show).toBe(true);
    expect(option.series.at(-1)?.label?.formatter({ dataIndex: 0 })).toBe('0');
  });

  test('thins category ticks instead of printing one label per bucket', () => {
    expect(axisLabelInterval(0)).toBe(0);
    expect(axisLabelInterval(5)).toBe(0);
    expect(axisLabelInterval(35)).toBe(6);
    expect(ANALYSIS_GRID.left).toBeGreaterThan(0);
    expect(ANALYSIS_CHART_HEIGHT).toBe(280);
  });
});
