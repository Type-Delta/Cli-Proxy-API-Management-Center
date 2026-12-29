import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { IconChevronDown } from '@/components/ui/icons';
import { Skeleton } from '@/components/ui/Skeleton';
import { analyticsApi } from '@/services/api';
import type {
  AnalyticsEvent,
  AnalyticsKey,
  AnalyticsRange as ResolvedRange,
  DimensionRow,
} from '@/types';
import {
  errorClassCategoryLabel,
  errorClassColor,
  errorClassExplanation,
  errorClassInfo,
} from '../../errorClass';
import { analyticsKeyIdentity } from '../../analyticsKeyFilterModel';
import { ErrorClassBadge, ErrorClassIcon } from '../../components/ErrorClassBadge';
import { analyticsErrorCopy } from '../../components/analyticsErrorCopy';
import { formatDateTime, formatNumber, formatPercent } from '../../components/analyticsFormatting';
import {
  DEFAULT_ANALYTICS_EVENT_FILTERS,
  buildAnalyticsQuery,
  parseAnalyticsUrlState,
  serializeAnalyticsUrlState,
  type AnalyticsRange,
} from '../../query';
import { useAnalyticsLoad, useAnalyticsRetryCountdown } from '../../useAnalyticsLoad';
import { EventDetailSheet } from '../events/EventDetailSheet';
import { eventErrorMessage } from '../events/eventDiagnostics';
import { retentionCutoffFromError } from '../events/eventRequests';
import { AnalysisCard } from './AnalysisCard';
import { errorBreakdown } from './errorBreakdownModel';
import styles from './ErrorBreakdown.module.scss';

const TOP_CLASSES = 6;
const FIRST_EVENTS = 5;
const MORE_EVENTS = 50;

type EventSelection = { event: AnalyticsEvent; range: ResolvedRange };

