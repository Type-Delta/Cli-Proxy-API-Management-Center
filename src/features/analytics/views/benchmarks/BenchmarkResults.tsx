import { Fragment, useEffect, useMemo, useState, type CSSProperties } from 'react';
import type { EChartsType } from 'echarts/core';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Select } from '@/components/ui/Select';
import { SelectionCheckbox } from '@/components/ui/SelectionCheckbox';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { benchmarksApi } from '@/services/api';
import { useThemeStore } from '@/stores';
import { AnalyticsCard } from '../../components/AnalyticsCard';
import { AnalyticsChart } from '../../components/AnalyticsChart';
import { ChartZoomControls } from '../../components/ChartZoomControls';
import { AnalyticsFilterSheet } from '../../components/AnalyticsFilterSheet';
import { AsyncState } from '../../components/AnalyticsShared';
import { formatDateTime } from '../../components/analyticsFormatting';
import { currentAnalyticsPalette } from '../../components/chartTheme';
import { useChartEvents } from '../../timeline/useChartEvents';
import { useAnalyticsLoad } from '../../useAnalyticsLoad';
import { AssessmentBadge, ModelLogo } from './BenchmarkBits';
import { useBenchmarkResultsRefresh } from './useBenchmarkResultsRefresh';
import {
  readBenchmarkResultsState,
  useBenchmarkTabPersistence,
  writeBenchmarkResultsState,
} from './benchmarkStorage';
import {
  benchmarkRunAxis,
  dateRange,
  edgeToEdge,
  formatMetric,
  formatRate,
  historyOverlayTop,
  metricHistoryOption,
  scoreHistoryOption,
  seriesColor,
  SETUP_NAME_ROOM,
  tradeoffOption,
  withEventRoom,
} from './benchmarkCharts';
import {
  buildCaseMatrix,
  buildTargetSeries,
  describeCase,
  EFFORT_ORDER,
  modelDisplayName,
  metricValue,
  modelKey,
  passRate,
  RESULT_RANGES,
  scoreChanges,
  setupKey,
  setupSpans,
  suiteName,
  summarizeModels,
  targetName,
  type ModelSummary,
  type ResultRange,
  type TargetPoint,
  type TargetMetric,
  type TargetSeries,
} from './benchmarkModel';
import styles from './Benchmarks.module.scss';

const METRICS: readonly TargetMetric[] = ['cost', 'time', 'output', 'tokens'];
const BENCHMARK_EVENTS = ['benchmark.config_changed', 'benchmark.suite_changed'];
const MODEL_EVENTS = ['market.model_launched', 'market.model_updated', 'market.model_retired'];

const formatChange = (points: number | null, locale?: string) =>
  points === null
    ? '—'
    : new Intl.NumberFormat(locale, { signDisplay: 'exceptZero' }).format(points);

const joinLabels = (selected: ReadonlyArray<{ label: string }>) =>
  selected.map(({ label }) => label).join(', ');

