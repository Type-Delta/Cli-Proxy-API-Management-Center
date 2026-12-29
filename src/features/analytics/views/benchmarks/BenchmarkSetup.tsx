import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { ActionMenu } from '@/components/ui/ActionMenu';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconPause, IconPlay, IconPlus, IconTrash2, IconX } from '@/components/ui/icons';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { Tooltip } from '@/components/ui/Tooltip';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { benchmarksApi } from '@/services/api';
import { getRoutingCredentials } from '@/services/api/routing';
import { useAuthStore, useNotificationStore } from '@/stores';
import type {
  BenchmarkModelEntry,
  BenchmarkSettings,
  BenchmarkStatus,
  BenchmarkTargetProgress,
} from '@/types';
import type { BenchmarkConnection as LiveConnection } from './useBenchmarkLive';
import { AnalyticsCard } from '../../components/AnalyticsCard';
import { AsyncState } from '../../components/AnalyticsShared';
import { formatCost, formatDateTime, formatTime } from '../../components/analyticsFormatting';
import { useAnalyticsLoad } from '../../useAnalyticsLoad';
import { CopyButton } from '../events/EventDetailParts';
import { ModelLogo } from './BenchmarkBits';
import { BenchmarkActivity } from './BenchmarkActivity';
import { RunnerResourcesCard } from './BenchmarkResources';
import {
  EFFORT_ORDER,
  entryTargetIds,
  estimateRunCost,
  modelDisplayName,
  runnerTokenWarningKey,
  targetName,
} from './benchmarkModel';
import { useBenchmarkLive } from './useBenchmarkLive';
import { useBenchmarkTabPersistence } from './benchmarkStorage';
import styles from './Benchmarks.module.scss';

const HARNESS_NAMES = {
  'claude-code': 'Claude Code',
  codex: 'Codex CLI',
  'antigravity-cli': 'Antigravity CLI',
} as const;

const harnessForModel = (model: string): BenchmarkModelEntry['harness'] =>
  /claude/i.test(model) ? 'claude-code' : /gemini/i.test(model) ? 'antigravity-cli' : 'codex';

const localTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

/** A first-time setup starts in the operator's own time zone rather than the server default. */
const editableSettings = (status: BenchmarkStatus): BenchmarkSettings =>
  status.settings.models.length === 0 && status.settings.time_zone === 'UTC'
    ? { ...status.settings, time_zone: localTimeZone() }
    : status.settings;

export function BenchmarkSetup() {
  const { t } = useTranslation();
  const fullAccess = useAuthStore((state) => state.scope === 'full-access');
  const notify = useNotificationStore((state) => state.showNotification);
  const live = useBenchmarkLive();
  const results = useAnalyticsLoad(() => benchmarksApi.results(), 'benchmark-setup-results');
  const [draft, setDraft] = useState<BenchmarkSettings | null>(null);
  const [busy, setBusy] = useState('');
  const status = live.status;
  useBenchmarkTabPersistence('benchmark-setup', Boolean(status));

  const act = async (name: string, action: () => Promise<BenchmarkStatus>, message?: string) => {
    setBusy(name);
    try {
      live.applyStatus(await action());
      if (message) notify(message, 'success');
      return true;
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : t('analytics.benchmarks.failed'), 'error');
      return false;
    } finally {
      setBusy('');
    }
  };

  const settings = draft ?? (status ? editableSettings(status) : null);
  const save = async () => {
    if (!draft) return;
    if (await act('save', () => benchmarksApi.saveSettings(draft), t('analytics.benchmarks.saved')))
      setDraft(null);
  };

  return (
    <AsyncState
      loading={live.loading && !status}
      error={live.error}
      onRetry={() => void live.refresh()}
    >
      {status && settings && (
        <div className={styles.page}>
          <StatusCard
            status={status}
            editable={fullAccess}
            edited={draft !== null}
            busy={busy}
            act={act}
            connection={live.connection}
            lastUpdatedAt={live.lastUpdatedAt}
          />
          <RunnerResourcesCard
            status={status}
            samples={live.samples}
            titles={results.data?.case_titles ?? {}}
          />
          <fieldset className={styles.fieldset} disabled={!fullAccess || busy === 'save'}>
            <ModelsCard
              settings={settings}
              canRun={!draft && !status.active && !status.paused && status.runner.task_count > 0}
              onChange={setDraft}
              onRun={(entry) => void act('run', () => benchmarksApi.run(entryTargetIds(entry)))}
            />
            <div className={styles.columns}>
              <ScheduleCard
                settings={settings}
                onChange={setDraft}
                estimate={estimateRunCost(
                  results.data,
                  settings.models.filter(({ scheduled }) => scheduled).flatMap(entryTargetIds),
                  status.runner.task_count * settings.repeats
                )}
                taskCount={status.runner.task_count}
              />
              <div className={styles.stack}>
                <CredentialsCard settings={settings} onChange={setDraft} />
                <RunnerCard
                  status={status}
                  editable={fullAccess}
                  refresh={live.refresh}
                  onRetryUpdate={() => act('runner-update', benchmarksApi.retryRunnerUpdate)}
                />
              </div>
            </div>
          </fieldset>
          <BenchmarkActivity
            events={live.events}
            status={status}
            titles={results.data?.case_titles ?? {}}
          />
          {draft &&
            createPortal(
              <div className={styles.saveBar} role="status">
                <span>{t('analytics.benchmarks.unsaved')}</span>
                <Button variant="ghost" onClick={() => setDraft(null)} disabled={busy === 'save'}>
                  {t('analytics.benchmarks.discard')}
                </Button>
                <Button onClick={() => void save()} loading={busy === 'save'}>
                  {t('analytics.benchmarks.save')}
                </Button>
              </div>,
              document.body
            )}
        </div>
      )}
    </AsyncState>
  );
}