/** The latest events of one class. Mounted only while its row is open. */
function ClassEvents({
  value,
  count,
  range,
  resolvedRange,
  keyIds,
  locale,
  onOpen,
}: {
  value: string;
  count: number;
  range: AnalyticsRange;
  resolvedRange: ResolvedRange;
  keyIds: string[];
  locale?: string;
  onOpen: (selection: EventSelection) => void;
}) {
  const { t } = useTranslation();
  const { search } = useLocation();
  const [limit, setLimit] = useState(FIRST_EVENTS);
  const result = useAnalyticsLoad(
    async () => {
      const load = (start: string) =>
        analyticsApi.events({
          ...buildAnalyticsQuery('events', range, keyIds, {
            page_size: limit,
            filters: { error_class: [value] },
          }),
          range: undefined,
          start,
          end: resolvedRange.end,
          time_zone: resolvedRange.time_zone,
        });
      try {
        return { page: await load(resolvedRange.start), cutoff: '' };
      } catch (caught) {
        // Counts outlive the events themselves, so show the part of the range that still has them.
        const cutoff = retentionCutoffFromError(caught);
        if (!cutoff || Date.parse(cutoff) >= Date.parse(resolvedRange.end)) throw caught;
        return { page: await load(cutoff), cutoff };
      }
    },
    `error-events:${JSON.stringify([value, limit, keyIds, resolvedRange])}`
  );
  const retryIn = useAnalyticsRetryCountdown(result.retryAt);
  const page = result.data?.page;
  const eventsHref = `/analytics/events${serializeAnalyticsUrlState({
    ...parseAnalyticsUrlState(search),
    eventFilters: { ...DEFAULT_ANALYTICS_EVENT_FILTERS, errorClass: value },
    eventId: '',
  })}`;

  return (
    <div className={styles.details}>
      <p>{errorClassExplanation(value, t)}</p>
      {result.error ? (
        <div className={styles.failure} role="alert">
          <span>{analyticsErrorCopy(t, result.error, result.errorStatus).text}</span>
          <Button
            variant="secondary"
            size="sm"
            disabled={retryIn > 0}
            onClick={() => void result.refresh()}
          >
            {retryIn > 0
              ? t('analytics.retry_in', {
                  defaultValue: 'Retry in {{seconds}} s',
                  seconds: retryIn,
                })
              : t('common.retry')}
          </Button>
        </div>
      ) : null}
      {!page && result.loading ? <Skeleton height={96} /> : null}
      {result.data?.cutoff ? (
        <p>
          {t('analytics.error_breakdown.compacted', {
            defaultValue: 'Messages before {{cutoff}} are no longer kept.',
            cutoff: formatDateTime(result.data.cutoff, locale, resolvedRange.time_zone),
          })}
        </p>
      ) : null}
      {page && page.events.length === 0 && !result.data?.cutoff ? (
        <p>
          {t('analytics.error_breakdown.no_events', {
            defaultValue: 'No events are left for this error.',
          })}
        </p>
      ) : null}
      {page && page.events.length > 0 ? (
        <ul className={styles.events} aria-busy={result.loading}>
          {page.events.slice(0, limit).map((event) => {
            const status = event.upstream_status_code || event.proxy_status_code;
            return (
              <li key={event.attempt_id}>
                <button type="button" onClick={() => onOpen({ event, range: page.meta.range })}>
                  <span className={styles.message}>
                    {eventErrorMessage(event) ||
                      t('analytics.error_breakdown.no_message', {
                        defaultValue: 'No message was recorded',
                      })}
                  </span>
                  <span className={styles.meta}>
                    <time dateTime={event.requested_at}>
                      {formatDateTime(event.requested_at, locale, resolvedRange.time_zone)}
                    </time>
                    <span>{event.model}</span>
                    {status ? <span>HTTP {status}</span> : null}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      <div className={styles.actions}>
        {limit === FIRST_EVENTS &&
        (page?.meta.next_cursor || (page?.events.length ?? 0) > FIRST_EVENTS) ? (
          <Button
            variant="ghost"
            size="sm"
            loading={result.loading}
            onClick={() => setLimit(MORE_EVENTS)}
          >
            {t('analytics.error_breakdown.more_events', { defaultValue: 'Show more' })}
          </Button>
        ) : limit > FIRST_EVENTS ? (
          <Button variant="ghost" size="sm" onClick={() => setLimit(FIRST_EVENTS)}>
            {t('analytics.error_breakdown.less_events', { defaultValue: 'Show less' })}
          </Button>
        ) : null}
        <Link to={eventsHref}>
          {t('analytics.error_breakdown.open_events', {
            defaultValue: 'View all {{total}} in Events',
            total: formatNumber(count, locale),
          })}
        </Link>
      </div>
    </div>
  );
}

export function ErrorBreakdown({
  rows,
  resolvedRange,
  range,
  keyIds,
  keyCatalog,
  loading,
  error,
  errorStatus,
  retryAt,
  onRetry,
  locale,
}: {
  rows: DimensionRow[] | undefined;
  resolvedRange: ResolvedRange | undefined;
  range: AnalyticsRange;
  keyIds: string[];
  keyCatalog: AnalyticsKey[];
  loading: boolean;
  error: string;
  errorStatus?: number;
  retryAt?: number;
  onRetry: () => void;
  locale?: string;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [selection, setSelection] = useState<EventSelection | null>(null);
  const breakdown = useMemo(() => errorBreakdown(rows ?? []), [rows]);
  const selectedId = selection?.event.attempt_id ?? '';
  const detail = useAnalyticsLoad(
    async () => {
      if (!selection) throw new Error('No event selected');
      return analyticsApi.event(selectedId, selection.range);
    },
    JSON.stringify(['error-event-detail', selectedId, selection?.range]),
    Boolean(selection)
  );
  const selectedKey = keyCatalog.find((key) => key.key_id === selection?.event.key_id);
  const share = (count: number) => formatPercent((count / breakdown.errors) * 100, locale);
  const classes = showAll ? breakdown.classes : breakdown.classes.slice(0, TOP_CLASSES);
  const hiddenCount = breakdown.classes.length - classes.length;

  return (
    <AnalysisCard
      title={t('analytics.error_breakdown.title', { defaultValue: 'Error breakdown' })}
      description={t('analytics.error_breakdown.description', {
        defaultValue: 'All failed requests by cause. Select a cause to see its messages.',
      })}
      loading={loading}
      error={error}
      errorStatus={errorStatus}
      retryAt={retryAt}
      onRetry={onRetry}
      hasData={breakdown.errors > 0 && Boolean(resolvedRange)}
      emptyDescription={t('analytics.error_breakdown.empty', {
        defaultValue: 'No failed requests in this range.',
      })}
    >
      <p className={styles.total}>
        <strong>{formatNumber(breakdown.errors, locale)}</strong>{' '}
        {t('analytics.error_breakdown.total', {
          defaultValue: 'errors, {{share}} of all requests',
          share: formatPercent((breakdown.errors / breakdown.attempts) * 100, locale),
        })}
      </p>
      <div className={styles.split} aria-hidden="true">
        {breakdown.categories.map(({ category, count }) => (
          <i key={category} style={{ flexGrow: count, background: errorClassColor(category) }} />
        ))}
      </div>
      <ul className={styles.categories}>
        {breakdown.categories.map(({ category, count }) => (
          <li key={category}>
            <ErrorClassIcon category={category} />
            {errorClassCategoryLabel(category, t)}
            <strong>{share(count)}</strong>
          </li>
        ))}
      </ul>
      <ul className={styles.classes}>
        {classes.map(({ value, count }) => {
          const color = errorClassColor(errorClassInfo(value)?.category ?? '');
          const expanded = open === value;
          return (
            <li key={value}>
              <button
                type="button"
                className={styles.row}
                aria-expanded={expanded}
                onClick={() => setOpen(expanded ? '' : value)}
              >
                <IconChevronDown size={16} />
                <ErrorClassBadge value={value} explain={false} />
                <span className={styles.track} aria-hidden="true">
                  <i
                    style={{
                      width: `${(count / breakdown.classes[0].count) * 100}%`,
                      background: color,
                    }}
                  />
                </span>
                <strong>{formatNumber(count, locale)}</strong>
                <span className={styles.share}>{share(count)}</span>
              </button>
              {expanded && resolvedRange ? (
                <ClassEvents
                  value={value}
                  count={count}
                  range={range}
                  resolvedRange={resolvedRange}
                  keyIds={keyIds}
                  locale={locale}
                  onOpen={setSelection}
                />
              ) : null}
            </li>
          );
        })}
      </ul>
      {hiddenCount > 0 ? (
        <Button variant="ghost" size="sm" onClick={() => setShowAll(true)}>
          {t('analytics.error_breakdown.more_classes', {
            defaultValue: 'Show {{total}} more',
            total: hiddenCount,
          })}
        </Button>
      ) : showAll && breakdown.classes.length > TOP_CLASSES ? (
        <Button variant="ghost" size="sm" onClick={() => setShowAll(false)}>
          {t('analytics.error_breakdown.less_classes', {
            defaultValue: 'Show less',
          })}
        </Button>
      ) : null}
      <EventDetailSheet
        headerRange={selection?.range}
        open={Boolean(selection)}
        event={detail.data?.attempt_id === selectedId ? detail.data : null}
        loading={detail.loading}
        error={detail.error}
        keyIdentity={
          selectedKey
            ? analyticsKeyIdentity(selectedKey)
            : t('analytics.unknown_key', { defaultValue: 'Unknown key' })
        }
        onClose={() => setSelection(null)}
        onRetry={() => void detail.refresh()}
      />
    </AnalysisCard>
  );
}
