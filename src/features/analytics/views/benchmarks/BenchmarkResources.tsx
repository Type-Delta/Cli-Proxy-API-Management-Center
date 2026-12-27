import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { EmptyState } from '@/components/ui/EmptyState';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useThemeStore } from '@/stores';
import type { BenchmarkResourceSample, BenchmarkStatus } from '@/types';
import { AnalyticsCard } from '../../components/AnalyticsCard';
import { AnalyticsChart } from '../../components/AnalyticsChart';
import { formatTime } from '../../components/analyticsFormatting';
import { currentAnalyticsPalette } from '../../components/chartTheme';
import {
  edgeToEdge,
  formatMemoryGb,
  runnerResourceChartOptions,
  type NextTaskCheck,
} from './benchmarkCharts';
import { describeCase, eventTarget, targetName } from './benchmarkModel';
import styles from './Benchmarks.module.scss';

const versionAtLeast = (version: string, expected: string) => {
  const left = version.split('.').map(Number);
  const right = expected.split('.').map(Number);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const a = left[index] ?? 0;
    const b = right[index] ?? 0;
    if (a !== b) return a > b;
  }
  return true;
};

const latestSample = (samples: BenchmarkResourceSample[]) =>
  [...samples].sort((left, right) => Date.parse(right.at) - Date.parse(left.at))[0] ?? null;

function ResourceCharts({
  samples,
  check,
  height = 220,
}: {
  samples: BenchmarkResourceSample[];
  check?: NextTaskCheck;
  height?: number;
}) {
  const { t, i18n } = useTranslation();
  const theme = useThemeStore((state) => `${state.theme}:${state.resolvedTheme}`);
  const isMobile = useMediaQuery('(max-width: 768px)');
  const charts = useMemo(() => {
    const palette = theme ? currentAnalyticsPalette() : null;
    const { cpu, memory } = runnerResourceChartOptions(
      samples,
      { t, locale: i18n.resolvedLanguage, palette },
      check
    );
    return isMobile
      ? { cpu: edgeToEdge(cpu, palette), memory: edgeToEdge(memory, palette) }
      : { cpu, memory };
  }, [check, i18n.resolvedLanguage, isMobile, samples, t, theme]);
  if (samples.length === 0) return null;
  return (
    <div className={styles.resourceCharts}>
      <div>
        <h4>{t('analytics.benchmarks.resource_cpu')}</h4>
        <AnalyticsChart
          option={charts.cpu}
          height={height}
          mergeUpdates
          ariaLabel={t('analytics.benchmarks.resource_cpu_summary')}
          description={<ResourceTable samples={samples} />}
        />
      </div>
      <div>
        <h4>{t('analytics.benchmarks.resource_memory')}</h4>
        <AnalyticsChart
          option={charts.memory}
          height={height}
          mergeUpdates
          ariaLabel={t('analytics.benchmarks.resource_memory_summary')}
          description={<ResourceTable samples={samples} />}
        />
      </div>
    </div>
  );
}

/** The hidden data table behind both charts; one row per sample and source. */
function ResourceTable({ samples }: { samples: BenchmarkResourceSample[] }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage;
  return (
    <table>
      <caption>{t('analytics.benchmarks.resource_table')}</caption>
      <thead>
        <tr>
          <th scope="col">{t('analytics.benchmarks.started')}</th>
          <th scope="col">{t('analytics.benchmarks.resource_source')}</th>
          <th scope="col">{t('analytics.benchmarks.resource_cpu')}</th>
          <th scope="col">{t('analytics.benchmarks.resource_memory')}</th>
        </tr>
      </thead>
      <tbody>
        {samples.map((sample) => {
          const hostUsed = sample.host.memory_total_mb - sample.host.memory_available_mb;
          const dockerUsed = sample.docker
            ? sample.docker.memory_total_mb - sample.docker.memory_available_mb
            : null;
          return [
            <tr key={`${sample.at}:host`}>
              <td>{formatTime(sample.at, locale)}</td>
              <th scope="row">{t('analytics.benchmarks.resource_host')}</th>
              <td>{sample.host.cpu_percent.toFixed(1)}%</td>
              <td>
                {t('analytics.benchmarks.resource_used_of_total', {
                  used: formatMemoryGb(hostUsed, locale),
                  total: formatMemoryGb(sample.host.memory_total_mb, locale),
                })}
              </td>
            </tr>,
            ...(sample.docker && dockerUsed !== null
              ? [
                  <tr key={`${sample.at}:docker`}>
                    <td>{formatTime(sample.at, locale)}</td>
                    <th scope="row">{t('analytics.benchmarks.resource_docker')}</th>
                    <td>{sample.docker.cpu_percent.toFixed(1)}%</td>
                    <td>
                      {t('analytics.benchmarks.resource_used_of_total', {
                        used: formatMemoryGb(dockerUsed, locale),
                        total: formatMemoryGb(sample.docker.memory_total_mb, locale),
                      })}
                    </td>
                  </tr>,
                ]
              : []),
          ];
        })}
      </tbody>
    </table>
  );
}

