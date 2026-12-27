import { useTranslation } from 'react-i18next';
import { EmptyState } from '@/components/ui/EmptyState';
import type { BenchmarkEvent, BenchmarkStatus } from '@/types';
import { AnalyticsCard } from '../../components/AnalyticsCard';
import { formatTime } from '../../components/analyticsFormatting';
import { describeCase, eventTarget, modelDisplayName } from './benchmarkModel';
import styles from './Benchmarks.module.scss';

const reasonLabel = (t: ReturnType<typeof useTranslation>['t'], reason?: string) => {
  if (!reason) return '';
  return t(`analytics.benchmarks.reason_${reason}`, {
    defaultValue: reason.replace(/_/g, ' '),
  });
};

const resultLabel = (t: ReturnType<typeof useTranslation>['t'], result?: string) => {
  if (!result) return t('analytics.benchmarks.result_unknown');
  if (['completed', 'cancelled', 'failed', 'running'].includes(result)) {
    return t(`analytics.benchmarks.state_${result}`);
  }
  return t(`analytics.benchmarks.result_${result}`, {
    defaultValue: result.replace(/_/g, ' '),
  });
};

function EventSentence({
  event,
  status,
  titles,
}: {
  event: BenchmarkEvent;
  status: BenchmarkStatus;
  titles: Record<string, string>;
}) {
  const { t, i18n } = useTranslation();
  const target = eventTarget(event, status);
  const model = target ? modelDisplayName(target.model) : '';
  const task = event.case ? titles[event.case] || describeCase(event.case).repository : '';
  const time = event.retry_at
    ? formatTime(event.retry_at, i18n.resolvedLanguage, status.settings.time_zone)
    : '';
  const values = { model, task, time };
  switch (event.kind) {
    case 'run_started':
      return <>{t('analytics.benchmarks.event_run_started')}</>;
    case 'run_ended':
      return (
        <>
          {t('analytics.benchmarks.event_run_ended', {
            result: resultLabel(t, event.result),
          })}
        </>
      );
    case 'task_started':
      return <>{t('analytics.benchmarks.event_task_started', values)}</>;
    case 'task_finished':
      return (
        <>
          {t('analytics.benchmarks.event_task_finished', {
            ...values,
            result: resultLabel(t, event.result),
          })}
        </>
      );
    case 'task_retried':
      return <>{t('analytics.benchmarks.event_task_retried', values)}</>;
    case 'model_postponed':
      return (
        <>
          {time
            ? t('analytics.benchmarks.event_model_postponed', values)
            : t('analytics.benchmarks.event_model_postponed_unknown', values)}
        </>
      );
    case 'model_resumed':
      return <>{t('analytics.benchmarks.event_model_resumed', values)}</>;
    case 'model_skipped':
      return (
        <>
          {t('analytics.benchmarks.event_model_skipped', {
            ...values,
            reason: reasonLabel(t, event.reason),
          })}
        </>
      );
    case 'waiting_quota':
      return (
        <>
          {time
            ? t('analytics.benchmarks.event_waiting_quota', { time })
            : t('analytics.benchmarks.event_waiting_quota_unknown')}
        </>
      );
    case 'waiting_host':
      return <>{t('analytics.benchmarks.event_waiting_host')}</>;
    case 'runner_online':
      return <>{t('analytics.benchmarks.event_runner_online')}</>;
    case 'runner_offline':
      return <>{t('analytics.benchmarks.event_runner_offline')}</>;
    case 'runner_updated':
      return <>{t('analytics.benchmarks.event_runner_updated', { version: event.detail ?? '' })}</>;
    case 'runner_update_failed':
      return <>{t('analytics.benchmarks.event_runner_update_failed')}</>;
  }
}

export function BenchmarkActivity({
  events,
  status,
  titles,
}: {
  events: BenchmarkEvent[];
  status: BenchmarkStatus;
  titles: Record<string, string>;
}) {
  const { t, i18n } = useTranslation();
  const sorted = [...events].sort(
    (left, right) => Date.parse(right.at) - Date.parse(left.at) || right.id - left.id
  );
  return (
    <AnalyticsCard title={t('analytics.benchmarks.recent_activity')}>
      {sorted.length === 0 ? (
        <EmptyState
          title={t('analytics.benchmarks.activity_empty')}
          description={t('analytics.benchmarks.activity_empty_hint')}
        />
      ) : (
        <ol className={styles.activity}>
          {sorted.map((event) => {
            const tone =
              event.kind === 'runner_offline' ||
              event.kind === 'runner_update_failed' ||
              event.kind === 'model_skipped'
                ? 'warning'
                : event.kind === 'runner_online' ||
                    event.kind === 'runner_updated' ||
                    event.kind === 'model_resumed'
                  ? 'success'
                  : 'neutral';
            return (
              <li key={event.id} title={event.detail} data-tone={tone}>
                <i aria-hidden="true" />
                <time dateTime={event.at}>
                  {formatTime(event.at, i18n.resolvedLanguage, status.settings.time_zone)}
                </time>
                <span>
                  <EventSentence event={event} status={status} titles={titles} />
                  {event.detail && <small>{event.detail}</small>}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </AnalyticsCard>
  );
}
