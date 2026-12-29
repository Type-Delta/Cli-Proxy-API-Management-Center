import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { Link } from 'react-router-dom';
import { IconAlertTriangle } from '@/components/ui/icons';
import { Pagination } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { Sheet } from '@/components/ui/Sheet';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/Table';
import { analyticsApi, benchmarksApi } from '@/services/api';
import type { BenchmarkLogEntry } from '@/types';
import { AnalyticsFilterSheet } from '../../components/AnalyticsFilterSheet';
import { AnalyticsCard } from '../../components/AnalyticsCard';
import { AsyncState } from '../../components/AnalyticsShared';
import {
  formatCompactTokens,
  formatCost,
  formatDateTime,
  formatNumber,
  formatPercent,
  formatSplitDuration,
} from '../../components/analyticsFormatting';
import { useAnalyticsLoad } from '../../useAnalyticsLoad';
import detailStyles from '../events/EventDetail.module.scss';
import { Fact, StatusPill, type PillTone } from '../events/EventDetailParts';
import { ModelLogo } from './BenchmarkBits';
import { TelemetryResourceCharts } from './BenchmarkResources';
import { formatMemoryGb } from './benchmarkCharts';
import { describeCase, modelDisplayName, targetName } from './benchmarkModel';
import {
  readBenchmarkLogsState,
  useBenchmarkTabPersistence,
  writeBenchmarkLogsState,
} from './benchmarkStorage';
import styles from './Benchmarks.module.scss';

const PAGE_SIZE = 50;
const RESULT_FILTERS = [
  'pass',
  'fail',
  'invalid',
  'skipped',
  'running',
  'stopped',
  'retried',
  'flagged',
] as const;
const RESULT_TONE: Record<BenchmarkLogEntry['result'], PillTone> = {
  pass: 'success',
  fail: 'failure',
  invalid: 'warning',
  running: 'neutral',
  stopped: 'neutral',
  skipped: 'neutral',
};
const HARNESS_NAMES = {
  'claude-code': 'Claude Code',
  codex: 'Codex CLI',
  'antigravity-cli': 'Antigravity CLI',
} as const;

const entryCost = (entry: BenchmarkLogEntry) =>
  entry.usage && entry.usage.cost_nano_usd !== null ? entry.usage.cost_nano_usd / 1e9 : null;