const APPROX_UNITS = [
  ['day', 86_400],
  ['hour', 3_600],
  ['minute', 60],
] as const;

function approximateDuration(seconds: number, locale?: string) {
  const rounded = Math.max(1, seconds);
  const [unit, divisor] =
    rounded >= 2 * 86_400
      ? APPROX_UNITS[0]
      : rounded >= 2 * 3_600
        ? APPROX_UNITS[1]
        : APPROX_UNITS[2];
  const value = rounded / divisor;
  return new Intl.NumberFormat(locale, {
    style: 'unit',
    unit,
    unitDisplay: 'narrow',
    maximumFractionDigits: unit === 'minute' ? 0 : 1,
  }).format(value);
}

const finishTime = (value: string, locale?: string) =>
  new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));

const estimateBasis = (
  basis: NonNullable<NonNullable<BenchmarkStatus['active']>['estimate']>['basis']
) => `analytics.benchmarks.eta_basis_${basis}`;

/** One plain sentence for the current scheduling state. */
function activeStateLine(
  active: NonNullable<BenchmarkStatus['active']>,
  t: TFunction,
  locale?: string
) {
  const deadline = active.wait?.deadline
    ? ` ${t('analytics.benchmarks.wait_deadline', {
        time: formatTime(active.wait.deadline, locale),
      })}`
    : '';
  const hold = active.parallel.hold;
  const holdCopy =
    hold === 'memory'
      ? t('analytics.benchmarks.hold_memory', {
          needed: (active.parallel.needed_mb / 1024).toFixed(1),
          available: (active.parallel.available_mb / 1024).toFixed(1),
        })
      : hold === 'cpu'
        ? t('analytics.benchmarks.hold_cpu', {
            value: new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(
              active.parallel.cpu_percent
            ),
          })
        : hold === 'measuring'
          ? t('analytics.benchmarks.hold_measuring')
          : hold === 'draining'
            ? t('analytics.benchmarks.hold_draining')
            : hold === 'limit'
              ? t('analytics.benchmarks.hold_limit')
              : hold === 'quota'
                ? t('analytics.benchmarks.hold_quota')
                : '';
  if (active.wait?.reason === 'quota') {
    return (
      (active.wait.retry_at
        ? t('analytics.benchmarks.wait_quota_until', {
            time: formatTime(active.wait.retry_at, locale),
          })
        : t('analytics.benchmarks.wait_quota')) + deadline
    );
  }
  if (active.wait?.reason === 'host') {
    return (holdCopy || t('analytics.benchmarks.wait_host')) + deadline;
  }
  const running = t('analytics.benchmarks.tasks_running', {
    running: active.parallel.running,
    limit: active.parallel.limit,
  });
  const held =
    holdCopy || (active.parallel.running === 0 ? t('analytics.benchmarks.no_task_running') : '');
  return held ? `${running} ${held}` : running;
}

