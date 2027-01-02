import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { EmptyState } from '@/components/ui/EmptyState';
import type { AnalysisLatency } from '@/types';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import { AnalyticsChart } from '../../components/AnalyticsChart';
import { AnalyticsSegmented } from '../../components/AnalyticsSegmented';
import { formatDateTime, formatDuration, formatNumber } from '../../components/analyticsFormatting';
import { AnalysisCard } from './AnalysisCard';
import { AnimatedMetric } from '../../components/AnimatedMetric';
import {
  ANALYSIS_CHART_HEIGHT,
  latencyOption,
  latencyRadarOption,
  LATENCY_RADAR_AXIS_DELAY,
  LATENCY_RADAR_AXIS_DURATION,
  latencyRadarAxisOffset,
  resolveLatencyPresentation,
  resolveTimingMetrics,
  slowestLatencySamples,
  TIMING_METRIC_KEYS,
  timingMetricValue,
  type TimingMetricKey,
  type TimingMode,
} from './analysisModel';
import type { AnalyticsPalette } from '../../components/chartTheme';
import { useAnalysisPalette } from './useAnalysisPalette';
import styles from './Analysis.module.scss';

function useLatencyRadarValues(targets: readonly (number | null)[], visible: boolean) {
  const targetKey = JSON.stringify(targets);
  const [values, setValues] = useState<(number | null)[]>(() =>
    targets.map((target) => (target == null ? null : 0))
  );
  const currentRef = useRef(values);

  useEffect(() => {
    if (!visible) return;
    const startValues = currentRef.current;
    if (
      targets.every((target, index) => {
        const current = startValues[index] ?? null;
        return target == null ? current == null : current === target;
      })
    ) {
      return;
    }
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    const startedAt = performance.now();
    const update = (next: (number | null)[]) => {
      currentRef.current = next;
      setValues(next);
    };
    const finish = () => {
      cancelAnimationFrame(frame);
      update([...targets]);
    };
    const onMotion = () => {
      if (motion.matches) finish();
    };
    const tick = (now: number) => {
      const elapsed = now - startedAt;
      update(
        targets.map((target, index) => {
          if (target == null) return null;
          const start = startValues[index] ?? 0;
          const progress = Math.min(
            1,
            Math.max(0, (elapsed - latencyRadarAxisOffset(index)) / LATENCY_RADAR_AXIS_DURATION)
          );
          return start + (target - start) * (1 - (1 - progress) ** 3);
        })
      );
      const totalDuration =
        LATENCY_RADAR_AXIS_DURATION + (TIMING_METRIC_KEYS.length - 1) * LATENCY_RADAR_AXIS_DELAY;
      if (elapsed < totalDuration) frame = requestAnimationFrame(tick);
      else finish();
    };
    if (motion.matches) finish();
    else frame = requestAnimationFrame(tick);
    motion.addEventListener('change', onMotion);
    return () => {
      cancelAnimationFrame(frame);
      motion.removeEventListener('change', onMotion);
    };
    // The serialized targets intentionally keep the animation stable while each frame updates
    // `values`; the axis order below follows the native radar's counterclockwise geometry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetKey, visible]);

  return values;
}

/** Isolates the radar's per-frame rAF state so animating it never re-renders the scatter plot. */
function LatencyTimingRadar({
  metrics,
  mode,
  labels,
  unavailableLabel,
  palette,
  locale,
  ariaLabel,
  description,
}: {
  metrics: ReturnType<typeof resolveTimingMetrics>;
  mode: TimingMode;
  labels: Record<TimingMetricKey, string>;
  unavailableLabel: string;
  palette: AnalyticsPalette;
  locale?: string;
  ariaLabel: string;
  description: ReactNode;
}) {
  const transitionLayer = usePageTransitionLayer();
  const hostRef = useRef<HTMLDivElement>(null);
  const [intersecting, setIntersecting] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (typeof IntersectionObserver !== 'function') {
      setIntersecting(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => setIntersecting(entries.some((entry) => entry.isIntersecting)),
      { threshold: 0.1 }
    );
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  const visible =
    intersecting &&
    (transitionLayer === null || (transitionLayer.isCurrentLayer && !transitionLayer.isAnimating));
  const targets = useMemo(
    () => TIMING_METRIC_KEYS.map((key) => timingMetricValue(metrics, key, mode)),
    [metrics, mode]
  );
  const radarValues = useLatencyRadarValues(targets, visible);
  const radarOption = useMemo(
    () =>
      latencyRadarOption({
        metrics,
        mode,
        labels,
        unavailableLabel,
        palette,
        animatedValues: radarValues,
        formatDuration: (value) => formatDuration(value, locale),
      }),
    [labels, locale, metrics, mode, palette, radarValues, unavailableLabel]
  );

  return (
    <div className={styles.latencyRadar} ref={hostRef}>
      <AnalyticsChart
        option={radarOption}
        mergeUpdates
        height={ANALYSIS_CHART_HEIGHT}
        ariaLabel={ariaLabel}
        description={description}
      />
    </div>
  );
}

export function LatencyDiagnostics({
  section,
  loading,
  error,
  errorStatus,
  retryAt,
  onRetry,
  locale,
}: {
  section: AnalysisLatency | null | undefined;
  loading: boolean;
  error: string;
  errorStatus?: number;
  retryAt?: number;
  onRetry: () => void;
  locale?: string;
}) {
  const { t } = useTranslation();
  const palette = useAnalysisPalette();
  const [mode, setMode] = useState<TimingMode>('p95');
  const presentation = useMemo(() => resolveLatencyPresentation(section ?? null), [section]);
  const metrics = useMemo(() => resolveTimingMetrics(section ?? null), [section]);
  const samples = presentation.samples;
  const browsable = useMemo(() => slowestLatencySamples(samples), [samples]);
  const ttftLabel = t('analytics.analysis.ttft', { defaultValue: 'TTFT' });
  const e2eLabel = t('analytics.analysis.e2e_latency', { defaultValue: 'E2E latency' });
  const latencyLabel = t('analytics.analysis.provider_latency_to_first_token', {
    defaultValue: 'Latency',
  });
  const generationLabel = t('analytics.analysis.generation_time', {
    defaultValue: 'Output window',
  });
  const providerLatencyLabel = t('analytics.analysis.provider_latency', {
    defaultValue: 'Provider latency',
  });
  const unavailableLabel = t('analytics.analysis.unavailable', { defaultValue: 'Unavailable' });
  const p95Label = t('analytics.analysis.p95', { defaultValue: 'p95' });
  const maxLabel = t('analytics.analysis.maximum', { defaultValue: 'max' });
  const medianLabel = t('analytics.analysis.median', { defaultValue: 'median' });
  const modeLabels: Record<TimingMode, string> = {
    p95: p95Label,
    max: maxLabel,
    median: medianLabel,
  };
  const modeLabel = mode === 'p95' ? p95Label : mode === 'max' ? maxLabel : medianLabel;
  const timingValue = (key: TimingMetricKey) => {
    return timingMetricValue(metrics, key, mode);
  };
  const metricHints = {
    e2e: {
      definition: t('analytics.analysis.metric_e2e_definition', {
        defaultValue: 'Elapsed time from the recorded request start until the response finishes.',
      }),
      calculation: t('analytics.analysis.metric_e2e_calculation', {
        defaultValue:
          'For requests in this range, shows the selected 95th percentile, longest duration, or median.',
      }),
    },
    latency: {
      definition: t('analytics.analysis.metric_latency_definition', {
        defaultValue: 'Time from dispatch until the first substantive token reaches CPA.',
      }),
      calculation: t('analytics.analysis.metric_latency_calculation', {
        defaultValue:
          'For requests with a strict dispatch-to-first-token observation, shows the selected 95th percentile, longest duration, or median.',
      }),
    },
    ttft: {
      definition: t('analytics.analysis.metric_ttft_definition', {
        defaultValue: 'Time from request start until the first substantive token reaches CPA.',
      }),
      calculation: t('analytics.analysis.metric_ttft_calculation', {
        defaultValue:
          'For requests in this range, shows the selected 95th percentile, longest duration, or median.',
      }),
    },
    generation: {
      definition: t('analytics.analysis.metric_generation_definition', {
        defaultValue: 'Time from the first to the last substantive token arrival received by CPA.',
      }),
      calculation: t('analytics.analysis.metric_generation_calculation', {
        defaultValue:
          'For requests with a captured arrival window, shows the selected 95th percentile, longest duration, or median.',
      }),
    },
    provider_latency: {
      definition: t('analytics.analysis.metric_provider_latency_definition', {
        defaultValue:
          'Time from dispatch until HTTP headers arrive or the first request-specific WebSocket response frame, including provider and network wait.',
      }),
      calculation: t('analytics.analysis.metric_provider_latency_calculation', {
        defaultValue:
          'For requests with a dispatch-to-response observation, shows the selected 95th percentile, longest duration, or median.',
      }),
    },
    samples: {
      definition: t('analytics.analysis.metric_samples_definition', {
        defaultValue: 'Count of recorded end-to-end latency observations in the selected range.',
      }),
      calculation: t('analytics.analysis.metric_samples_calculation', {
        defaultValue:
          'Counts all end-to-end latency observations; the visible sample list may be capped.',
      }),
    },
  } satisfies Record<TimingMetricKey | 'samples', { definition: string; calculation: string }>;
  const radarLabels = useMemo<Record<TimingMetricKey, string>>(
    () => ({
      e2e: e2eLabel,
      latency: latencyLabel,
      ttft: ttftLabel,
      generation: generationLabel,
      provider_latency: providerLatencyLabel,
    }),
    [e2eLabel, generationLabel, latencyLabel, providerLatencyLabel, ttftLabel]
  );
  const markerTtft = timingValue('ttft');
  const markerE2e = timingValue('e2e');
  const hasTimingMetrics = Boolean(
    metrics && TIMING_METRIC_KEYS.some((key) => timingMetricValue(metrics, key, mode) != null)
  );
  const succeededLabel = t('analytics.overview.succeeded', { defaultValue: 'Succeeded' });
  const failedLabel = t('analytics.failures', { defaultValue: 'Failures' });
  const p95TtftLabel = `${modeLabel} ${ttftLabel}`;
  const p95LatencyLabel = `${modeLabel} ${e2eLabel}`;
  const p95Ttft = section?.p95_ttft_ms;
  const p95Latency = section?.p95_latency_ms;
  const option = useMemo(
    () =>
      latencyOption({
        samples,
        p95Ttft,
        p95Latency,
        markerTtft,
        markerLatency: markerE2e,
        palette,
        succeededLabel,
        failedLabel,
        ttftLabel,
        latencyLabel: e2eLabel,
        p95TtftLabel,
        p95LatencyLabel,
        formatDuration: (value) => formatDuration(value, locale),
        formatTimestamp: (value) => formatDateTime(value, locale),
      }),
    [
      e2eLabel,
      failedLabel,
      locale,
      markerE2e,
      markerTtft,
      p95Latency,
      p95LatencyLabel,
      p95Ttft,
      p95TtftLabel,
      palette,
      samples,
      succeededLabel,
      ttftLabel,
    ]
  );
  const hasSpecialState = presentation.state === 'unsupported' || presentation.state === 'missing';
  const chartLabel = t('analytics.analysis.e2e_latency_chart_summary', {
    defaultValue:
      '{{count}} samples on logarithmic TTFT and E2E latency axes with a {{mode}} marker',
    count: samples.length,
    mode: modeLabels[mode],
  });
  const stats = [
    {
      key: 'e2e' as const,
      label: e2eLabel,
      value: timingValue('e2e'),
    },
    {
      key: 'latency' as const,
      label: latencyLabel,
      value: timingValue('latency'),
    },
    {
      key: 'ttft' as const,
      label: ttftLabel,
      value: markerTtft,
    },
    {
      key: 'generation' as const,
      label: generationLabel,
      value: timingValue('generation'),
    },
    {
      key: 'provider_latency' as const,
      label: providerLatencyLabel,
      value: timingValue('provider_latency'),
    },
    {
      key: 'samples' as const,
      label: t('analytics.analysis.sample_count', { defaultValue: 'Samples' }),
      value: section?.sample_count ?? 0,
    },
  ];
  const formatStatValue = (stat: (typeof stats)[number]) =>
    stat.value == null
      ? unavailableLabel
      : stat.key === 'samples'
        ? formatNumber(stat.value, locale)
        : formatDuration(stat.value, locale);

  return (
    <AnalysisCard
      title={t('analytics.analysis.latency_title', { defaultValue: 'Latency Diagnostics' })}
      description={t('analytics.analysis.e2e_latency_description', {
        defaultValue:
          'Compare E2E latency, time to first token, output window, and provider timing.',
      })}
      loading={loading}
      error={error}
      errorStatus={errorStatus}
      retryAt={retryAt}
      hasData={presentation.state === 'ready' || hasSpecialState || hasTimingMetrics}
      partial={presentation.partial}
      emptyDescription={t('analytics.analysis.no_latency', {
        defaultValue: 'Latency samples will appear after requests are recorded in this range.',
      })}
      onRetry={onRetry}
      extra={
        <AnalyticsSegmented
          value={mode}
          options={(['p95', 'max', 'median'] as const).map((value) => ({
            value,
            label: modeLabels[value],
          }))}
          onChange={setMode}
          ariaLabel={t('analytics.analysis.timing_mode', { defaultValue: 'Timing summary' })}
        />
      }
    >
      {presentation.state === 'unsupported' ? (
        <EmptyState
          title={t('analytics.analysis.latency_unsupported_title', {
            defaultValue: 'Range not supported',
          })}
          description={t('analytics.analysis.latency_unsupported_description', {
            defaultValue: 'Latency diagnostics are available for ranges up to 30 days.',
          })}
        />
      ) : presentation.state === 'missing' ? (
        <EmptyState
          title={t('analytics.analysis.section_unavailable_title', {
            defaultValue: 'Section unavailable',
          })}
          description={t('analytics.analysis.section_unavailable_description', {
            defaultValue: 'The server did not return this analysis section.',
          })}
        />
      ) : (
        <>
          <div className={styles.latencyMetrics}>
            {stats.map((stat) => (
              <span
                key={stat.label}
                tabIndex={0}
                title={`${metricHints[stat.key].definition} ${metricHints[stat.key].calculation}`}
              >
                <span className={styles.metricLabel}>
                  <small>{stat.label}</small>
                  {stat.key === 'samples' && section?.sampled && (
                    <em>{t('analytics.analysis.sampled', { defaultValue: 'Sampled' })}</em>
                  )}
                </span>
                <strong>
                  <AnimatedMetric
                    value={stat.value}
                    format={(value) =>
                      stat.key === 'samples'
                        ? formatNumber(value, locale)
                        : formatDuration(value, locale)
                    }
                  />
                </strong>
              </span>
            ))}
          </div>
          {(presentation.state === 'ready' || hasTimingMetrics) && (
            <>
              <div className={styles.latencyLayout}>
                {presentation.state === 'ready' ? (
                  <div className={styles.latencyPlot}>
                    <AnalyticsChart
                      option={option}
                      mergeUpdates
                      reveal="fade"
                      revealKey={`${mode}:${samples.length}:${samples[0]?.requested_at ?? ''}:${samples[samples.length - 1]?.requested_at ?? ''}`}
                      height={ANALYSIS_CHART_HEIGHT}
                      ariaLabel={chartLabel}
                      // The scatter's numbers are already in the page twice — the percentile tiles
                      // above and the sample browser below — so a third copy would only add noise.
                      description={
                        <p>
                          {stats.map((stat) => `${stat.label} ${formatStatValue(stat)}`).join(', ')}
                        </p>
                      }
                    />
                  </div>
                ) : (
                  <div className={styles.latencyPlotUnavailable}>
                    {t('analytics.analysis.no_scatter_samples', {
                      defaultValue: 'No scatter samples are available for this range.',
                    })}
                  </div>
                )}
                <LatencyTimingRadar
                  metrics={metrics}
                  mode={mode}
                  labels={radarLabels}
                  unavailableLabel={unavailableLabel}
                  palette={palette}
                  locale={locale}
                  ariaLabel={t('analytics.analysis.timing_radar_summary', {
                    defaultValue:
                      '{{mode}} timing comparison for E2E latency, latency, TTFT, generation, and provider latency',
                    mode: modeLabels[mode],
                  })}
                  description={
                    <p>
                      {stats.map((stat) => `${stat.label} ${formatStatValue(stat)}`).join(', ')}
                    </p>
                  }
                />
              </div>
              <p className={styles.latencyCoverage}>
                {t('analytics.analysis.timing_coverage', {
                  defaultValue:
                    'The output window runs from the first to the last substantive token arrival received by CPA. Latency runs from dispatch to the first substantive token, without packet-only fallback. Provider latency runs from dispatch to HTTP headers or the first request-specific WebSocket response frame, including network and provider wait. Missing or legacy measurements remain unavailable; created_at timestamps are excluded because clock drift and timestamp quantization make subtraction unsafe.',
                })}
              </p>
              <dl className={styles.latencyMobileSummary} aria-label={chartLabel}>
                {stats.map((stat) => (
                  <div key={stat.label}>
                    <dt>{stat.label}</dt>
                    <dd>
                      <AnimatedMetric
                        value={stat.value}
                        format={(value) =>
                          stat.key === 'samples'
                            ? formatNumber(value, locale)
                            : formatDuration(value, locale)
                        }
                      />
                    </dd>
                  </div>
                ))}
              </dl>
              <details className={styles.sampleBrowser}>
                <summary>
                  {t('analytics.analysis.browse_samples', { defaultValue: 'Browse samples' })}
                </summary>
                <p className={styles.sampleBrowserCount}>
                  {t('analytics.analysis.browse_samples_count', {
                    defaultValue: 'Showing the {{shown}} slowest of {{total}} samples.',
                    shown: browsable.shown,
                    total: browsable.total,
                  })}
                </p>
                <ol>
                  {browsable.rows.map((sample, index) => (
                    <li key={`${sample.requested_at}-${index}`}>
                      <strong>{sample.model}</strong>
                      <span>{formatDateTime(sample.requested_at, locale)}</span>
                      <span>
                        {ttftLabel} {formatDuration(sample.ttft_ms ?? 0, locale)}
                      </span>
                      <span>
                        {e2eLabel} {formatDuration(sample.latency_ms, locale)}
                      </span>
                    </li>
                  ))}
                </ol>
              </details>
            </>
          )}
        </>
      )}
    </AnalysisCard>
  );
}