export function BenchmarkLogs() {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage;
  const [initialState] = useState(readBenchmarkLogsState);
  const [page, setPage] = useState(initialState.page);
  const [setId, setSetId] = useState(initialState.setId);
  const [targetId, setTargetId] = useState(initialState.targetId);
  const [result, setResult] = useState(initialState.result);
  const [selected, setSelected] = useState<BenchmarkLogEntry | null>(null);
  const logs = useAnalyticsLoad(
    () =>
      benchmarksApi.logs({
        page,
        page_size: PAGE_SIZE,
        set_id: setId,
        target_id: targetId,
        result,
      }),
    `benchmark-logs:${page}:${setId}:${targetId}:${result}`
  );
  useBenchmarkTabPersistence('benchmark-logs', Boolean(logs.data));
  useEffect(() => {
    writeBenchmarkLogsState({ page, setId, targetId, result });
  }, [page, setId, targetId, result]);
  const results = useAnalyticsLoad(() => benchmarksApi.results(), 'benchmark-logs-sets');
  const data = logs.data;
  const isMobile = useMediaQuery('(max-width: 768px)');
  // Without the year, the model still fits beside the date and result.
  const shortDate = new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  const totalPages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE));
  // Refreshes can shrink a filtered list, such as running tasks, below the open page.
  useEffect(() => {
    if (data && page > totalPages) setPage(totalPages);
  }, [data, page, totalPages]);
  const filter = (apply: (value: string) => void) => (value: string) => {
    apply(value);
    setPage(1);
  };
  const sets = useMemo(() => [...(results.data?.sets ?? [])].reverse(), [results.data]);

  const filters = (
    <div className={styles.filters}>
      <Select
        ariaLabel={t('analytics.benchmarks.run')}
        value={setId}
        onChange={filter(setSetId)}
        options={[
          { value: '', label: t('analytics.benchmarks.all_runs') },
          ...sets.map((set) => ({
            value: set.id,
            label: formatDateTime(set.started_at, locale),
            description: `${t(`analytics.benchmarks.trigger_${set.trigger}`)} · ${t(`analytics.benchmarks.state_${set.state}`)}`,
          })),
        ]}
      />
      <Select
        ariaLabel={t('analytics.benchmarks.model')}
        value={targetId}
        onChange={filter(setTargetId)}
        options={[
          { value: '', label: t('analytics.benchmarks.all_models') },
          ...(results.data?.targets ?? []).map(({ target }) => ({
            value: target.id,
            label: targetName(target),
          })),
        ]}
      />
      <Select
        ariaLabel={t('analytics.benchmarks.result')}
        value={result}
        onChange={filter(setResult)}
        options={[
          { value: '', label: t('analytics.benchmarks.all_results') },
          ...RESULT_FILTERS.map((value) => ({
            value,
            label: t(`analytics.benchmarks.result_${value}`),
          })),
        ]}
      />
    </div>
  );

  return (
    <div className={styles.page}>
      {isMobile ? (
        <AnalyticsFilterSheet activeCount={[setId, targetId, result].filter(Boolean).length}>
          {filters}
        </AnalyticsFilterSheet>
      ) : (
        filters
      )}
      <AsyncState
        loading={logs.loading && !data}
        error={logs.error}
        errorStatus={logs.errorStatus}
        retryAt={logs.retryAt}
        onRetry={() => void logs.refresh()}
      >
        {data && (
          <AnalyticsCard>
            <dl className={styles.totals}>
              <Total
                label={t('analytics.benchmarks.tries')}
                value={formatNumber(data.total, locale)}
              />
              <Total
                label={t('analytics.benchmarks.metric_total_cost')}
                value={formatCost(data.totals.cost_usd, locale)}
              />
              <Total
                label={t('analytics.benchmarks.metric_total_tokens')}
                value={formatCompactTokens(data.totals.tokens, locale).text}
              />
              <Total
                label={t('analytics.benchmarks.requests')}
                value={formatNumber(data.totals.requests, locale)}
              />
              <Total
                label={t('analytics.benchmarks.pass_fail_invalid')}
                value={`${data.totals.passed} / ${data.totals.failed} / ${data.totals.invalid}`}
              />
            </dl>
            <Table className={styles.logTable}>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('analytics.benchmarks.started')}</TableHead>
                  <TableHead>{t('analytics.benchmarks.result')}</TableHead>
                  <TableHead>{t('analytics.benchmarks.model')}</TableHead>
                  <TableHead>{t('analytics.benchmarks.cli')}</TableHead>
                  <TableHead>{t('analytics.benchmarks.task')}</TableHead>
                  <TableHead>{t('analytics.benchmarks.duration')}</TableHead>
                  <TableHead>{t('analytics.benchmarks.metric_short_tokens')}</TableHead>
                  <TableHead>{t('analytics.benchmarks.metric_short_cost')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.entries.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={8}>{t('analytics.benchmarks.no_logs')}</TableCell>
                  </TableRow>
                )}
                {data.entries.map((entry) => {
                  const task = describeCase(entry.case);
                  return (
                    <TableRow
                      key={entry.id}
                      className={styles.logRow}
                      tabIndex={0}
                      onClick={() => setSelected(entry)}
                      onKeyDown={(event) => {
                        if (event.key !== 'Enter' && event.key !== ' ') return;
                        event.preventDefault();
                        setSelected(entry);
                      }}
                    >
                      <TableCell>
                        {isMobile
                          ? shortDate.format(new Date(entry.started_at))
                          : formatDateTime(entry.started_at, locale)}
                      </TableCell>
                      <TableCell>
                        <ResultPill entry={entry} />
                      </TableCell>
                      <TableCell>
                        <span className={styles.barName}>
                          <ModelLogo model={entry.target.model} size={16} />
                          {modelDisplayName(entry.target.model)}
                          <span className={styles.effort}>{entry.target.effort}</span>
                        </span>
                      </TableCell>
                      <TableCell>
                        {HARNESS_NAMES[entry.target.harness]} {entry.cli_version}
                      </TableCell>
                      <TableCell>
                        {entry.case ? task.repository : t('analytics.benchmarks.remaining_tasks')}{' '}
                        <small>{task.commit}</small>
                      </TableCell>
                      <TableCell>
                        {entry.agent_ms > 0 ? formatSplitDuration(entry.agent_ms, locale) : '—'}
                      </TableCell>
                      <TableCell>
                        {entry.usage
                          ? formatCompactTokens(entry.usage.total_tokens, locale).text
                          : '—'}
                      </TableCell>
                      <TableCell>{formatCost(entryCost(entry), locale)}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            {totalPages > 1 && (
              <div className={styles.pagination}>
                <Pagination
                  currentPage={page}
                  totalPages={totalPages}
                  onPageChange={setPage}
                  pageLabel={`${page} / ${totalPages}`}
                  previousLabel={t('analytics.benchmarks.previous_page')}
                  nextLabel={t('analytics.benchmarks.next_page')}
                  ariaLabel={t('analytics.benchmarks.pages')}
                />
              </div>
            )}
          </AnalyticsCard>
        )}
      </AsyncState>
      <LogSheet
        titles={results.data?.case_titles ?? {}}
        entry={selected}
        onClose={() => setSelected(null)}
      />
    </div>
  );
}

const Total = ({ label, value }: { label: string; value: string }) => (
  <div>
    <dt>{label}</dt>
    <dd>{value}</dd>
  </div>
);

/** The result, with the reason and other marks on a second line so the column stays narrow. */
function ResultPill({ entry }: { entry: BenchmarkLogEntry }) {
  const { t } = useTranslation();
  const reason =
    entry.reason &&
    t(`analytics.benchmarks.reason_${entry.reason}`, {
      defaultValue: entry.reason.replace(/_/g, ' '),
    });
  const flagged = Boolean(entry.findings?.length);
  return (
    <span className={styles.resultStatus}>
      <StatusPill
        tone={RESULT_TONE[entry.result]}
        value={t(`analytics.benchmarks.result_${entry.result}`)}
      />
      {(reason || entry.postponed) && (
        <span
          className={styles.resultReason}
          title={entry.postponed ? t('analytics.benchmarks.postponed_hint') : undefined}
        >
          {[reason, entry.postponed && t('analytics.benchmarks.postponed')]
            .filter(Boolean)
            .join(' · ')}
        </span>
      )}
      {flagged && (
        <span className={styles.flagged} title={t('analytics.benchmarks.flagged_hint')}>
          <IconAlertTriangle size={12} aria-hidden />
          {t('analytics.benchmarks.result_flagged')}
        </span>
      )}
    </span>
  );
}

function LogSheet({
  entry,
  titles,
  onClose,
}: {
  entry: BenchmarkLogEntry | null;
  titles: Record<string, string>;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage;
  // Keeps the content while the sheet plays its closing animation.
  const [shown, setShown] = useState(entry);
  if (entry && entry !== shown) setShown(entry);
  const providers = useAnalyticsLoad(
    () => analyticsApi.providers(),
    'benchmark-log-credentials',
    Boolean(entry?.usage?.credential_ids?.length)
  );
  const labels = useMemo(
    () =>
      new Map(
        (providers.data ?? []).flatMap((provider) =>
          (provider.credential_rows ?? []).map(
            (row) => [row.credential_id, row.display_name || ''] as const
          )
        )
      ),
    [providers.data]
  );
  // The list never carries sample arrays. Opening one try is the point at which its full
  // telemetry record is fetched.
  const telemetry = useAnalyticsLoad(
    () => benchmarksApi.telemetry(shown?.id ?? ''),
    `benchmark-log-telemetry:${shown?.id ?? ''}`,
    Boolean(entry?.has_telemetry)
  );
  if (!shown) return null;
  const loadedTelemetry = telemetry.data?.id === shown.id ? telemetry.data : null;
  const { usage, target } = shown;
  const { owner, repository } = describeCase(shown.case);
  const tokens = (value: number) => formatNumber(value, locale);
  const startedAt = Date.parse(shown.started_at);
  const eventRange = new URLSearchParams({
    session_id: shown.session_id,
    range: 'custom',
    start: new Date(startedAt - 60_000).toISOString(),
    end: new Date(
      (shown.ended_at ? Date.parse(shown.ended_at) : startedAt) + 3_600_000
    ).toISOString(),
  });
  return (
    <Sheet
      open={Boolean(entry)}
      onClose={onClose}
      size="lg"
      eyebrow={t('analytics.benchmarks.task')}
      title={targetName(target)}
      description={formatDateTime(shown.started_at, locale)}
    >
      <div className={detailStyles.stack}>
        <div className={detailStyles.statusStrip}>
          <ResultPill entry={shown} />
          {shown.case && (
            <StatusPill
              caption={t('analytics.benchmarks.repeat_try')}
              value={`${shown.repeat} / ${shown.try}`}
            />
          )}
          <StatusPill
            caption={t('analytics.benchmarks.trigger')}
            value={t(`analytics.benchmarks.trigger_${shown.trigger}`)}
          />
          {shown.retried && (
            <StatusPill
              value={t('analytics.benchmarks.retried')}
              title={t('analytics.benchmarks.retried_hint')}
              tone="warning"
            />
          )}
        </div>
        <Section title={t('analytics.benchmarks.task')}>
          {!shown.case && (
            <p className={styles.taskTitle}>{t('analytics.benchmarks.skipped_hint')}</p>
          )}
          {titles[shown.case] && <p className={styles.taskTitle}>{titles[shown.case]}</p>}
          {shown.detail && (
            <p className={styles.runnerDetail}>
              <strong>{t('analytics.benchmarks.runner_detail')}</strong> {shown.detail}
            </p>
          )}
          <dl className={detailStyles.factGrid}>
            <Fact
              label={t('analytics.benchmarks.repository')}
              value={owner ? `${owner}/${repository}` : repository}
            />
            <Fact
              label={t('analytics.benchmarks.run')}
              value={shown.set_id}
              mono
              copyValue={shown.set_id}
            />
            <Fact
              label={t('analytics.benchmarks.task_id')}
              value={shown.case}
              mono
              wide
              copyValue={shown.case}
            />
          </dl>
        </Section>
        {shown.case && shown.ended_at && (
          <Section title={t('analytics.benchmarks.answer_check')}>
            {shown.findings?.length ? (
              <>
                <p className={styles.note}>{t('analytics.benchmarks.flagged_hint')}</p>
                <ul className={styles.findings}>
                  {shown.findings.map((finding) => (
                    <li key={finding.kind}>
                      <strong>
                        {t(`analytics.benchmarks.finding_${finding.kind}`)}
                        {finding.count > 1 && ` × ${formatNumber(finding.count, locale)}`}
                      </strong>
                      <code>{finding.example}</code>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className={styles.note}>
                {t(
                  shown.findings
                    ? 'analytics.benchmarks.answer_check_clean'
                    : 'analytics.benchmarks.answer_check_missing'
                )}
              </p>
            )}
          </Section>
        )}
        <Section title={t('analytics.benchmarks.model_and_cli')}>
          <dl className={detailStyles.factGrid}>
            <Fact label={t('analytics.benchmarks.requested_model')} value={target.model} mono />
            <Fact
              label={t('analytics.benchmarks.used_models')}
              value={usage?.models?.join(', ')}
              mono
            />
            <Fact label={t('analytics.benchmarks.effort')} value={target.effort} />
            <Fact
              label={t('analytics.benchmarks.provider')}
              value={target.providers?.join(', ') || t('analytics.benchmarks.any_provider')}
            />
            <Fact
              label={t('analytics.benchmarks.cli')}
              value={`${HARNESS_NAMES[target.harness]} ${shown.cli_version}`}
            />
            <Fact
              label={t('analytics.benchmarks.credentials_used')}
              value={usage?.credential_ids
                ?.map((id) => labels.get(id) || id.slice(0, 12))
                .join(', ')}
            />
          </dl>
        </Section>
        <Section title={t('analytics.benchmarks.usage')}>
          <dl className={detailStyles.factGrid}>
            <Fact
              label={t('analytics.benchmarks.duration')}
              value={shown.agent_ms > 0 ? formatSplitDuration(shown.agent_ms, locale) : null}
            />
            <Fact
              label={t('analytics.benchmarks.metric_total_cost')}
              value={formatCost(entryCost(shown), locale)}
            />
            <Fact
              label={t('analytics.benchmarks.requests')}
              value={usage && tokens(usage.requests)}
            />
            <Fact
              label={t('analytics.benchmarks.failed_requests')}
              value={usage && tokens(usage.failed_requests)}
            />
            <Fact
              label={t('analytics.benchmarks.metric_total_tokens')}
              value={usage && tokens(usage.total_tokens)}
            />
            <Fact
              label={t('analytics.benchmarks.input_tokens')}
              value={usage && tokens(usage.input_tokens)}
            />
            <Fact
              label={t('analytics.benchmarks.cached_tokens')}
              value={usage && tokens(usage.cached_tokens)}
            />
            <Fact
              label={t('analytics.benchmarks.output_tokens')}
              value={usage && tokens(usage.output_tokens)}
            />
            <Fact
              label={t('analytics.benchmarks.reasoning_tokens')}
              value={usage && tokens(usage.reasoning_tokens)}
            />
          </dl>
        </Section>
        <Section title={t('analytics.benchmarks.resources')}>
          {shown.resources ? (
            <dl className={detailStyles.factGrid}>
              <Fact
                label={t('analytics.benchmarks.average_cpu')}
                value={formatPercent(shown.resources.avg_cpu_percent, locale)}
              />
              <Fact
                label={t('analytics.benchmarks.peak_cpu')}
                value={formatPercent(shown.resources.peak_cpu_percent, locale)}
              />
              <Fact
                label={t('analytics.benchmarks.average_memory')}
                value={t('analytics.benchmarks.memory_value', {
                  value: formatMemoryGb(shown.resources.avg_memory_mb, locale),
                })}
              />
              <Fact
                label={t('analytics.benchmarks.peak_memory')}
                value={t('analytics.benchmarks.memory_value', {
                  value: formatMemoryGb(shown.resources.peak_memory_mb, locale),
                })}
              />
              <Fact
                label={t('analytics.benchmarks.resource_samples')}
                value={formatNumber(shown.resources.samples, locale)}
              />
            </dl>
          ) : (
            <p className={styles.note}>{t('analytics.benchmarks.no_task_resources')}</p>
          )}
          {shown.has_telemetry ? (
            telemetry.loading && !loadedTelemetry ? (
              <p className={styles.note} role="status">
                {t('analytics.benchmarks.loading_telemetry')}
              </p>
            ) : telemetry.error ? (
              <p className={styles.note} role="alert">
                {t('analytics.benchmarks.telemetry_failed')}
              </p>
            ) : loadedTelemetry && loadedTelemetry.samples.length > 0 ? (
              <TelemetryResourceCharts samples={loadedTelemetry.samples} />
            ) : (
              <p className={styles.note}>{t('analytics.benchmarks.no_telemetry_samples')}</p>
            )
          ) : (
            <p className={styles.note}>{t('analytics.benchmarks.no_telemetry')}</p>
          )}
        </Section>
        {shown.session_id && (
          <Section title={t('analytics.benchmarks.session')}>
            <dl className={detailStyles.factGrid}>
              <Fact
                label={t('analytics.benchmarks.session')}
                value={shown.session_id}
                mono
                wide
                copyValue={shown.session_id}
              />
            </dl>
            <Link className="btn btn-secondary" to={`/analytics/events?${eventRange.toString()}`}>
              {t('analytics.benchmarks.open_events')}
            </Link>
          </Section>
        )}
      </div>
    </Sheet>
  );
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className={detailStyles.section}>
    <div className={detailStyles.sectionHead}>
      <h3 className={detailStyles.sectionTitle}>{title}</h3>
    </div>
    {children}
  </section>
);