export function RunnerResourcesCard({
  status,
  samples,
  titles,
}: {
  status: BenchmarkStatus;
  samples: BenchmarkResourceSample[];
  titles: Record<string, string>;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage;
  const { runner, active } = status;
  const latest = latestSample(samples);
  const check = runner.online && active?.parallel.cpu_since ? active.parallel : undefined;
  // CPA hands out a task some seconds before the runner can measure its container.
  const starting =
    runner.online && active && latest ? active.parallel.running - latest.tasks.length : 0;
  const empty = !runner.configured
    ? {
        title: t('analytics.benchmarks.resource_no_runner'),
        description: t('analytics.benchmarks.resource_no_runner_hint'),
      }
    : !runner.online && !latest
      ? {
          title: t('analytics.benchmarks.resource_offline'),
          description: t('analytics.benchmarks.resource_offline_hint'),
        }
      : !latest && runner.online && runner.version && !versionAtLeast(runner.version, '1.1.0')
        ? {
            title: t('analytics.benchmarks.resource_old_runner'),
            description: t('analytics.benchmarks.resource_old_runner_hint'),
          }
        : !latest && active?.wait?.reason === 'host'
          ? {
              title: t('analytics.benchmarks.resource_measuring_failed'),
              description: t('analytics.benchmarks.resource_measuring_failed_hint'),
            }
          : !latest && !active
            ? {
                title: t('analytics.benchmarks.resource_no_run'),
                description: t('analytics.benchmarks.resource_no_run_hint'),
              }
            : !latest
              ? {
                  title: t('analytics.benchmarks.resource_waiting'),
                  description: t('analytics.benchmarks.resource_waiting_hint'),
                }
              : null;
  return (
    <AnalyticsCard
      title={t('analytics.benchmarks.runner_resources')}
      extra={
        <span className={styles.resourceWindow}>{t('analytics.benchmarks.resource_window')}</span>
      }
    >
      {empty ? (
        <EmptyState title={empty.title} description={empty.description} />
      ) : latest ? (
        <>
          <dl
            className={styles.resourceCurrent}
            aria-label={t('analytics.benchmarks.resource_current')}
          >
            <PoolValue
              name={t('analytics.benchmarks.resource_host')}
              cpu={latest.host.cpu_percent}
              used={latest.host.memory_total_mb - latest.host.memory_available_mb}
              total={latest.host.memory_total_mb}
            />
            {latest.docker && (
              <PoolValue
                name={t('analytics.benchmarks.resource_docker')}
                cpu={latest.docker.cpu_percent}
                used={latest.docker.memory_total_mb - latest.docker.memory_available_mb}
                total={latest.docker.memory_total_mb}
              />
            )}
          </dl>
          {!runner.online && (
            <p className={styles.note}>
              {t('analytics.benchmarks.resource_offline_chart_hint', {
                time: runner.last_seen_at ? formatTime(runner.last_seen_at, locale) : '—',
              })}
            </p>
          )}
          <ResourceCharts samples={samples} check={check} />
          {check && check.needed_mb > 0 && (
            <p className={styles.note}>
              {t('analytics.benchmarks.resource_next_task', {
                n: 60,
                needed: formatMemoryGb(check.needed_mb, locale),
              })}
            </p>
          )}
          <section className={styles.runningTasks}>
            <h4>{t('analytics.benchmarks.resource_running_tasks')}</h4>
            {starting > 0 && (
              <p className={styles.note}>
                {t('analytics.benchmarks.resource_starting', { n: starting })}
              </p>
            )}
            {latest.tasks.length === 0 ? (
              starting <= 0 && (
                <p className={styles.note}>{t('analytics.benchmarks.resource_no_tasks')}</p>
              )
            ) : (
              <ul>
                {latest.tasks.map((task) => {
                  const target = eventTarget(task, status);
                  const name = titles[task.case] || describeCase(task.case).repository;
                  return (
                    <li key={task.lease}>
                      <span title={name}>
                        {target && <strong>{targetName(target)}</strong>} {name}
                      </span>
                      <span>{t(`analytics.benchmarks.phase_${task.phase}`)}</span>
                      <span>
                        {t('analytics.benchmarks.resource_task_cpu', {
                          value: new Intl.NumberFormat(locale, {
                            maximumFractionDigits: 1,
                          }).format(task.cpu_percent),
                        })}
                      </span>
                      <span>
                        {t('analytics.benchmarks.resource_task_memory', {
                          value: formatMemoryGb(task.memory_mb, locale),
                        })}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      ) : null}
    </AnalyticsCard>
  );
}

function PoolValue({
  name,
  cpu,
  used,
  total,
}: {
  name: string;
  cpu: number;
  used: number;
  total: number;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage;
  return (
    <div>
      <dt>{name}</dt>
      <dd>
        <span>
          {t('analytics.benchmarks.resource_current_cpu', {
            value: new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(cpu),
          })}
        </span>
        <span>
          {t('analytics.benchmarks.resource_current_memory', {
            used: formatMemoryGb(used, locale),
            total: formatMemoryGb(total, locale),
          })}
        </span>
      </dd>
    </div>
  );
}

export function TelemetryResourceCharts({ samples }: { samples: BenchmarkResourceSample[] }) {
  if (samples.length === 0) return null;
  return <ResourceCharts samples={samples} height={190} />;
}
