import { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Eyebrow } from '@/components/ui/Eyebrow';
import { analyticsApi } from '@/services/api';
import type {
  AnalyticsAnalysisQuery,
  AnalyticsDimensionPage,
  AnalyticsRange as AnalyticsResolvedRange,
} from '@/types';
import { useAnalyticsFilters } from '../AnalyticsFilterContext';
import type { AnalyticsRange } from '../query';
import {
  analyticsRangeBucketWidth,
  buildAnalyticsQuery,
  freezeAnalyticsCursorQuery,
  resolveAnalyticsRange,
} from '../query';
import { useAnalyticsLoad } from '../useAnalyticsLoad';
import { CostBreakdown, ModelEfficiency } from './analysis/CostInsights';
import { modelCostSelectionKey } from './analysis/modelCostEfficiency';
import { KeyModelHeatmap } from './analysis/KeyModelHeatmap';
import { LatencyDiagnostics } from './analysis/LatencyDiagnostics';
import { ANALYSIS_DISTRIBUTIONS, type AnalysisDistribution } from './analysis/analysisModel';
import { TokenUsageChart, TopModelsChart } from './analysis/TimeSeriesCharts';
import { UsageDistribution } from './analysis/UsageDistribution';
import { ErrorBreakdown } from './analysis/ErrorBreakdown';
import { RequestHealthChart } from './analysis/RequestHealthChart';
import { requestHealthGrain } from './analysis/requestHealthModel';
import styles from './analysis/Analysis.module.scss';

function useDistribution(
  dimension: AnalysisDistribution | 'failure',
  range: AnalyticsRange,
  keyIds: string[]
) {
  const request = useMemo(
    () => buildAnalyticsQuery('dimensions', range, keyIds, { dimension, page_size: 100 }),
    [dimension, keyIds, range]
  );
  return useAnalyticsLoad<AnalyticsDimensionPage>(async () => {
    const rows: AnalyticsDimensionPage['rows'] = [];
    const seenCursors = new Set<string>();
    let cursor: string | undefined;
    let frozenRange: AnalyticsResolvedRange | undefined;
    let page: AnalyticsDimensionPage;
    do {
      page = await analyticsApi.dimensions(
        cursor && frozenRange ? freezeAnalyticsCursorQuery(request, cursor, frozenRange) : request
      );
      frozenRange ??= page.meta.range;
      rows.push(...page.rows);
      cursor = page.meta.next_cursor;
      if (cursor && seenCursors.has(cursor)) {
        throw new Error('Analytics dimension pagination returned a repeated cursor.');
      }
      if (cursor) seenCursors.add(cursor);
    } while (cursor);
    return { ...page, rows };
  }, JSON.stringify(request));
}

function useAnalysisCard(request: AnalyticsAnalysisQuery, card: string) {
  return useAnalyticsLoad(
    () => analyticsApi.analysis(request),
    `${JSON.stringify(request)}:${card}`
  );
}

