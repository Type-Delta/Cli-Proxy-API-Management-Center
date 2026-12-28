import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Select } from '@/components/ui/Select';
import { Tooltip } from '@/components/ui/Tooltip';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import type { RequestHealthResponse } from '@/types';
import { errorClassExplanation, errorSubclassLabel } from '../../errorClass';
import { AnalyticsChart } from '../../components/AnalyticsChart';
import { formatDateTime, formatNumber, formatPercent } from '../../components/analyticsFormatting';
import { ChartEventsToggle } from '../../timeline/ChartEventsToggle';
import { MARKER_LABEL_CLEARANCE } from '../../timeline/chartMarkers';
import { CHART_CPA_DOWNTIME, CHART_INCIDENTS, useChartEvents } from '../../timeline/useChartEvents';
import { AnalysisCard } from './AnalysisCard';
import {
  HEALTH_CLASSES,
  requestHealthOption,
  requestHealthShare,
  requestHealthStack,
} from './requestHealthModel';
import { useAnalysisPalette } from './useAnalysisPalette';
import styles from './Analysis.module.scss';

const OVERALL_KEY = '';
const CHART_HEIGHT = 170 + MARKER_LABEL_CLEARANCE;
const DAY_MS = 24 * 60 * 60 * 1000;

export function RequestHealthChart({
  data,
  loading,
  error,
  errorStatus,
  retryAt,
  onRetry,
  locale,
}: {
  data: RequestHealthResponse | null | undefined;
  loading: boolean;
  error: string;
  errorStatus?: number;
  retryAt?: number;
  onRetry: () => void;
  locale?: string;
}) {
  const { t } = useTranslation();
  const palette = useAnalysisPalette();
  const compact = useMediaQuery('(max-width: 768px)');
  const [model, setModel] = useState(OVERALL_KEY);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const [loadedAt, setLoadedAt] = useState<number | null>(null);
  useEffect(() => {
    setLoadedAt(Date.now());
  }, [data]);

  const series =
    data?.series?.find((item) => (item.model ?? OVERALL_KEY) === model) ?? data?.series?.[0];
  const now =
    data &&
    loadedAt !== null &&
    loadedAt >= Date.parse(data.start) &&
    loadedAt <= Date.parse(data.end) + DAY_MS / 24
      ? loadedAt
      : null;
  const stack = useMemo(
    () => (series ? requestHealthStack(series, data?.grain ?? 'hour', now) : null),
    [data?.grain, now, series]
  );
  const timeZone = data?.meta.range.time_zone;
  const timeline = useChartEvents({
    start: Date.parse(data?.start ?? ''),
    end: Date.parse(data?.end ?? ''),
    enabled: Boolean(stack?.points.some((point) => point.attempts > 0)),
    filters: [
      { kinds: CHART_INCIDENTS, models: series?.model ? [series.model] : undefined },
      // CPA downtime applies to every model on this instance.
      { kinds: CHART_CPA_DOWNTIME },
    ],
  });
  const longRange = data ? Date.parse(data.end) - Date.parse(data.start) > 2 * DAY_MS : false;
  const tickFormat = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        timeZone,
        ...(longRange
          ? { month: 'short', day: 'numeric' }
          : { hour: 'numeric', minute: '2-digit' }),
      }),
    [locale, longRange, timeZone]
  );
  // Every class here is a provider failure, so the category prefix is dropped.
  const classLabel = (value: string) => errorSubclassLabel(value, t);
  const colorOf = (value: string) =>
    value === 'provider.other'
      ? palette.categoricalOther
      : palette.categorical[HEALTH_CLASSES.findIndex((key) => key === value)];
  const formatRate = (value: number) => formatPercent(value * 100, locale);
  const classTooltip = (value: string) => {
    if (!series) return null;
    const share = requestHealthShare(series, value);
    return (
      <div className={styles.healthTooltip}>
        <strong>{classLabel(value)}</strong>
        <p>{errorClassExplanation(value, t)}</p>
        <dl>
          <dt>
            {t('analytics.request_health.share_of_failures', {
              defaultValue: 'Share of provider failures',
            })}
          </dt>
          <dd>
            {formatRate(share.ofFailures)} ({formatNumber(share.count, locale)})
          </dd>
          <dt>
            {t('analytics.request_health.share_of_requests', {
              defaultValue: 'Share of requests',
            })}
          </dt>
          <dd>{formatRate(share.ofRequests)}</dd>
        </dl>
      </div>
    );
  };
  const toggleClass = (value: string) =>
    setHidden((current) => {
      const next = new Set(current);
      if (!next.delete(value)) next.add(value);
      return next;
    });
  const overall = t('analytics.request_health.overall', { defaultValue: 'Overall' });
  const caption = !stack
    ? ''
    : stack.forecast.length > 0
      ? t('analytics.request_health.forecast_caption', {
          defaultValue: 'Lighter area: rough estimate for the next 24 hours',
        })
      : now !== null && series?.forecast_status === 'insufficient_data'
        ? t('analytics.request_health.insufficient_data', {
            defaultValue: 'Too little traffic for an estimate',
          })
        : '';

  const option = useMemo(
    () =>
      stack
        ? requestHealthOption({
            stack,
            hidden,
            colorOf,
            bandColor: palette.textPrimary,
            now,
            compact,
            labels: {
              now: t('analytics.request_health.now', { defaultValue: 'Now' }),
              rate: t('analytics.request_health.rate', { defaultValue: 'Failure rate' }),
              attempts: t('analytics.request_health.attempts', { defaultValue: 'Attempts' }),
              estimate: t('analytics.request_health.forecast_value', {
                defaultValue: 'Estimate',
              }),
              range: t('analytics.request_health.forecast_range', { defaultValue: 'Range' }),
              partial: t('analytics.request_health.partial_bucket', {
                defaultValue: 'Current partial bucket',
              }),
            },
            classLabel,
            formatTick: (time) => tickFormat.format(time),
            formatTime: (time) => formatDateTime(new Date(time).toISOString(), locale, timeZone),
            formatRate,
            formatCount: (value) => formatNumber(value, locale),
          })
        : {},
    // Color and label functions derive from the palette and the current locale.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stack, hidden, palette, now, compact, t, tickFormat, locale, timeZone]
  );

  return (
    <AnalysisCard
      title={t('analytics.request_health.title', { defaultValue: 'Request health' })}
      description={t('analytics.request_health.description', {
        defaultValue: 'Share of requests that failed because of the provider, by cause.',
      })}
      loading={loading}
      error={error}
      errorStatus={errorStatus}
      retryAt={retryAt}
      onRetry={onRetry}
      hasData={stack?.points.some((point) => point.rates !== null) ?? false}
      emptyDescription={t('analytics.request_health.empty', {
        defaultValue: 'Request health will appear after provider attempts are recorded.',
      })}
      extra={
        <>
          <ChartEventsToggle {...timeline} />
          <Select
            value={series?.model ?? OVERALL_KEY}
            options={(data?.series ?? []).map((item) => ({
              value: item.model ?? OVERALL_KEY,
              label: item.model ?? overall,
            }))}
            onChange={setModel}
            ariaLabel={t('analytics.request_health.models', { defaultValue: 'Model' })}
            size="sm"
          />
        </>
      }
    >
      {stack ? (
        <>
          <AnalyticsChart
            option={option}
            height={CHART_HEIGHT}
            eventMarkers={{
              axis: { type: 'time' },
              events: timeline.events,
              timeZone,
              labelClearance: MARKER_LABEL_CLEARANCE,
            }}
            ariaLabel={t('analytics.request_health.chart_summary', {
              defaultValue: 'Provider failure rate over time',
            })}
          />
          <div className={styles.healthLegend}>
            <div
              role="group"
              aria-label={t('analytics.request_health.classes', {
                defaultValue: 'Failure classes',
              })}
            >
              {stack.classes.length > 0
                ? stack.classes.map((value) => (
                    // Pinned on click so that a tap also shows it on touch screens.
                    <Tooltip key={value} content={classTooltip(value)} pinOnClick>
                      <button
                        type="button"
                        aria-pressed={!hidden.has(value)}
                        onClick={() => toggleClass(value)}
                      >
                        <i style={{ background: colorOf(value) }} />
                        {classLabel(value)}
                      </button>
                    </Tooltip>
                  ))
                : t('analytics.request_health.no_failures', {
                    defaultValue: 'No provider failures',
                  })}
            </div>
            {caption ? <small>{caption}</small> : null}
          </div>
        </>
      ) : null}
    </AnalysisCard>
  );
}
