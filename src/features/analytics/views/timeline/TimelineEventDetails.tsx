import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import {
  IconChevronLeft,
  IconExternalLink,
  IconPencil,
  IconTrash2,
  IconX,
} from '@/components/ui/icons';
import type { TimelineEvent } from '@/types/timeline';
import { readAnalyticsFilterSearch } from '../../analyticsFilterStorage';
import {
  DEFAULT_ANALYTICS_EVENT_FILTERS,
  parseAnalyticsUrlState,
  serializeAnalyticsUrlState,
} from '../../query';
import { TIMELINE_CLASS_META, TIMELINE_CRITICAL_TOKEN } from '../../timeline/eventClasses';
import { changeField, eventTitle, kindLabel } from '../../timeline/eventText';
import type { TimelineDates } from '../../timeline/timelineDates';
import styles from './Timeline.module.scss';

const MARGIN_MS = 30 * 60_000;

/** Requests around the event, on the Events page and in the viewer's own time zone. */
function requestsHref(event: TimelineEvent, now: number): string {
  const state = parseAnalyticsUrlState(readAnalyticsFilterSearch());
  const end = event.ongoing ? now : (event.end ?? event.start);
  const search = serializeAnalyticsUrlState({
    ...state,
    range: {
      preset: 'custom',
      start: new Date(event.start - MARGIN_MS).toISOString(),
      end: new Date(Math.min(now, end + MARGIN_MS)).toISOString(),
      timeZone: state.range.timeZone,
      grain: '1h',
    },
    keyRefs: [],
    eventFilters: DEFAULT_ANALYTICS_EVENT_FILTERS,
    eventId: '',
  });
  return `/analytics/events${search}`;
}

export type TimelineEventState = TimelineEvent | 'loading' | 'missing' | { error: string };

/** One event in the floating panel, in place of the results. */
export function TimelineEventDetails({
  state,
  dates,
  now,
  canEdit,
  listed,
  takeFocus,
  onBack,
  onRetry,
  onEdit,
  onDelete,
}: {
  state: TimelineEventState;
  dates: TimelineDates;
  now: number;
  canEdit: boolean;
  /** Results wait behind the details, so the way out leads back to them. */
  listed: boolean;
  /** Opened with the keyboard or from a row, which is gone now. */
  takeFocus: boolean;
  onBack: () => void;
  onRetry: () => void;
  onEdit: (event: TimelineEvent) => void;
  onDelete: (event: TimelineEvent) => void;
}) {
  const { t } = useTranslation();
  const backRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (takeFocus) backRef.current?.focus({ preventScroll: true });
  }, [takeFocus]);
  const event = typeof state === 'object' && 'id' in state ? state : null;
  const editable = canEdit && event?.origin === 'manual';
  return (
    <>
      <div className={styles.panelHead}>
        <button ref={backRef} type="button" className={styles.back} onClick={onBack}>
          {listed ? <IconChevronLeft size={16} /> : <IconX size={16} />}
          {t(listed ? 'analytics.timeline.detail.back' : 'common.close')}
        </button>
        {event && editable && (
          <span className={styles.headActions}>
            <button
              type="button"
              className={styles.control}
              aria-label={t('common.edit')}
              title={t('common.edit')}
              onClick={() => onEdit(event)}
            >
              <IconPencil size={15} />
            </button>
            <button
              type="button"
              className={styles.control}
              aria-label={t('common.delete')}
              title={t('common.delete')}
              onClick={() => onDelete(event)}
            >
              <IconTrash2 size={15} />
            </button>
          </span>
        )}
      </div>
      <div className={styles.panelScroll}>
        {event ? (
          <Facts key={event.id} event={event} dates={dates} now={now} />
        ) : state === 'loading' ? (
          <div aria-busy="true">
            <span className={styles.srOnly}>{t('common.loading')}</span>
            <Skeleton width="70%" height={20} rounded={6} />
            <br />
            <Skeleton width="100%" height={120} rounded={10} />
          </div>
        ) : (
          <EmptyState
            title={t(
              state === 'missing'
                ? 'analytics.timeline.detail.missing'
                : 'analytics.timeline.detail.failed'
            )}
            description={typeof state === 'object' && 'error' in state ? state.error : undefined}
            action={
              state === 'missing' ? undefined : (
                <Button variant="secondary" size="sm" onClick={onRetry}>
                  {t('common.retry')}
                </Button>
              )
            }
          />
        )}
      </div>
    </>
  );
}