export function Analysis({ range, keyIds }: { range: AnalyticsRange; keyIds: string[] }) {
  const { i18n, t } = useTranslation();
  const { keys, reportResolvedRange } = useAnalyticsFilters();
  const request = useMemo(
    () =>
      buildAnalyticsQuery('analysis', range, keyIds, {
        bucket_width: analyticsRangeBucketWidth(range),
      }) as AnalyticsAnalysisQuery,
    [keyIds, range]
  );
  const requestHealth = useAnalyticsLoad(
    () => {
      // Resolved per load, so a refresh moves the window and the projection forward.
      const resolved = resolveAnalyticsRange(range);
      return analyticsApi.requestHealth({
        start: resolved.start,
        end: resolved.end,
        time_zone: resolved.time_zone,
        grain: requestHealthGrain(resolved.start, resolved.end),
        key_ids: keyIds,
        models: 20,
        forecast_hours: 24,
      });
    },
    `request-health:${JSON.stringify([range, keyIds])}`
  );
  const tokenUsage = useAnalysisCard(request, 'token-usage');
  const topModels = useAnalysisCard(request, 'top-models');
  const latency = useAnalysisCard(request, 'latency');
  const costBreakdown = useAnalysisCard(request, 'cost-breakdown');
  const modelEfficiency = useAnalysisCard(request, 'model-efficiency');
  const efficiencyRange = modelEfficiency.data?.meta.range;
  const efficiencyRequest = useMemo<AnalyticsAnalysisQuery>(
    () =>
      efficiencyRange
        ? {
            ...request,
            range: undefined,
            start: efficiencyRange.start,
            end: efficiencyRange.end,
            time_zone: efficiencyRange.time_zone,
          }
        : request,
    [request, efficiencyRange]
  );
  const keyModel = useAnalysisCard(request, 'key-model');
  const keyDistribution = useDistribution('key', range, keyIds);
  const modelDistribution = useDistribution('model', range, keyIds);
  const credentialDistribution = useDistribution('credential', range, keyIds);
  const providerDistribution = useDistribution('provider', range, keyIds);
  const failures = useDistribution('failure', range, keyIds);
  const distributions = {
    key: keyDistribution,
    model: modelDistribution,
    credential: credentialDistribution,
    provider: providerDistribution,
  } satisfies Record<(typeof ANALYSIS_DISTRIBUTIONS)[number], ReturnType<typeof useDistribution>>;
  const locale = i18n.resolvedLanguage;
  const resolvedRange =
    tokenUsage.data?.meta.range ??
    topModels.data?.meta.range ??
    latency.data?.meta.range ??
    costBreakdown.data?.meta.range ??
    modelEfficiency.data?.meta.range ??
    keyModel.data?.meta.range;
  useEffect(() => {
    if (resolvedRange) reportResolvedRange(range, resolvedRange);
  }, [range, reportResolvedRange, resolvedRange]);

  return (
    <div className={styles.analysis}>
      <section className={styles.analysisSection} aria-labelledby="analytics-analysis-consumption">
        <Eyebrow as="h2" id="analytics-analysis-consumption">
          {t('analytics.analysis.section_consumption', { defaultValue: 'Consumption' })}
        </Eyebrow>
        <TokenUsageChart
          section={tokenUsage.data?.series_by_category}
          models={tokenUsage.data?.model_by_time?.models}
          loading={tokenUsage.loading}
          error={tokenUsage.error}
          errorStatus={tokenUsage.errorStatus}
          retryAt={tokenUsage.retryAt}
          onRetry={() => void tokenUsage.refresh()}
          locale={locale}
        />
        <div className={styles.costDistributionLayout}>
          <CostBreakdown
            section={costBreakdown.data?.cost_components}
            loading={costBreakdown.loading}
            error={costBreakdown.error}
            errorStatus={costBreakdown.errorStatus}
            retryAt={costBreakdown.retryAt}
            onRetry={() => void costBreakdown.refresh()}
            locale={locale}
          />
          <UsageDistribution results={distributions} locale={locale} keyCatalog={keys} />
        </div>
      </section>
      <section className={styles.analysisSection} aria-labelledby="analytics-analysis-behaviour">
        <Eyebrow as="h2" id="analytics-analysis-behaviour">
          {t('analytics.analysis.section_behaviour', { defaultValue: 'Behaviour' })}
        </Eyebrow>
        <RequestHealthChart
          data={requestHealth.data}
          loading={requestHealth.loading}
          error={requestHealth.error}
          errorStatus={requestHealth.errorStatus}
          retryAt={requestHealth.retryAt}
          onRetry={() => void requestHealth.refresh()}
          locale={locale}
        />
        <ErrorBreakdown
          rows={failures.data?.rows}
          resolvedRange={failures.data?.meta.range}
          range={range}
          keyIds={keyIds}
          keyCatalog={keys}
          loading={failures.loading}
          error={failures.error}
          errorStatus={failures.errorStatus}
          retryAt={failures.retryAt}
          onRetry={() => void failures.refresh()}
          locale={locale}
        />
        <ModelEfficiency
          request={efficiencyRequest}
          selectionKey={modelCostSelectionKey(request)}
          totalCost={(tokenUsage.data?.series_by_category?.buckets ?? []).reduce(
            (sum, bucket) => sum + Number(bucket.known_cost_usd),
            0
          )}
          section={modelEfficiency.data?.model_by_time}
          costs={costBreakdown.data?.cost_components?.models}
          costPartial={costBreakdown.data?.cost_components?.meta.partial}
          loading={modelEfficiency.loading}
          error={modelEfficiency.error}
          errorStatus={modelEfficiency.errorStatus}
          retryAt={modelEfficiency.retryAt}
          onRetry={() => void modelEfficiency.refresh()}
          locale={locale}
        />
        <TopModelsChart
          section={topModels.data?.model_by_time}
          range={topModels.data?.meta.range}
          loading={topModels.loading}
          error={topModels.error}
          errorStatus={topModels.errorStatus}
          retryAt={topModels.retryAt}
          onRetry={() => void topModels.refresh()}
          locale={locale}
        />
        <LatencyDiagnostics
          section={latency.data?.latency}
          loading={latency.loading}
          error={latency.error}
          errorStatus={latency.errorStatus}
          retryAt={latency.retryAt}
          onRetry={() => void latency.refresh()}
          locale={locale}
        />
        <KeyModelHeatmap
          section={keyModel.data?.key_model_matrix}
          loading={keyModel.loading}
          error={keyModel.error}
          errorStatus={keyModel.errorStatus}
          retryAt={keyModel.retryAt}
          onRetry={() => void keyModel.refresh()}
          locale={locale}
          keyCatalog={keys}
        />
      </section>
    </div>
  );
}
