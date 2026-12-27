import { useMemo, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { EmptyState } from '@/components/ui/EmptyState';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Select } from '@/components/ui/Select';
import { SelectionCheckbox } from '@/components/ui/SelectionCheckbox';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { benchmarksApi } from '@/services/api';
import { useThemeStore } from '@/stores';
import { AnalyticsCard } from '../../components/AnalyticsCard';
import { AnalyticsChart } from '../../components/AnalyticsChart';
import { AnalyticsFilterSheet } from '../../components/AnalyticsFilterSheet';
import { AsyncState } from '../../components/AnalyticsShared';
import { formatDateTime } from '../../components/analyticsFormatting';
import { currentAnalyticsPalette } from '../../components/chartTheme';
import { useAnalyticsLoad } from '../../useAnalyticsLoad';
import { AssessmentBadge, ModelLogo } from './BenchmarkBits';
import { useBenchmarkResultsRefresh } from './useBenchmarkResultsRefresh';
import {
  edgeToEdge,
  formatMetric,
  formatRate,
  metricHistoryOption,
  scoreHistoryOption,
  seriesColor,
  tradeoffOption,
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
  summarizeModels,
  targetName,
  type ModelSummary,
  type ResultRange,
  type TargetMetric,
  type TargetSeries,
} from './benchmarkModel';
import styles from './Benchmarks.module.scss';