function Facts({ event, dates, now }: { event: TimelineEvent; dates: TimelineDates; now: number }) {
  const { t, i18n } = useTranslation();
  const { Icon, token } = TIMELINE_CLASS_META[event.class];
  const color = event.severity === 'critical' ? TIMELINE_CRITICAL_TOKEN : token;
  const { providers, models, credentialLabel } = event.subject;
  const when = (time: number) =>
    event.precision === 'day' ? dates.longDay(time, true) : dates.exact(time);
  const end = event.ongoing ? now : event.end;
  const statValue = (name: string, value: number) =>
    new Intl.NumberFormat(i18n.language, {
      ...(name.endsWith('_rate') && { style: 'percent' as const }),
      maximumFractionDigits: name.endsWith('_rate') ? 1 : 2,
    }).format(value);
  const readable = (name: string) => name.replace(/_/g, ' ');

  const facts: [string, ReactNode][] = [
    [t('analytics.timeline.detail.kind'), kindLabel(t, event.kind)],
    [
      t(end === null ? 'analytics.timeline.detail.when' : 'analytics.timeline.detail.from'),
      <>
        {when(event.start)}
        {event.precision !== 'exact' && (
          <small>{t(`analytics.timeline.detail.precision_${event.precision}`)}</small>
        )}
      </>,
    ],
  ];
  if (event.ongoing)
    facts.push([
      t('analytics.timeline.detail.to'),
      event.start > now
        ? t('analytics.timeline.detail.open_end')
        : t('analytics.timeline.detail.ongoing_for', {
            duration: dates.duration(now - event.start),
          }),
    ]);
  else if (event.end !== null)
    facts.push(
      [t('analytics.timeline.detail.to'), when(event.end)],
      [t('analytics.timeline.detail.duration'), dates.duration(event.end - event.start)]
    );
  facts.push([
    t('analytics.timeline.severity'),
    t(`analytics.timeline.severities.${event.severity}`),
  ]);
  if (models.length > 0)
    facts.push([t('analytics.timeline.models'), <Names key="models" values={models} />]);
  if (providers.length > 0)
    facts.push([t('analytics.timeline.providers'), <Names key="providers" values={providers} />]);
  if (credentialLabel) facts.push([t('analytics.timeline.detail.credential'), credentialLabel]);
  if (event.subject.runId)
    facts.push([t('analytics.timeline.detail.run'), <code key="run">{event.subject.runId}</code>]);
  facts.push([
    t('analytics.timeline.detail.origin'),
    t(`analytics.timeline.origins.${event.origin}`),
  ]);

  return (
    <div className={styles.detail}>
      <header>
        <span className={styles.eyebrow} style={{ color: `var(${color})` }}>
          <Icon size={13} />
          {t(`analytics.timeline.classes.${event.class}`)}
        </span>
        <h2>{eventTitle(t, event)}</h2>
      </header>
      {event.details && <p className={styles.detailText}>{event.details}</p>}
      <dl className={styles.facts}>
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
        {Object.entries(event.stats).map(([name, value]) => (
          <div key={name}>
            <dt>{t(`analytics.timeline.stats.${name}`, { defaultValue: readable(name) })}</dt>
            <dd>{statValue(name, value)}</dd>
          </div>
        ))}
      </dl>

      {event.changes.length > 0 && (
        <section>
          <h3>{t('analytics.timeline.detail.changes')}</h3>
          <ul className={styles.changes}>
            {event.changes.map((change, index) => (
              <li key={`${change.field}-${index}`}>
                <span>{changeField(t, change.field)}</span>
                {(change.before || change.after) && (
                  <span className={styles.change}>
                    {change.before && (
                      <del
                        aria-label={t('analytics.timeline.detail.before', {
                          value: change.before,
                        })}
                      >
                        {change.before}
                      </del>
                    )}
                    {change.after && (
                      <ins
                        aria-label={t('analytics.timeline.detail.after', { value: change.after })}
                      >
                        {change.after}
                      </ins>
                    )}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className={styles.links}>
        {event.links.map((link) => (
          <a key={link.url} href={link.url} target="_blank" rel="noopener noreferrer">
            {link.label}
            <IconExternalLink size={13} />
          </a>
        ))}
        {event.class === 'benchmark' && (
          <Link to="/analytics/benchmark-results">
            {t('analytics.timeline.detail.open_benchmarks')}
          </Link>
        )}
        {(event.class === 'provider' || event.class === 'cpa') && event.start < now && (
          <Link to={requestsHref(event, now)}>{t('analytics.timeline.detail.open_requests')}</Link>
        )}
      </div>
    </div>
  );
}

function Names({ values }: { values: string[] }) {
  return (
    <span className={styles.names}>
      {values.map((value) => (
        <code key={value}>{value}</code>
      ))}
    </span>
  );
}