export function BenchmarkResults() {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage;
  // Header refresh is manual; terminal stream events below decide when results are reread.
  const results = useAnalyticsLoad(() => benchmarksApi.results(), 'benchmark-results', true, false);
  useBenchmarkResultsRefresh(results.refresh);
  const [initialState] = useState(readBenchmarkResultsState);
  const [range, setRange] = useState<ResultRange>(initialState.range);
  const [selected, setSelected] = useState<ReadonlySet<string>>(
    () => new Set(initialState.selected)
  );
  const [efforts, setEfforts] = useState<string[]>(initialState.efforts);
  const [showPublic, setShowPublic] = useState(initialState.showPublic);
  const [tradeoff, setTradeoff] = useState<TargetMetric>(initialState.tradeoff);
  const [logScale, setLogScale] = useState(initialState.logScale);
  const [pareto, setPareto] = useState(initialState.pareto);
  const [trend, setTrend] = useState<TargetMetric>(initialState.trend);
  const [hoveredModel, setHoveredModel] = useState<string | null>(null);
  const [focusedModel, setFocusedModel] = useState<string | null>(null);
  const [historyChart, setHistoryChart] = useState<EChartsType | null>(null);
  const [trendChart, setTrendChart] = useState<EChartsType | null>(null);
  const [matrixView, setMatrixView] = useState<MatrixView>(initialState.matrixView);
  const [matrixTarget, setMatrixTarget] = useState(initialState.matrixTarget);
  const [matrixRun, setMatrixRun] = useState(initialState.matrixRun);
  const [matrixShowEarlier, setMatrixShowEarlier] = useState(initialState.matrixShowEarlier);
  useBenchmarkTabPersistence('benchmark-results', Boolean(results.data));
  useEffect(() => {
    writeBenchmarkResultsState({
      range,
      selected: [...selected],
      efforts,
      showPublic,
      tradeoff,
      logScale,
      pareto,
      trend,
      matrixView,
      matrixTarget,
      matrixRun,
      matrixShowEarlier,
    });
  }, [
    range,
    selected,
    efforts,
    showPublic,
    tradeoff,
    logScale,
    pareto,
    trend,
    matrixView,
    matrixTarget,
    matrixRun,
    matrixShowEarlier,
  ]);
  const theme = useThemeStore((state) => `${state.theme}:${state.resolvedTheme}`);
  const [now] = useState(() => Date.now());
  const data = results.data;
  const isMobile = useMediaQuery('(max-width: 768px)');

  const series = useMemo(
    () => (data ? buildTargetSeries(data, range, now) : []),
    [data, range, now]
  );
  // An empty filter means all, for efforts and for model cards.
  const listed = useMemo(
    () =>
      efforts.length === 0
        ? series
        : series.filter(({ target }) => efforts.includes(target.effort)),
    [series, efforts]
  );
  const summaries = useMemo(() => summarizeModels(listed, data?.sets ?? []), [data, listed]);
  const highlightedModel = useMemo(() => {
    const candidate = hoveredModel ?? focusedModel;
    return candidate && summaries.some(({ key }) => key === candidate) ? candidate : null;
  }, [focusedModel, hoveredModel, summaries]);
  const visible = useMemo(() => {
    const chosen = listed.filter(({ target }) => selected.has(modelKey(target)));
    return chosen.length > 0 ? chosen : listed;
  }, [listed, selected]);
  const filtered = summaries.some(({ key }) => selected.has(key));
  // What may explain a step in the charts: a change to the benchmark or to a model shown.
  const span = useMemo(() => dateRange(visible), [visible]);
  const historyAxis = useMemo(() => benchmarkRunAxis(visible, locale), [visible, locale]);
  const models = [...new Set(visible.map(({ target }) => target.model))];
  const benchmarkEvents = { kinds: BENCHMARK_EVENTS };
  const historyEvents = useChartEvents({
    ...span,
    filters: [benchmarkEvents, { kinds: MODEL_EVENTS, models }],
  });
  const trendEvents = useChartEvents({
    ...span,
    filters: [
      benchmarkEvents,
      {
        kinds: trend === 'cost' ? [...MODEL_EVENTS, 'market.price_changed'] : MODEL_EVENTS,
        models,
      },
    ],
  });
  const historyRoom = historyEvents.hasEvents;
  const trendRoom = trendEvents.hasEvents;
  const charts = useMemo(() => {
    // The palette comes from CSS, so it must be read again when the theme changes.
    const context = {
      t,
      locale,
      palette: theme ? currentAnalyticsPalette() : null,
      compact: isMobile,
      highlightedModel,
    };
    const fit = (option: ReturnType<typeof edgeToEdge>) =>
      isMobile ? edgeToEdge(option, context.palette) : option;
    // Hiding the events keeps their room, so the plot does not jump.
    const dated = (option: ReturnType<typeof edgeToEdge>, room: boolean) =>
      room ? withEventRoom(fit(option)) : fit(option);
    return {
      palette: context.palette,
      history: dated(scoreHistoryOption(visible, showPublic, context, historyAxis), historyRoom),
      tradeoff: fit(tradeoffOption(visible, tradeoff, logScale, pareto, showPublic, context)),
      trend: dated(metricHistoryOption(visible, trend, context, historyAxis), trendRoom),
    };
  }, [
    isMobile,
    visible,
    showPublic,
    tradeoff,
    logScale,
    pareto,
    trend,
    highlightedModel,
    historyAxis,
    historyRoom,
    trendRoom,
    t,
    locale,
    theme,
  ]);

  const metricOptions = METRICS.map((metric) => ({
    value: metric,
    label: t(`analytics.benchmarks.metric_short_${metric}`),
  }));
  const hasPoints = visible.some(({ points }) => points.length > 0);
  const hasMetric = (metric: TargetMetric, positive = false) =>
    visible.some(({ points }) =>
      points.some(({ result }) => {
        const value = metricValue(result, metric);
        return value !== null && (value > 0 || !positive);
      })
    );
  const sources = [
    ...new Map(
      visible.flatMap(({ official }) =>
        official ? [[official.url, official.source] as const] : []
      )
    ),
  ];
  const hasSetups = useMemo(() => setupSpans(visible).length > 1, [visible]);
  const empty = {
    title: t('analytics.benchmarks.no_results'),
    description: t('analytics.benchmarks.no_results_hint'),
  };
  const effortFilter = (
    <Select
      mode="multiple"
      ariaLabel={t('analytics.benchmarks.effort')}
      value={efforts}
      onChange={setEfforts}
      allOptionLabel={t('analytics.benchmarks.all_efforts')}
      selectionLabel={joinLabels}
      searchPlaceholder={t('analytics.benchmarks.filter_search')}
      emptyLabel={t('analytics.benchmarks.filter_empty')}
      options={EFFORT_ORDER.filter((effort) =>
        series.some(({ target }) => target.effort === effort)
      ).map((effort) => ({ value: effort, label: effort }))}
    />
  );
  const rangeFilter = (
    <SegmentedControl
      ariaLabel={t('analytics.benchmarks.range')}
      value={range}
      onChange={setRange}
      options={RESULT_RANGES.map((value) => ({
        value,
        label:
          value === 'all'
            ? t('analytics.benchmarks.range_all')
            : t('analytics.benchmarks.range_days', { n: Number(value) }),
      }))}
    />
  );
  const toggle = (key: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  return (
    <AsyncState
      loading={results.loading && !data}
      error={results.error}
      errorStatus={results.errorStatus}
      retryAt={results.retryAt}
      onRetry={() => void results.refresh()}
    >
      {data && series.length === 0 && (
        <AnalyticsCard>
          <EmptyState
            title={t('analytics.benchmarks.no_models')}
            description={t('analytics.benchmarks.no_models_hint')}
            action={
              <Link className="btn btn-primary" to="/analytics/benchmark-setup">
                {t('analytics.benchmarks.open_setup')}
              </Link>
            }
          />
        </AnalyticsCard>
      )}
      {data && series.length > 0 && (
        <div className={styles.page}>
          {isMobile ? (
            <AnalyticsFilterSheet activeCount={efforts.length > 0 ? 1 : 0}>
              <div className={styles.sheetFields}>
                <div className={styles.field}>
                  <span>{t('analytics.benchmarks.effort')}</span>
                  {effortFilter}
                </div>
                <div className={styles.field}>
                  <span>{t('analytics.benchmarks.range')}</span>
                  {rangeFilter}
                </div>
              </div>
            </AnalyticsFilterSheet>
          ) : (
            <div className={styles.toolbar}>
              <div className={styles.toolbarFilter}>{effortFilter}</div>
              {rangeFilter}
            </div>
          )}
          <div
            className={styles.models}
            role="group"
            aria-label={t('analytics.benchmarks.model')}
            data-filtered={filtered || undefined}
          >
            {summaries.map((summary) => (
              <ModelCard
                key={summary.key}
                summary={summary}
                color={seriesColor(charts.palette, summary.colorIndex)}
                selected={selected.has(summary.key)}
                compact={isMobile}
                onToggle={() => toggle(summary.key)}
                onHoverChange={(active) =>
                  setHoveredModel((current) =>
                    active ? summary.key : current === summary.key ? null : current
                  )
                }
                onFocusChange={(active) =>
                  setFocusedModel((current) =>
                    active ? summary.key : current === summary.key ? null : current
                  )
                }
              />
            ))}
          </div>

          <AnalyticsCard
            title={t('analytics.benchmarks.score_history')}
            extra={
              <div className={styles.chartControls}>
                <SelectionCheckbox
                  checked={showPublic}
                  onChange={setShowPublic}
                  label={t('analytics.benchmarks.show_official')}
                />
              </div>
            }
          >
            <AnalyticsChart
              option={charts.history}
              eventMarkers={{
                axis: historyAxis.markerAxis,
                labelClearance: SETUP_NAME_ROOM,
                events: historyEvents.events,
              }}
              height={340}
              mergeUpdates
              overlay={<ChartZoomControls chart={historyChart} />}
              overlayTop={historyOverlayTop(historyRoom)}
              ariaLabel={t('analytics.benchmarks.score_history')}
              onChartReady={setHistoryChart}
              empty={hasPoints || (showPublic && sources.length > 0) ? undefined : empty}
              description={<ScoreTable series={visible} showPublic={showPublic} />}
            />
            <p className={styles.note}>
              {t('analytics.benchmarks.range_hint')}{' '}
              {hasSetups && `${t('analytics.benchmarks.setup_note')} `}
              {sources.length > 0 && t('analytics.benchmarks.official_note')}
              {sources.map(([url, source]) => (
                <Fragment key={url}>
                  {' '}
                  <a href={url} target="_blank" rel="noreferrer">
                    {t('analytics.benchmarks.source', { source })}
                  </a>
                </Fragment>
              ))}
            </p>
          </AnalyticsCard>

          <AnalyticsCard
            title={t('analytics.benchmarks.tradeoff')}
            extra={
              <div className={styles.chartControls}>
                <SegmentedControl
                  ariaLabel={t('analytics.benchmarks.tradeoff')}
                  value={tradeoff}
                  onChange={setTradeoff}
                  options={metricOptions}
                />
                <SelectionCheckbox
                  checked={logScale}
                  onChange={setLogScale}
                  label={t('analytics.benchmarks.log_scale')}
                />
                <SelectionCheckbox
                  checked={pareto}
                  onChange={setPareto}
                  label={t('analytics.benchmarks.pareto')}
                />
                <SelectionCheckbox
                  checked={showPublic}
                  onChange={setShowPublic}
                  label={t('analytics.benchmarks.show_official')}
                />
              </div>
            }
          >
            <AnalyticsChart
              option={charts.tradeoff}
              height={320}
              ariaLabel={t('analytics.benchmarks.tradeoff')}
              empty={hasMetric(tradeoff, logScale) ? undefined : empty}
            />
            <p className={styles.note}>
              {t('analytics.benchmarks.official_comparison_note')}
              {hasSetups && ` ${t('analytics.benchmarks.setup_current_only')}`}
            </p>
          </AnalyticsCard>

          <AnalyticsCard
            title={t('analytics.benchmarks.trend')}
            extra={
              <div className={styles.chartControls}>
                <SegmentedControl
                  ariaLabel={t('analytics.benchmarks.trend')}
                  value={trend}
                  onChange={setTrend}
                  options={metricOptions}
                />
              </div>
            }
          >
            <AnalyticsChart
              option={charts.trend}
              eventMarkers={{
                axis: historyAxis.markerAxis,
                labelClearance: SETUP_NAME_ROOM,
                events: trendEvents.events,
              }}
              height={320}
              mergeUpdates
              overlay={<ChartZoomControls chart={trendChart} />}
              overlayTop={historyOverlayTop(trendRoom)}
              ariaLabel={t('analytics.benchmarks.trend')}
              onChartReady={setTrendChart}
              empty={hasMetric(trend) ? undefined : empty}
            />
          </AnalyticsCard>

          <ScoreChanges
            series={visible}
            note={hasSetups ? t('analytics.benchmarks.setup_current_only') : ''}
            colorOf={(index) => seriesColor(charts.palette, index)}
          />
          <TaskMatrix
            series={visible}
            titles={data.case_titles}
            view={matrixView}
            onViewChange={setMatrixView}
            target={matrixTarget}
            onTargetChange={setMatrixTarget}
            run={matrixRun}
            onRunChange={setMatrixRun}
            showEarlier={matrixShowEarlier}
            onShowEarlierChange={setMatrixShowEarlier}
          />
        </div>
      )}
    </AsyncState>
  );
}

function ModelCard({
  summary,
  color,
  selected,
  compact,
  onToggle,
  onHoverChange,
  onFocusChange,
}: {
  summary: ModelSummary;
  color: string;
  selected: boolean;
  /** Phone width: the status takes the place of the task count. */
  compact: boolean;
  onToggle: () => void;
  onHoverChange: (active: boolean) => void;
  onFocusChange: (active: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const { target, current, usual, usualRange, change, official } = summary;
  const rate = passRate(current);
  return (
    <button
      type="button"
      className={styles.model}
      style={{ '--model-color': color } as CSSProperties}
      aria-pressed={selected}
      onClick={onToggle}
      onPointerEnter={(event) => {
        if (event.pointerType !== 'touch') onHoverChange(true);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType !== 'touch') onHoverChange(false);
      }}
      onFocus={(event) => {
        if (event.currentTarget.matches(':focus-visible')) onFocusChange(true);
      }}
      onBlur={() => onFocusChange(false)}
    >
      <span className={styles.modelHead}>
        <ModelLogo model={target.model} />
        <strong>{modelDisplayName(target.model)}</strong>
        {!compact && <AssessmentBadge summary={summary} />}
      </span>
      <span className={styles.modelScore}>
        <b>{formatRate(rate)}</b>
        {compact ? (
          <AssessmentBadge summary={summary} />
        ) : (
          current.graded > 0 && (
            <span>
              {current.passed}/{current.graded}
            </span>
          )
        )}
      </span>
      <span className={styles.modelScale} aria-hidden="true">
        <i style={{ width: `${rate ?? 0}%` }} />
        {usualRange && (
          <i
            data-mark="usual"
            style={{ left: `${usualRange[0]}%`, width: `${usualRange[1] - usualRange[0]}%` }}
          />
        )}
        {official && <i data-mark="official" style={{ left: `${official.rate}%` }} />}
      </span>
      <span className={styles.modelMeta}>
        <span
          title={
            usualRange
              ? t('analytics.benchmarks.usual_hint', {
                  low: formatRate(usualRange[0]),
                  high: formatRate(usualRange[1]),
                })
              : undefined
          }
        >
          <i data-mark="usual" aria-hidden="true" />
          {t('analytics.benchmarks.usual')} <b>{formatRate(usual)}</b>
          {change !== null && !compact && (
            <span>({formatChange(change, i18n.resolvedLanguage)})</span>
          )}
        </span>
        <span
          title={
            official
              ? t('analytics.benchmarks.official_hint', {
                  efforts: official.efforts.join(', '),
                  source: official.sources.join(', '),
                })
              : undefined
          }
        >
          <i data-mark="official" aria-hidden="true" />
          {t('analytics.benchmarks.official')} <b>{formatRate(official?.rate ?? null)}</b>
        </span>
      </span>
    </button>
  );
}

function ScoreTable({ series, showPublic }: { series: TargetSeries[]; showPublic: boolean }) {
  const { t, i18n } = useTranslation();
  const published = new Intl.DateTimeFormat(i18n.resolvedLanguage, { dateStyle: 'medium' });
  return (
    <table>
      <caption>{t('analytics.benchmarks.score_history')}</caption>
      <thead>
        <tr>
          <th scope="col">{t('analytics.benchmarks.model')}</th>
          <th scope="col">{t('analytics.benchmarks.started')}</th>
          <th scope="col">{t('analytics.benchmarks.tasks_used')}</th>
          <th scope="col">{t('analytics.benchmarks.result')}</th>
          {METRICS.map((metric) => (
            <th key={metric} scope="col">
              {t(`analytics.benchmarks.metric_${metric}`)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {series.flatMap(({ target, points }) =>
          points.map(({ set, result }) => (
            <tr key={`${target.id}:${set.id}`}>
              <th scope="row">{targetName(target)}</th>
              <td>{formatDateTime(set.started_at, i18n.resolvedLanguage)}</td>
              <td>
                {t('analytics.benchmarks.setup_name', { suite: suiteName(set), n: set.task_count })}
              </td>
              <td>{formatRate(passRate(result))}</td>
              {METRICS.map((metric) => {
                const value = metricValue(result, metric);
                return (
                  <td key={metric}>
                    {value === null ? '—' : formatMetric(metric, value, i18n.resolvedLanguage)}
                  </td>
                );
              })}
            </tr>
          ))
        )}
        {showPublic &&
          series.flatMap(({ target, official }) =>
            official
              ? [
                  <tr key={`${target.id}:official`}>
                    <th scope="row">
                      {t('analytics.benchmarks.official_point_label', {
                        model: modelDisplayName(target.model),
                        effort: target.effort,
                      })}
                      . {t('analytics.benchmarks.source', { source: official.source })}
                    </th>
                    <td>
                      {official.date
                        ? published.format(new Date(`${official.date}T12:00:00`))
                        : '—'}
                    </td>
                    <td>
                      {t(
                        official.same_tasks
                          ? 'analytics.benchmarks.official_same_tasks'
                          : 'analytics.benchmarks.official_tasks',
                        { n: official.tasks }
                      )}
                    </td>
                    <td>{formatRate(official.pass_rate * 100)}</td>
                    {METRICS.map((metric) => (
                      <td key={metric}>—</td>
                    ))}
                  </tr>,
                ]
              : []
          )}
      </tbody>
    </table>
  );
}

function ScoreChanges({
  series,
  note,
  colorOf,
}: {
  series: TargetSeries[];
  note: string;
  colorOf: (index: number) => string;
}) {
  const { t, i18n } = useTranslation();
  const rows = useMemo(() => scoreChanges(series), [series]);
  if (rows.length === 0) return null;
  const date = new Intl.DateTimeFormat(i18n.resolvedLanguage, { month: 'short', day: 'numeric' });
  return (
    <AnalyticsCard title={t('analytics.benchmarks.score_change')}>
      <p className={styles.lead}>
        {t('analytics.benchmarks.score_change_hint')} {note}
      </p>
      <ul className={styles.changes}>
        {rows.map(({ key, target, colorIndex, first, latest, change }) => (
          <li key={key} style={{ '--model-color': colorOf(colorIndex) } as CSSProperties}>
            <span className={styles.barName}>
              <ModelLogo model={target.model} size={16} />
              <strong>{modelDisplayName(target.model)}</strong>
            </span>
            <span className={styles.changeBars}>
              {[
                { name: 'first', moment: first },
                { name: 'latest', moment: latest },
              ].map(
                ({ name, moment }) =>
                  moment && (
                    <span key={name} data-moment={name}>
                      <small>
                        {t(`analytics.benchmarks.score_${name}`)}
                        {' · '}
                        {[
                          ...new Set(moment.dates.map((value) => date.format(new Date(value)))),
                        ].join(' – ')}
                      </small>
                      <span className={styles.changeTrack} aria-hidden="true">
                        <i style={{ width: `${moment.rate}%` }} />
                      </span>
                      <b>{formatRate(moment.rate)}</b>
                    </span>
                  )
              )}
            </span>
            <b>{formatChange(change, i18n.resolvedLanguage)}</b>
          </li>
        ))}
      </ul>
    </AnalyticsCard>
  );
}

type MatrixView = 'runs' | 'models';
/** More runs than this no longer fit beside the task names. */
const RUN_COLUMNS = 12;

/** Results of every task, for one model over its runs or for all models in one run. */
function TaskMatrix({
  series,
  titles,
  view,
  onViewChange,
  target,
  onTargetChange,
  run,
  onRunChange,
  showEarlier,
  onShowEarlierChange,
}: {
  series: TargetSeries[];
  titles: Record<string, string>;
  view: MatrixView;
  onViewChange: (next: MatrixView) => void;
  target: string;
  onTargetChange: (next: string) => void;
  run: string;
  onRunChange: (next: string) => void;
  showEarlier: boolean;
  onShowEarlierChange: (next: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const scored = series.filter(({ points }) => points.length > 0);
  const current = scored.find((entry) => entry.target.id === target) ?? scored[0];
  const runs = [
    ...new Map(scored.flatMap(({ points }) => points.map(({ set }) => [set.id, set]))).values(),
  ].sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at));
  const chosenRun = runs.find(({ id }) => id === run);
  const columns: TargetPoint[] =
    view === 'runs'
      ? (current?.points.slice(-RUN_COLUMNS) ?? [])
      : scored.flatMap(({ points }) =>
          (chosenRun
            ? points.filter(({ set }) => set.id === chosenRun.id)
            : points.filter(({ set }) => setupKey(set) === setupKey(runs[0]))
          ).slice(-1)
        );
  const matrix = buildCaseMatrix(columns);
  if (!current || matrix.rows.length === 0) return null;
  const earlier = matrix.rows.filter((row) => row.earlier).length;
  const rows = showEarlier ? matrix.rows : matrix.rows.filter((row) => !row.earlier);
  const date = new Intl.DateTimeFormat(i18n.resolvedLanguage, { month: 'short', day: 'numeric' });
  const fullDate = new Intl.DateTimeFormat(i18n.resolvedLanguage, { dateStyle: 'medium' });
  return (
    <AnalyticsCard
      title={t('analytics.benchmarks.tasks')}
      extra={
        <div className={styles.chartControls}>
          <SegmentedControl
            ariaLabel={t('analytics.benchmarks.matrix_columns')}
            value={view}
            onChange={onViewChange}
            options={[
              { value: 'runs', label: t('analytics.benchmarks.matrix_runs') },
              { value: 'models', label: t('analytics.benchmarks.matrix_models') },
            ]}
          />
          {view === 'runs' ? (
            <Select
              fullWidth={false}
              dropdownMinWidth={220}
              ariaLabel={t('analytics.benchmarks.model')}
              value={current.target.id}
              onChange={onTargetChange}
              options={scored.map((entry) => ({
                value: entry.target.id,
                label: targetName(entry.target),
              }))}
            />
          ) : (
            <Select
              fullWidth={false}
              dropdownMinWidth={220}
              ariaLabel={t('analytics.benchmarks.matrix_run')}
              value={chosenRun?.id ?? ''}
              onChange={onRunChange}
              options={[
                { value: '', label: t('analytics.benchmarks.matrix_latest') },
                ...runs.map((set) => ({
                  value: set.id,
                  label: formatDateTime(set.started_at, i18n.resolvedLanguage),
                  description: t('analytics.benchmarks.setup_name', {
                    suite: suiteName(set),
                    n: set.task_count,
                  }),
                })),
              ]}
            />
          )}
        </div>
      }
    >
      <p className={styles.lead}>
        {t(
          view === 'runs'
            ? 'analytics.benchmarks.tasks_hint'
            : 'analytics.benchmarks.tasks_hint_models'
        )}
      </p>
      <div className={styles.matrixScroll}>
        <table className={styles.matrix}>
          <thead>
            <tr>
              <th scope="col">{t('analytics.benchmarks.task')}</th>
              {columns.map(({ set, result }) =>
                view === 'runs' ? (
                  <th key={set.id} scope="col">
                    {date.format(new Date(set.started_at))}
                  </th>
                ) : (
                  <th key={result.target.id} scope="col" className={styles.matrixModel}>
                    <ModelLogo model={result.target.model} size={16} />
                    <span>{modelDisplayName(result.target.model)}</span>
                    <small>
                      {[result.target.effort, ...(result.target.providers ?? [])].join(' · ')}
                    </small>
                  </th>
                )
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const { owner, repository, commit } = describeCase(row.name);
              const lastRun = columns
                .filter((_, index) => row.cells[index])
                .map(({ set }) => set)
                .sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at))
                .pop();
              const about = [
                titles[row.name] ?? row.name,
                ...(owner
                  ? [`${t('analytics.benchmarks.repository')}: ${owner}/${repository}`]
                  : []),
                ...(lastRun
                  ? [
                      `${t('analytics.benchmarks.last_tested')}: ${fullDate.format(new Date(lastRun.started_at))}`,
                    ]
                  : []),
              ].join('\n');
              return (
                <tr key={row.name}>
                  <th scope="row" title={about}>
                    {repository} <small>{commit}</small>
                  </th>
                  {row.cells.map((cell, index) => {
                    const rate = cell ? passRate(cell) : null;
                    const { set, result } = columns[index];
                    return (
                      <td key={`${set.id}:${result.target.id}`}>
                        <span
                          className={styles.cell}
                          title={
                            cell
                              ? [
                                  targetName(result.target),
                                  fullDate.format(new Date(set.started_at)),
                                  `${t('analytics.benchmarks.passed')}: ${cell.passed}/${cell.graded}`,
                                  ...(cell.invalid > 0
                                    ? [
                                        `${t('analytics.benchmarks.result_invalid')}: ${cell.invalid}`,
                                        ...Object.entries(cell.invalid_reasons ?? {})
                                          .filter(([, count]) => count > 0)
                                          .map(
                                            ([reason, count]) =>
                                              `${t(`analytics.benchmarks.reason_${reason}`, {
                                                defaultValue: reason.replace(/_/g, ' '),
                                              })}: ${count}`
                                          ),
                                      ]
                                    : []),
                                ].join('\n')
                              : undefined
                          }
                          data-level={
                            rate === null
                              ? 'none'
                              : rate === 100
                                ? 'all'
                                : rate === 0
                                  ? 'zero'
                                  : 'some'
                          }
                        >
                          {cell && cell.graded > 0 ? `${cell.passed}/${cell.graded}` : '—'}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {earlier > 0 && (
        <Button variant="ghost" size="sm" onClick={() => onShowEarlierChange(!showEarlier)}>
          {showEarlier
            ? t('analytics.benchmarks.matrix_hide_earlier')
            : t('analytics.benchmarks.matrix_show_earlier', { n: earlier })}
        </Button>
      )}
    </AnalyticsCard>
  );
}