function StatusCard({
  status,
  editable,
  edited,
  busy,
  act,
  connection,
  lastUpdatedAt,
}: {
  status: BenchmarkStatus;
  editable: boolean;
  /** Unsaved settings, which a run would not use. */
  edited: boolean;
  busy: string;
  act: (name: string, action: () => Promise<BenchmarkStatus>) => Promise<boolean>;
  connection: LiveConnection;
  lastUpdatedAt: Date | null;
}) {
  const { t, i18n } = useTranslation();
  const confirm = useNotificationStore((state) => state.showConfirmation);
  const locale = i18n.resolvedLanguage;
  const isMobile = useMediaQuery('(max-width: 768px)');
  const { active, paused, runner } = status;
  const togglePause = () => void act('pause', paused ? benchmarksApi.resume : benchmarksApi.pause);
  const confirmCancel = (id: string) =>
    confirm({
      title: t('analytics.benchmarks.cancel_title'),
      message: t('analytics.benchmarks.cancel_message'),
      confirmText: t('analytics.benchmarks.cancel'),
      variant: 'danger',
      onConfirm: async () => {
        await act('cancel', () => benchmarksApi.cancel(id));
      },
    });
  const running = active?.targets.filter((entry) => entry.running > 0) ?? [];
  const activity = active ? activeStateLine(active, t, locale) : '';
  const remaining =
    active?.targets.filter(({ done, total, state }) => done < total && state !== 'running')
      .length ?? 0;

  let headline: string;
  if (active && running.length === 1) {
    const current = running[0];
    headline = t(paused ? 'analytics.benchmarks.now_paused' : 'analytics.benchmarks.now_running', {
      current: Math.min(current.done + current.settling + 1, current.total),
      total: current.total,
      model: targetName(current.target),
    });
  } else if (active && running.length > 1) {
    headline = t(
      paused ? 'analytics.benchmarks.now_paused_many' : 'analytics.benchmarks.now_running_many',
      {
        targets: running.length,
        tasks: active.parallel.running,
      }
    );
  } else if (active && paused) {
    headline = t('analytics.benchmarks.now_schedule_paused');
  } else if (active?.wait?.reason === 'quota') {
    headline = t('analytics.benchmarks.now_waiting_quota');
  } else if (active?.wait?.reason === 'host') {
    headline = t('analytics.benchmarks.now_waiting_host');
  } else if (active) {
    const pending = active.targets.some((entry) => entry.done + entry.settling < entry.total);
    headline = t(
      pending ? 'analytics.benchmarks.now_starting' : 'analytics.benchmarks.now_finishing'
    );
  } else if (paused) headline = t('analytics.benchmarks.now_schedule_paused');
  else if (status.next_run_at)
    headline = t('analytics.benchmarks.now_next', {
      time: formatDateTime(status.next_run_at, locale, status.settings.time_zone),
    });
  else headline = t('analytics.benchmarks.now_idle');

  return (
    <AnalyticsCard>
      <div className={styles.status}>
        <div className={styles.statusText}>
          <div className={styles.statusKicker}>
            <span className={styles.liveIndicator} data-state={connection} role="status">
              <i aria-hidden="true" />
              {t(`analytics.benchmarks.live_${connection}`)}
            </span>
            {connection === 'live' && lastUpdatedAt && (
              <span className={styles.liveTime}>
                {t('analytics.benchmarks.live_updated', {
                  time: formatTime(lastUpdatedAt, locale),
                })}
              </span>
            )}
          </div>
          <h2>{headline}</h2>
          {active?.estimate && (
            <Tooltip content={t(estimateBasis(active.estimate.basis))}>
              <span className={styles.eta} tabIndex={0}>
                {t('analytics.benchmarks.eta_sentence', {
                  duration: approximateDuration(active.estimate.remaining_seconds, locale),
                  time: finishTime(active.estimate.finish_at, locale),
                })}
              </span>
            </Tooltip>
          )}
          {activity && <p className={styles.activityLine}>{activity}</p>}
          <p className={styles.note}>
            {[
              active && remaining > 0
                ? t('analytics.benchmarks.models_remaining', { n: remaining })
                : '',
              active
                ? t('analytics.benchmarks.cost_so_far', {
                    cost: formatCost(active.cost_usd, locale),
                  })
                : '',
              !runner.configured
                ? t('analytics.benchmarks.runner_missing')
                : !runner.online
                  ? t('analytics.benchmarks.runner_offline_hint')
                  : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        {editable &&
          // On a phone, a run is not stopped or paused by a stray tap.
          (isMobile && active ? (
            <ActionMenu
              large
              label={t('analytics.benchmarks.run_actions')}
              items={[
                {
                  label: t(paused ? 'analytics.benchmarks.resume' : 'analytics.benchmarks.pause'),
                  icon: paused ? <IconPlay size={16} /> : <IconPause size={16} />,
                  disabled: busy !== '',
                  onSelect: togglePause,
                },
                {
                  label: t('analytics.benchmarks.cancel'),
                  icon: <IconX size={16} />,
                  danger: true,
                  disabled: busy !== '',
                  onSelect: () => confirmCancel(active.id),
                },
              ]}
            />
          ) : (
            <div className={styles.actions}>
              {active ? (
                <Button
                  variant="danger"
                  icon={<IconX size={16} />}
                  loading={busy === 'cancel'}
                  onClick={() => confirmCancel(active.id)}
                >
                  {t('analytics.benchmarks.cancel')}
                </Button>
              ) : (
                <Button
                  icon={<IconPlay size={16} />}
                  loading={busy === 'run'}
                  disabled={
                    edited ||
                    paused ||
                    status.settings.models.length === 0 ||
                    runner.task_count === 0
                  }
                  onClick={() => void act('run', () => benchmarksApi.run())}
                >
                  {t('analytics.benchmarks.run_all')}
                </Button>
              )}
              <Button
                variant="secondary"
                icon={paused ? <IconPlay size={16} /> : <IconPause size={16} />}
                loading={busy === 'pause'}
                onClick={togglePause}
              >
                {t(paused ? 'analytics.benchmarks.resume' : 'analytics.benchmarks.pause')}
              </Button>
            </div>
          ))}
      </div>
      {active && (
        <ul className={styles.progress}>
          {active.targets.map((entry) => (
            <li key={entry.target.id}>
              <span className={styles.barName}>
                <ModelLogo model={entry.target.model} size={16} />
                {modelDisplayName(entry.target.model)}
                <span className={styles.effort}>{entry.target.effort}</span>
                {entry.running + entry.settling > 0 && (
                  <span
                    className={styles.runningTarget}
                    title={t(
                      entry.running > 0
                        ? 'analytics.benchmarks.state_running'
                        : 'analytics.benchmarks.settling_hint'
                    )}
                  >
                    <LoadingSpinner size={13} />
                    {entry.running > 0 && (
                      <span>{t('analytics.benchmarks.running_count', { n: entry.running })}</span>
                    )}
                    {entry.settling > 0 && (
                      <span data-kind="settling">
                        {t('analytics.benchmarks.settling_count', { n: entry.settling })}
                      </span>
                    )}
                  </span>
                )}
              </span>
              <ProgressBar entry={entry} />
              <div className={styles.rowResult}>
                <b>
                  {entry.total > 0 && entry.skipped === entry.total
                    ? t('analytics.benchmarks.result_skipped')
                    : `${entry.done}/${entry.total}`}
                </b>
                {entry.state === 'postponed' ? (
                  <small data-state="postponed">
                    {entry.retry_at
                      ? t('analytics.benchmarks.postponed_until', {
                          time: formatTime(entry.retry_at, locale),
                        })
                      : t('analytics.benchmarks.postponed')}
                  </small>
                ) : entry.estimate && entry.done < entry.total ? (
                  <small>
                    {t('analytics.benchmarks.remaining_time', {
                      duration: approximateDuration(entry.estimate.remaining_seconds, locale),
                    })}
                  </small>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </AnalyticsCard>
  );
}

/** A model's tries by outcome; hover, focus or tap lists the counts. */
function ProgressBar({ entry }: { entry: BenchmarkTargetProgress }) {
  const { t } = useTranslation();
  const parts = [
    { kind: 'pass', label: 'result_pass', count: entry.passed },
    { kind: 'fail', label: 'result_fail', count: entry.failed },
    { kind: 'invalid', label: 'result_invalid', count: entry.invalid },
    { kind: 'running', label: 'result_running', count: entry.running },
    { kind: 'settling', label: 'result_settling', count: entry.settling },
    {
      kind: 'waiting',
      label: 'waiting',
      count: entry.total - entry.done - entry.running - entry.settling,
    },
  ].map((part) => ({ ...part, label: t(`analytics.benchmarks.${part.label}`) }));
  return (
    <Tooltip
      pinOnClick
      content={
        <span className={styles.progressTip}>
          <strong>
            {modelDisplayName(entry.target.model)} {entry.target.effort}
          </strong>
          {parts.map(({ kind, label, count }) => (
            <span key={kind}>
              <i data-kind={kind} />
              {label}
              <b>{count}</b>
            </span>
          ))}
          {entry.skipped > 0 && <em>{t('analytics.benchmarks.result_skipped')}</em>}
        </span>
      }
    >
      <span
        className={styles.segmentsHit}
        role="img"
        tabIndex={0}
        aria-label={parts.map(({ label, count }) => `${label}: ${count}`).join(', ')}
      >
        <span className={styles.segments}>
          {parts.map(({ kind, count }) => (
            <i key={kind} data-kind={kind} style={{ flexGrow: count }} />
          ))}
        </span>
      </span>
    </Tooltip>
  );
}

function ModelsCard({
  settings,
  canRun,
  onChange,
  onRun,
}: {
  settings: BenchmarkSettings;
  canRun: boolean;
  onChange: (settings: BenchmarkSettings) => void;
  onRun: (entry: BenchmarkModelEntry) => void;
}) {
  const { t } = useTranslation();
  const catalog = useAnalyticsLoad(() => benchmarksApi.models(), 'benchmark-models');
  const models = useMemo(() => catalog.data?.models ?? [], [catalog.data]);
  const efforts = catalog.data?.efforts ?? ['medium', 'high', 'xhigh'];
  const entries = settings.models;
  const replace = (index: number, change: Partial<BenchmarkModelEntry>) =>
    onChange({
      ...settings,
      models: entries.map((entry, position) => {
        if (position !== index) return entry;
        const next = { ...entry, ...change };
        return { ...next, harness: harnessForModel(next.model) };
      }),
    });
  const add = () => {
    const unused = models.find(({ model }) => !entries.some((entry) => entry.model === model));
    const model = unused?.model ?? '';
    onChange({
      ...settings,
      models: [
        ...entries,
        {
          model,
          providers: [],
          efforts: ['high'],
          harness: harnessForModel(model),
          scheduled: true,
        },
      ],
    });
  };
  const ids = entries.flatMap(entryTargetIds);
  const duplicates = new Set(ids.filter((id, index) => ids.indexOf(id) !== index));

  return (
    <AnalyticsCard
      title={t('analytics.benchmarks.models')}
      extra={
        <Button variant="secondary" size="sm" icon={<IconPlus size={15} />} onClick={add}>
          {t('analytics.benchmarks.add_model')}
        </Button>
      }
    >
      {entries.length === 0 ? (
        <EmptyState
          title={t('analytics.benchmarks.no_models')}
          description={t('analytics.benchmarks.add_model_hint')}
        />
      ) : (
        <ul className={styles.targetRows}>
          {entries.map((entry, index) => {
            const known = models.find(({ model }) => model === entry.model);
            const providers = [...new Set([...(known?.providers ?? []), ...entry.providers])];
            return (
              <li key={index}>
                <label className={styles.field} data-wide>
                  <span>{t('analytics.benchmarks.model')}</span>
                  <Select
                    searchable
                    searchPlaceholder={t('analytics.benchmarks.search_model')}
                    ariaLabel={t('analytics.benchmarks.model')}
                    loading={catalog.loading && !catalog.data}
                    value={entry.model}
                    onChange={(model) => replace(index, { model, providers: [] })}
                    options={[
                      ...(known || !entry.model ? [] : [{ model: entry.model }]),
                      ...models,
                    ].map(({ model }) => ({
                      value: model,
                      label: model,
                      icon: <ModelLogo model={model} size={16} />,
                    }))}
                  />
                </label>
                <label className={styles.field} data-list>
                  <span>{t('analytics.benchmarks.provider')}</span>
                  <Select
                    mode="multiple"
                    ariaLabel={t('analytics.benchmarks.provider')}
                    value={entry.providers}
                    onChange={(next) => replace(index, { providers: [...next].sort() })}
                    allOptionLabel={t('analytics.benchmarks.any_provider')}
                    searchPlaceholder={t('analytics.benchmarks.filter_search')}
                    emptyLabel={t('analytics.benchmarks.filter_empty')}
                    options={providers.map((provider) => ({ value: provider, label: provider }))}
                  />
                </label>
                <label className={styles.field} data-list>
                  <span>{t('analytics.benchmarks.effort')}</span>
                  <Select
                    mode="multiple"
                    ariaLabel={t('analytics.benchmarks.effort')}
                    value={entry.efforts}
                    // A model without an effort has nothing to run, so the last one stays.
                    onChange={(next) =>
                      next.length > 0 &&
                      replace(index, {
                        efforts: EFFORT_ORDER.filter((effort) => next.includes(effort)),
                      })
                    }
                    searchPlaceholder={t('analytics.benchmarks.filter_search')}
                    emptyLabel={t('analytics.benchmarks.filter_empty')}
                    options={efforts.map((effort) => ({ value: effort, label: effort }))}
                  />
                </label>
                <div className={styles.field} data-inline>
                  <span>{t('analytics.benchmarks.cli')}</span>
                  <span className={styles.fieldText}>{HARNESS_NAMES[entry.harness]}</span>
                </div>
                <div className={styles.field} data-inline>
                  <span>{t('analytics.benchmarks.scheduled')}</span>
                  <span className={styles.fieldText}>
                    <ToggleSwitch
                      checked={entry.scheduled}
                      ariaLabel={t('analytics.benchmarks.scheduled')}
                      onChange={(scheduled) => replace(index, { scheduled })}
                    />
                  </span>
                </div>
                <div className={styles.rowActions}>
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<IconPlay size={15} />}
                    disabled={!canRun}
                    title={t('analytics.benchmarks.run_one')}
                    aria-label={t('analytics.benchmarks.run_one')}
                    onClick={() => onRun(entry)}
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<IconTrash2 size={15} />}
                    title={t('analytics.benchmarks.remove_model')}
                    aria-label={t('analytics.benchmarks.remove_model')}
                    onClick={() =>
                      onChange({
                        ...settings,
                        models: entries.filter((_, position) => position !== index),
                      })
                    }
                  />
                </div>
                {entryTargetIds(entry).some((id) => duplicates.has(id)) && (
                  <p className={styles.rowError}>{t('analytics.benchmarks.duplicate')}</p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </AnalyticsCard>
  );
}

const TIME_ZONES: string[] =
  (Intl as { supportedValuesOf?: (key: 'timeZone') => string[] }).supportedValuesOf?.('timeZone') ??
  [];

function ScheduleCard({
  settings,
  onChange,
  estimate,
  taskCount,
}: {
  settings: BenchmarkSettings;
  onChange: (settings: BenchmarkSettings) => void;
  estimate: ReturnType<typeof estimateRunCost>;
  /** Tasks in the connected runner's suite; 0 before one has connected. */
  taskCount: number;
}) {
  const { t, i18n } = useTranslation();
  const number = (
    field: 'interval_days' | 'repeats' | 'concurrency' | 'drop_percent' | 'max_cost_usd',
    min: number,
    max: number,
    hint?: string
  ) => (
    <Input
      type="number"
      inputMode="numeric"
      label={t(`analytics.benchmarks.${field}`)}
      hint={hint}
      min={min}
      max={max}
      value={Number.isFinite(settings[field]) ? settings[field] : ''}
      onChange={(event) => onChange({ ...settings, [field]: event.target.valueAsNumber })}
      onBlur={() => {
        const value = settings[field];
        const next = Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;
        if (next !== value) onChange({ ...settings, [field]: next });
      }}
    />
  );
  const zones = TIME_ZONES.includes(settings.time_zone)
    ? TIME_ZONES
    : [settings.time_zone, ...TIME_ZONES];
  const attempts = taskCount * settings.repeats;
  return (
    <AnalyticsCard title={t('analytics.benchmarks.schedule')}>
      <div className={styles.formGrid}>
        {number('interval_days', 1, 90)}
        <Input
          type="time"
          label={t('analytics.benchmarks.start_time')}
          value={settings.start_time}
          onChange={(event) =>
            event.target.value && onChange({ ...settings, start_time: event.target.value })
          }
        />
        <label className={styles.field} data-wide>
          <span>{t('analytics.benchmarks.time_zone')}</span>
          <Select
            searchable
            ariaLabel={t('analytics.benchmarks.time_zone')}
            value={settings.time_zone}
            onChange={(time_zone) => onChange({ ...settings, time_zone })}
            options={zones.map((zone) => ({ value: zone, label: zone }))}
          />
        </label>
        <Input
          label={t('analytics.benchmarks.task_count')}
          hint={t('analytics.benchmarks.task_count_hint')}
          value={taskCount || '—'}
          disabled
        />
        {number('repeats', 1, 10, t('analytics.benchmarks.repeats_hint'))}
        {number('concurrency', 1, 8, t('analytics.benchmarks.concurrency_hint'))}
        <Input
          type="number"
          inputMode="decimal"
          step={0.5}
          min={0}
          max={16}
          label={t('analytics.benchmarks.task_headroom')}
          hint={t('analytics.benchmarks.task_headroom_hint')}
          value={Number.isFinite(settings.task_headroom_mb) ? settings.task_headroom_mb / 1024 : ''}
          onChange={(event) => {
            const gb = Math.min(16, Math.max(0, Math.round(event.target.valueAsNumber * 2) / 2));
            onChange({
              ...settings,
              task_headroom_mb: Number.isFinite(gb) ? Math.round(gb * 1024) : 0,
            });
          }}
        />
        {number('drop_percent', 5, 90, t('analytics.benchmarks.drop_percent_hint'))}
        {number('max_cost_usd', 0, 100_000, t('analytics.benchmarks.max_cost_usd_hint'))}
      </div>
      <p className={styles.note}>
        {attempts > 0 && `${t('analytics.benchmarks.attempts_summary', { n: attempts })} `}
        {estimate
          ? t('analytics.benchmarks.estimate', {
              cost: formatCost(estimate.cost, i18n.resolvedLanguage),
            })
          : t('analytics.benchmarks.estimate_unknown')}
        {estimate && estimate.unknown > 0
          ? ` ${t('analytics.benchmarks.estimate_partial', { n: estimate.unknown })}`
          : ''}
      </p>
    </AnalyticsCard>
  );
}

function CredentialsCard({
  settings,
  onChange,
}: {
  settings: BenchmarkSettings;
  onChange: (settings: BenchmarkSettings) => void;
}) {
  const { t } = useTranslation();
  const load = useAnalyticsLoad(() => getRoutingCredentials(), 'benchmark-credentials');
  const credentials = load.data?.credentials ?? [];
  const excluded = settings.excluded_credentials;
  const missing = excluded.filter((id) => !credentials.some((credential) => credential.id === id));
  return (
    <AnalyticsCard title={t('analytics.benchmarks.credentials')}>
      <p className={styles.lead}>{t('analytics.benchmarks.credentials_hint')}</p>
      <Select
        mode="multiple"
        ariaLabel={t('analytics.benchmarks.credentials')}
        value={excluded}
        onChange={(excluded_credentials) => onChange({ ...settings, excluded_credentials })}
        allOptionLabel={t('analytics.benchmarks.credentials_none')}
        searchPlaceholder={t('analytics.benchmarks.search_credential')}
        emptyLabel={t('analytics.benchmarks.no_credentials')}
        loading={load.loading && !load.data}
        error={load.error || undefined}
        onRetry={() => void load.refresh()}
        selectionLabel={(selected) =>
          selected.length === 1
            ? selected[0].label
            : t('analytics.benchmarks.credentials_count', { n: selected.length })
        }
        options={[
          ...credentials.map(({ id, label, provider, disabled }) => ({
            value: id,
            label: label || id,
            description: provider,
            badge: disabled ? t('analytics.benchmarks.disabled') : undefined,
          })),
          ...missing.map((id) => ({ value: id, label: id })),
        ]}
      />
    </AnalyticsCard>
  );
}

/** What happens to the runner's own version. Nothing when it is the one this CPA wants. */
function RunnerUpdate({
  runner,
  running,
}: {
  runner: BenchmarkStatus['runner'];
  running: boolean;
}) {
  const { t } = useTranslation();
  const { update } = runner;
  if (!update) {
    const outdated =
      runner.version &&
      runner.wanted_version &&
      runner.version !== runner.wanted_version &&
      !runner.self_updates;
    return outdated ? (
      <p className={styles.runnerUpdate}>
        {t('analytics.benchmarks.runner_update_manual', { version: runner.wanted_version })}
      </p>
    ) : null;
  }
  const failed = update.state === 'failed';
  const text = t(
    `analytics.benchmarks.runner_update_${
      update.state === 'ready' && !running ? 'installing' : update.state
    }`,
    { version: update.version }
  );
  return (
    <div className={styles.runnerUpdate} data-failed={failed} role="status">
      <p>
        {failed ? <strong>{text}</strong> : text}
        {failed && update.error && <span>{update.error}</span>}
      </p>
    </div>
  );
}

function RunnerCard({
  status,
  editable,
  refresh,
  onRetryUpdate,
}: {
  status: BenchmarkStatus;
  editable: boolean;
  refresh: () => Promise<void>;
  onRetryUpdate: () => Promise<unknown>;
}) {
  const { t, i18n } = useTranslation();
  const [retrying, setRetrying] = useState(false);
  const notify = useNotificationStore((state) => state.showNotification);
  const confirm = useNotificationStore((state) => state.showConfirmation);
  const apiBase = useAuthStore((state) => state.apiBase);
  const [token, setToken] = useState('');
  const [creating, setCreating] = useState(false);
  const { runner, key } = status;
  const create = async () => {
    setCreating(true);
    try {
      setToken((await benchmarksApi.createRunnerToken()).token);
      await refresh();
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : t('analytics.benchmarks.failed'), 'error');
    } finally {
      setCreating(false);
    }
  };
  const command = `benchmark-runner --cpa-url ${apiBase.replace(/\/$/, '')} --token-file runner-token`;
  return (
    <AnalyticsCard title={t('analytics.benchmarks.connection')}>
      <dl className={styles.facts}>
        <div>
          <dt>{t('analytics.benchmarks.key_id')}</dt>
          <dd>
            <code>{key.id.slice(0, 12)}</code>
            <CopyButton value={key.id} label={t('analytics.benchmarks.copy_key_id')} />
          </dd>
        </div>
        <div>
          <dt>{t('analytics.benchmarks.key_state')}</dt>
          <dd>
            {t(
              !key.present
                ? 'analytics.benchmarks.key_missing'
                : key.active
                  ? 'analytics.benchmarks.key_active'
                  : 'analytics.benchmarks.key_inactive'
            )}
          </dd>
        </div>
        <div>
          <dt>{t('analytics.benchmarks.runner')}</dt>
          <dd>
            <i className={styles.dot} data-online={runner.online} aria-hidden="true" />
            {!runner.online && runner.update?.state === 'installing'
              ? t('analytics.benchmarks.runner_restarting', { host: runner.host })
              : runner.online
                ? t('analytics.benchmarks.runner_online', { host: runner.host })
                : runner.last_seen_at
                  ? t('analytics.benchmarks.runner_last_seen', {
                      host: runner.host,
                      time: formatDateTime(runner.last_seen_at, i18n.resolvedLanguage),
                    })
                  : t('analytics.benchmarks.runner_never')}
          </dd>
        </div>
        {runner.version && (
          <div>
            <dt>{t('analytics.benchmarks.runner_version')}</dt>
            <dd>
              <code>{runner.version}</code>
            </dd>
          </div>
        )}
      </dl>
      <RunnerUpdate runner={runner} running={Boolean(status.active)} />
      {editable && (
        <div className={styles.actions}>
          {runner.update?.state === 'failed' && (
            <Button
              variant="secondary"
              loading={retrying}
              onClick={() => {
                setRetrying(true);
                void onRetryUpdate().finally(() => setRetrying(false));
              }}
            >
              {t('analytics.benchmarks.try_again')}
            </Button>
          )}
          {runner.configured ? (
            <Button
              variant="danger"
              loading={creating}
              onClick={() =>
                confirm({
                  title: t('analytics.benchmarks.rotate_token'),
                  message: t(runnerTokenWarningKey(Boolean(status.active))),
                  confirmText: t('analytics.benchmarks.rotate_token'),
                  variant: 'danger',
                  onConfirm: create,
                })
              }
            >
              {t('analytics.benchmarks.rotate_token')}
            </Button>
          ) : (
            <Button variant="secondary" loading={creating} onClick={() => void create()}>
              {t('analytics.benchmarks.connect_runner')}
            </Button>
          )}
        </div>
      )}
      <Modal
        open={Boolean(token)}
        onClose={() => setToken('')}
        title={t('analytics.benchmarks.connect_runner')}
        footer={
          <Button onClick={() => setToken('')}>{t('analytics.benchmarks.token_done')}</Button>
        }
      >
        <p>{t('analytics.benchmarks.token_hint')}</p>
        <div className={styles.secret}>
          <code>{token}</code>
          <CopyButton value={token} label={t('analytics.benchmarks.copy_token')} />
        </div>
        <p>{t('analytics.benchmarks.command_hint')}</p>
        <div className={styles.secret}>
          <code>{command}</code>
          <CopyButton value={command} label={t('analytics.benchmarks.copy_command')} />
        </div>
      </Modal>
    </AnalyticsCard>
  );
}