const METRICS: readonly TargetMetric[] = ['cost', 'time', 'output', 'tokens'];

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
  const [range, setRange] = useState<ResultRange>('90');
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [efforts, setEfforts] = useState<string[]>([]);
  const [showPublic, setShowPublic] = useState(true);
  const [tradeoff, setTradeoff] = useState<TargetMetric>('cost');
  const [logScale, setLogScale] = useState(true);
  const [pareto, setPareto] = useState(false);
  const [trend, setTrend] = useState<TargetMetric>('output');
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
  const visible = useMemo(() => {
    const chosen = listed.filter(({ target }) => selected.has(modelKey(target)));
    return chosen.length > 0 ? chosen : listed;
  }, [listed, selected]);
  const filtered = summaries.some(({ key }) => selected.has(key));
  const charts = useMemo(() => {
    // The palette comes from CSS, so it must be read again when the theme changes.
    const context = {
      t,
      locale,
      palette: theme ? currentAnalyticsPalette() : null,
      publicSource: data?.public_source,
      compact: isMobile,
    };
    const fit = (option: ReturnType<typeof edgeToEdge>) =>
      isMobile ? edgeToEdge(option, context.palette) : option;
    return {
      palette: context.palette,
      history: fit(scoreHistoryOption(visible, showPublic, context)),
      tradeoff: fit(tradeoffOption(visible, tradeoff, logScale, pareto, showPublic, context)),
      trend: fit(metricHistoryOption(visible, trend, context)),
    };
  }, [
    isMobile,
    data?.public_source,
    visible,
    showPublic,
    tradeoff,
    logScale,
    pareto,
    trend,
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
  const hasPublic = visible.some(({ publicScores }) => publicScores.length > 0);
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
              />
            ))}
          </div>

          <AnalyticsCard
            title={t('analytics.benchmarks.score_history')}
            extra={
              <SelectionCheckbox
                checked={showPublic}
                onChange={setShowPublic}
                label={t('analytics.benchmarks.show_official')}
              />
            }
          >
            <AnalyticsChart
              option={charts.history}
              height={340}
              ariaLabel={t('analytics.benchmarks.score_history')}
              empty={hasPoints || (showPublic && hasPublic) ? undefined : empty}
              description={<ScoreTable series={visible} />}
            />
            <p className={styles.note}>
              {t('analytics.benchmarks.range_hint')}{' '}
              {t('analytics.benchmarks.official_note', { n: data.public_suite_tasks })}{' '}
              <a href={data.public_source_url} target="_blank" rel="noreferrer">
                {t('analytics.benchmarks.source', { source: data.public_source })}
              </a>
              {data.public_fetched_at &&
                ` · ${t('analytics.benchmarks.fetched', {
                  time: formatDateTime(data.public_fetched_at, locale),
                })}`}
              {data.public_error && ` · ${t('analytics.benchmarks.fetch_failed')}`}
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
            <p className={styles.note}>{t('analytics.benchmarks.official_comparison_note')}</p>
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
              height={320}
              ariaLabel={t('analytics.benchmarks.trend')}
              empty={hasMetric(trend) ? undefined : empty}
            />
          </AnalyticsCard>

          <ScoreChanges series={visible} colorOf={(index) => seriesColor(charts.palette, index)} />
          <TaskMatrix series={visible} titles={data.case_titles} />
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
}: {
  summary: ModelSummary;
  color: string;
  selected: boolean;
  /** Phone width: the status takes the place of the task count. */
  compact: boolean;
  onToggle: () => void;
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
              ? t('analytics.benchmarks.official_hint', { efforts: official.efforts.join(', ') })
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

function ScoreTable({ series }: { series: TargetSeries[] }) {
  const { t, i18n } = useTranslation();
  return (
    <table>
      <caption>{t('analytics.benchmarks.score_history')}</caption>
      <thead>
        <tr>
          <th scope="col">{t('analytics.benchmarks.model')}</th>
          <th scope="col">{t('analytics.benchmarks.started')}</th>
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
      </tbody>
    </table>
  );
}

function ScoreChanges({
  series,
  colorOf,
}: {
  series: TargetSeries[];
  colorOf: (index: number) => string;
}) {
  const { t, i18n } = useTranslation();
  const rows = useMemo(() => scoreChanges(series), [series]);
  if (rows.length === 0) return null;
  const date = new Intl.DateTimeFormat(i18n.resolvedLanguage, { month: 'short', day: 'numeric' });
  return (
    <AnalyticsCard title={t('analytics.benchmarks.score_change')}>
      <p className={styles.lead}>{t('analytics.benchmarks.score_change_hint')}</p>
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

function TaskMatrix({
  series,
  titles,
}: {
  series: TargetSeries[];
  titles: Record<string, string>;
}) {
  const { t, i18n } = useTranslation();
  const [selected, setSelected] = useState('');
  const scored = series.filter(({ points }) => points.length > 0);
  const current = scored.find(({ target }) => target.id === selected) ?? scored[0];
  const matrix = current && buildCaseMatrix(current.points);
  if (!current || !matrix || matrix.rows.length === 0) return null;
  const date = new Intl.DateTimeFormat(i18n.resolvedLanguage, { month: 'short', day: 'numeric' });
  const fullDate = new Intl.DateTimeFormat(i18n.resolvedLanguage, { dateStyle: 'medium' });
  return (
    <AnalyticsCard
      title={t('analytics.benchmarks.tasks')}
      extra={
        <Select
          fullWidth={false}
          dropdownMinWidth={220}
          ariaLabel={t('analytics.benchmarks.model')}
          value={current.target.id}
          onChange={setSelected}
          options={scored.map(({ target }) => ({ value: target.id, label: targetName(target) }))}
        />
      }
    >
      <p className={styles.lead}>{t('analytics.benchmarks.tasks_hint')}</p>
      <div className={styles.matrixScroll}>
        <table className={styles.matrix}>
          <thead>
            <tr>
              <th scope="col">{t('analytics.benchmarks.task')}</th>
              {matrix.sets.map((set) => (
                <th key={set.id} scope="col">
                  {date.format(new Date(set.started_at))}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {matrix.rows.map((row) => {
              const { owner, repository, commit } = describeCase(row.name);
              const lastRun = matrix.sets.filter((_, index) => row.cells[index]).pop();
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
                    return (
                      <td key={matrix.sets[index].id}>
                        <span
                          className={styles.cell}
                          title={
                            cell
                              ? [
                                  fullDate.format(new Date(matrix.sets[index].started_at)),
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
    </AnalyticsCard>
  );
}
