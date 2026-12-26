import { eventOutcome } from './events/eventDiagnostics';
import { ErrorClassBadge, ErrorClassIcon } from '../components/ErrorClassBadge';
import {
  errorClassCategory,
  errorClassCategoryLabel,
  errorClassInfo,
  errorSubclassLabel,
} from '../errorClass';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import antigravityLogo from '@/assets/icons/antigravity.svg';
import { Button } from '@/components/ui/Button';
import { AnalyticsCard as Card } from '@/features/analytics/components/AnalyticsCard';
import { EmptyState } from '@/components/ui/EmptyState';
import { Pagination } from '@/components/ui/Pagination';
import { Input } from '@/components/ui/Input';
import { Select, type SelectOption } from '@/components/ui/Select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/Table';
import { IconChevronRight, IconDownload, IconSettings, IconX } from '@/components/ui/icons';
import { PROVIDER_LOGOS } from '@/features/providers/brandLogos';
import { ProviderLogo } from '@/features/providers/components/ProviderLogo';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { analyticsApi } from '@/services/api';
import type {
  AnalyticsEvent,
  AnalyticsEventPage,
  AnalyticsFilters,
  AnalyticsKey,
  DimensionRow,
} from '@/types';
import { useAnalyticsFilters } from '../AnalyticsFilterContext';
import { analyticsKeyIdentity } from '../analyticsKeyFilterModel';
import { useAnalyticsViewFilters } from '../AnalyticsShellContext';
import { AsyncState } from '../components/AnalyticsShared';
import {
  formatAnalyticsEnum,
  formatCompactTokens,
  formatCostValue,
  formatDateTime,
  formatDuration,
  formatPercent,
} from '../components/analyticsFormatting';
import {
  buildAnalyticsQuery,
  DEFAULT_ANALYTICS_EVENT_FILTERS,
  freezeAnalyticsCursorQuery,
  isCredentialPseudonym,
  resolveAnalyticsRange,
  type AnalyticsEventFilters,
  type AnalyticsRange,
} from '../query';
import {
  analyticsLoadFailure,
  noteAnalyticsRetryAt,
  useAnalyticsLoad,
  useAnalyticsRetryCountdown,
} from '../useAnalyticsLoad';
import { EventColumnSettings, type EventColumnOption } from './events/EventColumnSettings';
import { EventDetailSheet } from './events/EventDetailSheet';
import { EVENTS_PAGE_SIZE, paginateEvents } from './events/eventPagination';
import {
  loadEventColumnPreferences,
  saveEventColumnPreferences,
  shortIdentifier,
  type EventColumnId,
  type EventColumnPreferences,
} from './events/eventColumns';
import {
  eventExportRequest,
  proxyRequestAttemptToOpen,
  loadEventDimensionRows,
  retentionCutoffFromError,
} from './events/eventRequests';
import { eventArrivalEstimate, eventArrivalRate, rateReasonKey } from './events/eventDiagnostics';
import styles from './events/Events.module.scss';

const eventSource = (event: AnalyticsEvent) => event.source?.trim() ?? '';

const arrivalReasonLabel = (t: TFunction, reason: string | null) =>
  t(rateReasonKey(reason), {
    defaultValue: t('analytics.rate_reason_unknown', {
      defaultValue: 'CPA could not measure token arrival for this event.',
    }),
  });

const uniqueEvents = (pages: readonly AnalyticsEventPage[]) => {
  const seen = new Set<string>();
  return pages
    .flatMap((page) => page.events)
    .filter((event) => {
      if (seen.has(event.attempt_id)) return false;
      seen.add(event.attempt_id);
      return true;
    });
};

export function Events({ range, keyIds }: { range: AnalyticsRange; keyIds: string[] }) {
  const { t, i18n } = useTranslation();
  const {
    keys,
    reportResolvedRange,
    eventFilters: filters,
    setEventFilters: setFilters,
    eventId: selectedAttemptId,
    setEventId: setSelectedAttemptId,
  } = useAnalyticsFilters();
  const [sessionDraft, setSessionDraft] = useState(filters.sessionId);
  const sessionFocused = useRef(false);
  const latestFilters = useRef(filters);
  useEffect(() => {
    latestFilters.current = filters;
    if (!sessionFocused.current) setSessionDraft(filters.sessionId);
  }, [filters]);
  const commitSession = useCallback(
    (value: string) => {
      value = value.trim();
      if (value !== latestFilters.current.sessionId) {
        setFilters({ ...latestFilters.current, sessionId: value });
      }
    },
    [setFilters]
  );
  useEffect(() => {
    if (sessionDraft === filters.sessionId) return;
    const timer = window.setTimeout(() => commitSession(sessionDraft), 400);
    return () => window.clearTimeout(timer);
  }, [sessionDraft, filters.sessionId, commitSession]);
  const [pages, setPages] = useState<AnalyticsEventPage[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState('');
  const [loadMoreRetryAt, setLoadMoreRetryAt] = useState<number>();
  const [exporting, setExporting] = useState(false);
  const [exportChoice, setExportChoice] = useState('');
  const [exportError, setExportError] = useState('');
  const [columnSettingsOpen, setColumnSettingsOpen] = useState(false);
  const [columnPreferences, setColumnPreferences] = useState<EventColumnPreferences>(
    loadEventColumnPreferences
  );
  const [activeRow, setActiveRow] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const isMobile = useMediaQuery('(max-width: 768px)');
  const { viewFilterHost, setViewFilterCount } = useAnalyticsViewFilters();

  const dimensionRequest = (dimension: string) =>
    buildAnalyticsQuery('dimensions', range, keyIds, { dimension, page_size: 500 });
  const providerDimensions = useAnalyticsLoad(
    () =>
      loadEventDimensionRows(dimensionRequest('provider'), (request) =>
        analyticsApi.dimensions(request)
      ),
    JSON.stringify(['event-provider-options', range, keyIds])
  );
  const modelDimensions = useAnalyticsLoad(
    () =>
      loadEventDimensionRows(dimensionRequest('model'), (request) =>
        analyticsApi.dimensions(request)
      ),
    JSON.stringify(['event-model-options', range, keyIds])
  );
  const credentialDimensions = useAnalyticsLoad(
    () =>
      loadEventDimensionRows(dimensionRequest('credential'), (request) =>
        analyticsApi.dimensions(request)
      ),
    JSON.stringify(['event-credential-options', range, keyIds])
  );
  const sourceDimensions = useAnalyticsLoad(
    () =>
      loadEventDimensionRows(dimensionRequest('source'), (request) =>
        analyticsApi.dimensions(request)
      ),
    JSON.stringify(['event-source-options', range, keyIds])
  );
  const failureDimensions = useAnalyticsLoad(
    () =>
      loadEventDimensionRows(dimensionRequest('failure'), (request) =>
        analyticsApi.dimensions(request)
      ),
    JSON.stringify(['event-failure-options', range, keyIds])
  );

  const requestFilters = useMemo<AnalyticsFilters>(
    () => ({
      ...(filters.provider ? { provider: [filters.provider] } : {}),
      ...(filters.model ? { model: [filters.model] } : {}),
      ...(filters.credential ? { credential_id: [filters.credential] } : {}),
      ...(filters.sessionId ? { session_id: [filters.sessionId] } : {}),
      ...(filters.proxyRequestId ? { proxy_request_id: [filters.proxyRequestId] } : {}),
      ...(filters.source ? { source: [filters.source] } : {}),
      ...(filters.result ? { result: filters.result } : {}),
      ...(filters.outcome ? { outcome: filters.outcome } : {}),
      ...(filters.errorClass ? { error_class: [filters.errorClass] } : {}),
    }),
    [filters]
  );
  const hasFilters = Object.keys(requestFilters).length > 0;
  const activeFilterCount = Object.keys(requestFilters).length;
  useEffect(() => {
    setViewFilterCount(activeFilterCount);
    return () => setViewFilterCount(0);
  }, [activeFilterCount, setViewFilterCount]);
  const request = useMemo(
    () =>
      buildAnalyticsQuery('events', range, keyIds, {
        page_size: EVENTS_PAGE_SIZE,
        ...(hasFilters ? { filters: requestFilters } : {}),
      }),
    [hasFilters, keyIds, range, requestFilters]
  );
  const scope = JSON.stringify(request);
  const scopeRef = useRef(scope);
  // `useAnalyticsLoad` reduces a failure to its message, so the retention cutoff CPA reports in
  // the error envelope is captured here while the ApiError is still in hand.
  const [retentionCutoff, setRetentionCutoff] = useState('');
  const result = useAnalyticsLoad(async () => {
    try {
      const page = await analyticsApi.events(request);
      setRetentionCutoff('');
      return page;
    } catch (caught) {
      setRetentionCutoff(retentionCutoffFromError(caught));
      throw caught;
    }
  }, scope);
  const retryDeadline = Math.max(
    result.retryAt ?? 0,
    loadMoreRetryAt ?? 0,
    providerDimensions.retryAt ?? 0,
    modelDimensions.retryAt ?? 0,
    credentialDimensions.retryAt ?? 0,
    sourceDimensions.retryAt ?? 0,
    failureDimensions.retryAt ?? 0
  );
  const retryIn = useAnalyticsRetryCountdown(retryDeadline || undefined);
  const retryLabel =
    retryIn > 0
      ? t('analytics.retry_in', { defaultValue: 'Retry in {{seconds}} s', seconds: retryIn })
      : t('common.retry');
  const retentionMessage = retentionCutoff
    ? t('analytics.events_retention_compacted', {
        cutoff: formatDateTime(retentionCutoff, i18n.resolvedLanguage),
        defaultValue: 'Events older than {{cutoff}} were compacted; narrow the range.',
      })
    : '';

  useEffect(() => {
    scopeRef.current = scope;
    setLoadingMore(false);
    setLoadMoreError('');
    setLoadMoreRetryAt(undefined);
    setRetentionCutoff('');
    setActiveRow(0);
    setCurrentPage(1);
  }, [scope]);

  // A binding link filters by one proxy request; open its attempt once the first page arrives.
  const autoOpenedRequest = useRef('');
  const [loadedScope, setLoadedScope] = useState('');
  useEffect(() => {
    const requestId = filters.proxyRequestId;
    if (!requestId || selectedAttemptId || autoOpenedRequest.current === requestId) return;
    // The previous scope's page lingers while the filtered one loads; wait for this scope's rows.
    if (!result.data || loadedScope !== scope) return;
    autoOpenedRequest.current = requestId;
    const attemptId = proxyRequestAttemptToOpen(
      result.data.events.filter((event) => event.proxy_request_id === requestId),
      filters.boundCredential
    );
    if (attemptId) setSelectedAttemptId(attemptId);
  }, [
    filters.boundCredential,
    filters.proxyRequestId,
    loadedScope,
    result.data,
    scope,
    selectedAttemptId,
    setSelectedAttemptId,
  ]);

  useEffect(() => {
    if (!result.data) return;
    setLoadedScope(scopeRef.current);
    setPages([result.data]);
    setCurrentPage(1);
    setActiveRow(0);
    setLoadMoreError('');
  }, [result.data]);

  const effectivePages = useMemo(
    () => (pages.length ? pages : result.data ? [result.data] : []),
    [pages, result.data]
  );
  const events = useMemo(() => uniqueEvents(effectivePages), [effectivePages]);
  const paginatedEvents = useMemo(() => paginateEvents(events, currentPage), [currentPage, events]);
  const visibleEvents = paginatedEvents.pageItems;
  const lastPage = effectivePages[effectivePages.length - 1];
  const nextCursor = lastPage?.meta.next_cursor ?? '';
  const firstPage = effectivePages[0];
  const totalCount = firstPage?.total_count;
  const keyById = useMemo(() => new Map(keys.map((key) => [key.key_id, key])), [keys]);
  const sourceValues = useMemo(
    () => [...new Set([...events.map(eventSource), filters.source].filter(Boolean))].sort(),
    [events, filters.source]
  );
  const selectedEvent = events.find((event) => event.attempt_id === selectedAttemptId) ?? null;
  const selectedKey = selectedEvent ? keyById.get(selectedEvent.key_id) : undefined;
  const totalPages =
    totalCount === undefined
      ? paginatedEvents.totalPages + (nextCursor ? 1 : 0)
      : Math.max(paginatedEvents.totalPages, Math.ceil(totalCount / EVENTS_PAGE_SIZE));

  const eventRange = firstPage?.meta.range ?? resolveAnalyticsRange(range);
  useEffect(() => {
    if (firstPage?.meta.range) reportResolvedRange(range, firstPage.meta.range);
  }, [firstPage?.meta.range, range, reportResolvedRange]);
  const detail = useAnalyticsLoad(
    async () => {
      if (!selectedAttemptId) throw new Error('No event selected');
      return analyticsApi.event(selectedAttemptId, eventRange);
    },
    JSON.stringify(['event-detail', selectedAttemptId, eventRange]),
    Boolean(selectedAttemptId)
  );

  const allOption = (label: string) => ({ value: '', label });
  const providerOptions = [
    allOption(t('analytics.all_providers', { defaultValue: 'All providers' })),
    ...[...new Set((providerDimensions.data ?? []).map((row) => row.value).filter(Boolean))].map(
      (value) => {
        const brand =
          (
            {
              openai: 'openaiCompatibility',
              'openai-compatible': 'openaiCompatibility',
              'openai-compatibility': 'openaiCompatibility',
              'gemini-cli': 'gemini',
              'vertex-ai': 'vertex',
            } as Record<string, string>
          )[value] ?? value;
        const logo =
          value === 'antigravity'
            ? { src: antigravityLogo }
            : Object.entries(PROVIDER_LOGOS).find(([id]) => id === brand)?.[1];
        return {
          value,
          label: formatAnalyticsEnum(t, 'provider', value),
          icon: logo ? <ProviderLogo logo={logo} /> : undefined,
        };
      }
    ),
  ];
  const modelOptions = [
    allOption(t('analytics.all_models', { defaultValue: 'All models' })),
    ...[...new Set((modelDimensions.data ?? []).map((row) => row.value).filter(Boolean))].map(
      (value) => ({ value, label: value })
    ),
  ];
  // The dimension groups unattributed attempts as "Unknown"; only real pseudonyms can filter.
  const credentialName = (row: Pick<DimensionRow, 'credential_label' | 'credential_filename'>) =>
    row.credential_label?.trim() || row.credential_filename?.trim() || '';
  const credentialOptions = [
    allOption(t('analytics.all_credentials', { defaultValue: 'All credentials' })),
    ...(credentialDimensions.data ?? [])
      .filter((row) => isCredentialPseudonym(row.value))
      // Named credentials alphabetically; removed ones known only by a short id go last.
      .sort(
        (left, right) =>
          +!credentialName(left) - +!credentialName(right) ||
          credentialName(left).localeCompare(credentialName(right))
      )
      .map((row) => {
        const filename = row.credential_filename?.trim();
        return {
          value: row.value,
          label: credentialName(row) || shortIdentifier(row.value),
          description: filename && filename !== credentialName(row) ? filename : undefined,
        };
      }),
  ];
  const sourceOptions = [
    allOption(t('analytics.all_sources', { defaultValue: 'All sources' })),
    ...[
      ...new Set(
        (sourceDimensions.data ?? []).some((row) => row.value)
          ? (sourceDimensions.data ?? []).map((row) => row.value).filter(Boolean)
          : sourceValues
      ),
    ].map((value) => ({
      value,
      label: formatAnalyticsEnum(t, 'source', value),
    })),
  ];
  const errorValues = [
    ...new Set(
      (failureDimensions.data ?? [])
        .map((row) => row.value)
        .filter((value) => Boolean(value) && value !== 'success')
    ),
  ];
  const errorCategories = [...new Set(errorValues.map(errorClassCategory).filter(Boolean))];
  const errorOptions = [
    allOption(t('analytics.all_error_classes', { defaultValue: 'All error classes' })),
    ...errorCategories.map((category) => ({
      value: category,
      icon: <ErrorClassIcon category={category} />,
      label: errorClassCategoryLabel(category, t),
      description: t('analytics.all_error_classes', { defaultValue: 'All error classes' }),
    })),
    ...errorValues.map((value) => {
      const info = errorClassInfo(value);
      return {
        value,
        label: info ? errorSubclassLabel(value, t) : formatAnalyticsEnum(t, 'error_class', value),
        description: info ? errorClassCategoryLabel(info.category, t) : undefined,
        icon: info ? <ErrorClassIcon category={info.category} /> : undefined,
      };
    }),
  ];

  const columnOptions: EventColumnOption[] = [
    ['timestamp', t('analytics.time')],
    ['api_key', t('analytics.key')],
    ['source', t('analytics.source', { defaultValue: 'Source' })],
    ['model', t('analytics.model')],
    ['service_tier', t('analytics.service_tier', { defaultValue: 'Service tier' })],
    ['result', t('analytics.result', { defaultValue: 'Result' })],
    ['error_class', t('analytics.error_class', { defaultValue: 'Error class' })],
    ['request_type', t('analytics.request', { defaultValue: 'Request' })],
    ['latency', t('analytics.latency')],
    ['speed', t('analytics.speed', { defaultValue: 'Arrival rate' })],
    ['total_tokens', t('analytics.total_tokens')],
    ['cache_read_rate', t('analytics.cache_read_rate', { defaultValue: 'Cache read rate' })],
    ['total_cost', t('analytics.known_cost')],
    ['executor_type', t('analytics.executor', { defaultValue: 'Executor' })],
  ].map(([id, label]) => ({ id: id as EventColumnId, label }));
  const labelByColumn = new Map(columnOptions.map((column) => [column.id, column.label]));
  const visibleColumns = columnPreferences.order.filter((id) =>
    columnPreferences.visible.includes(id)
  );

  const updateFilter = <K extends keyof AnalyticsEventFilters>(
    name: K,
    value: AnalyticsEventFilters[K]
  ) => {
    setFilters({
      ...filters,
      ...(name === 'outcome' ? { result: '' } : name === 'result' ? { outcome: '' } : {}),
      [name]: value,
    });
  };

  const loadMore = async (): Promise<boolean> => {
    if (!nextCursor || !firstPage || loadingMore) return false;
    const startedScope = scope;
    setLoadingMore(true);
    setLoadMoreError('');
    try {
      const next = await analyticsApi.events(
        freezeAnalyticsCursorQuery(request, nextCursor, firstPage.meta.range)
      );
      if (scopeRef.current === startedScope) {
        setPages((current) => [...current, next]);
        setLoadMoreRetryAt(undefined);
        return true;
      }
    } catch (caught) {
      const failed = analyticsLoadFailure(caught);
      noteAnalyticsRetryAt(failed.retryAt);
      if (scopeRef.current === startedScope) {
        setLoadMoreError(caught instanceof Error ? caught.message : t('common.error'));
        setLoadMoreRetryAt(failed.retryAt);
      }
    } finally {
      if (scopeRef.current === startedScope) setLoadingMore(false);
    }
    return false;
  };

  const goToPage = async (page: number) => {
    if (page <= 0 || page === currentPage) return;
    if (page <= paginatedEvents.totalPages) {
      setCurrentPage(page);
      setActiveRow(0);
      return;
    }
    if (page !== paginatedEvents.totalPages + 1 || !nextCursor) return;
    if (await loadMore()) {
      setCurrentPage(page);
      setActiveRow(0);
    }
  };

  const exportRows = async (format: 'csv' | 'json') => {
    if (exporting) return;
    setExportChoice('');
    setExporting(true);
    setExportError('');
    try {
      const response = await analyticsApi.exportEvents(eventExportRequest(request), { format });
      const blob = response.data instanceof Blob ? response.data : new Blob([response.data]);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `analytics-events.${format}`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (caught) {
      setExportError(caught instanceof Error ? caught.message : t('common.error'));
    } finally {
      setExporting(false);
    }
  };

  const keyIdentity = (event: AnalyticsEvent) => {
    const key = keyById.get(event.key_id);
    return key
      ? analyticsKeyIdentity(key)
      : t('analytics.unknown_key', { defaultValue: 'Unknown key' });
  };
  // Phone rows show the key's label alone; the short id only stands in when there is no label.
  const keyLabel = (event: AnalyticsEvent) => {
    const key = keyById.get(event.key_id);
    return key
      ? key.label || key.short_key_id
      : t('analytics.unknown_key', { defaultValue: 'Unknown key' });
  };

  const renderCell = (column: EventColumnId, event: AnalyticsEvent): ReactNode => {
    const tokens = formatCompactTokens(event.tokens.total, i18n.resolvedLanguage);
    const cost = formatCostValue(event.known_cost_usd, i18n.resolvedLanguage);
    const arrival = eventArrivalRate(event);
    switch (column) {
      case 'timestamp':
        return (
          <span title={event.requested_at}>
            {formatDateTime(event.requested_at, i18n.resolvedLanguage)}
          </span>
        );
      case 'api_key':
        return <span title={shortIdentifier(event.key_id)}>{keyIdentity(event)}</span>;
      case 'source':
        return eventSource(event)
          ? formatAnalyticsEnum(t, 'source', eventSource(event))
          : event.import_batch_id
            ? t('analytics.imported_event', { defaultValue: 'Imported' })
            : '—';
      case 'model':
        return (
          <span className={styles.stackedCell}>
            <span>{event.model || '—'}</span>
            <small>{event.requested_alias || '—'}</small>
          </span>
        );
      case 'service_tier':
        return (
          <span className={styles.stackedCell}>
            <span>{formatAnalyticsEnum(t, 'service_tier', event.service_tier_used)}</span>
            <small>
              {t('analytics.requested_tier_short', { defaultValue: 'Requested' })}:{' '}
              {formatAnalyticsEnum(t, 'service_tier', event.service_tier_requested)}
            </small>
          </span>
        );
      case 'executor_type':
        return formatAnalyticsEnum(t, 'executor', event.executor_type);
      case 'error_class':
        return <ErrorClassBadge value={event.error_class} />;
      case 'result':
        return (
          <span
            className={
              eventOutcome(event) === 'canceled'
                ? styles.canceledBadge
                : eventOutcome(event) === 'succeeded'
                  ? styles.successBadge
                  : styles.failureBadge
            }
          >
            {eventOutcome(event) === 'canceled'
              ? t('analytics.events.canceled')
              : eventOutcome(event) === 'succeeded'
                ? t('common.success')
                : t('common.failure')}
          </span>
        );
      case 'request_type':
        return formatAnalyticsEnum(t, 'endpoint', event.endpoint_class);
      case 'latency':
        return (
          <span className={styles.stackedCell}>
            <span>{formatDuration(event.latency_ms, i18n.resolvedLanguage)}</span>
            <small>
              {t('analytics.ttft', { defaultValue: 'TTFT' })}:{' '}
              {event.time_to_first_token_ms === null
                ? '—'
                : formatDuration(event.time_to_first_token_ms, i18n.resolvedLanguage)}
            </small>
          </span>
        );
      case 'speed':
        if (arrival.status === 'unavailable') {
          const estimate = eventArrivalEstimate(event);
          if (estimate?.status !== 'estimated') {
            return (
              <span title={arrivalReasonLabel(t, arrival.reason)}>
                {t('analytics.unavailable', { defaultValue: 'Unavailable' })}
              </span>
            );
          }
          const estimatedText = t('analytics.tokens_per_second', {
            value: new Intl.NumberFormat(i18n.resolvedLanguage, {
              maximumFractionDigits: 1,
            }).format(estimate.tokensPerSecond),
            defaultValue: '{{value}} tokens/s',
          });
          return (
            <span
              className={styles.speedWithEstimate}
              title={t('analytics.estimate_hint', {
                defaultValue:
                  'Median arrival rate of earlier comparable requests. It is not a measured rate for this request and does not predict provider decode speed.',
              })}
              aria-label={t('analytics.estimated_arrival_rate_aria', {
                value: estimatedText,
                defaultValue: 'Estimated arrival rate: {{value}}',
              })}
            >
              {estimatedText}
              <small className={styles.speedEstimateBadge}>
                {t('analytics.estimate_badge', { defaultValue: 'EST' })}
              </small>
            </span>
          );
        }
        {
          const speedText = t('analytics.tokens_per_second', {
            value: new Intl.NumberFormat(i18n.resolvedLanguage, {
              maximumFractionDigits: 1,
            }).format(arrival.tokensPerSecond),
            defaultValue: '{{value}} tokens/s',
          });
          const title =
            arrival.status === 'legacy'
              ? t('analytics.legacy_speed_hint', {
                  defaultValue: 'Recorded by an older CPA version. Not a measured arrival rate.',
                })
              : arrival.estimated
                ? t('analytics.speed_estimate_hint', {
                    defaultValue: 'Approximate: CPA counted these tokens with its local tokenizer.',
                  })
                : undefined;
          const approximate = arrival.estimated;
          return (
            <span
              className={title ? styles.speedWithEstimate : undefined}
              title={title}
              aria-label={
                approximate
                  ? t('analytics.arrival_rate_approx_aria', {
                      value: speedText,
                      defaultValue: 'Approximate arrival rate: {{value}}',
                    })
                  : undefined
              }
            >
              {speedText}
              {arrival.status === 'legacy' ? (
                <small className={styles.speedEstimateBadge}>
                  {t('analytics.legacy_badge', { defaultValue: 'Legacy' })}
                </small>
              ) : null}
            </span>
          );
        }
      case 'total_tokens':
        return <span title={tokens.title}>{tokens.text}</span>;
      case 'cache_read_rate':
        return event.tokens.quality === 'exact' && event.tokens.input > 0
          ? formatPercent(
              (event.tokens.cache_read / event.tokens.input) * 100,
              i18n.resolvedLanguage
            )
          : '—';
      case 'total_cost':
        return <span title={cost.title}>{cost.text}</span>;
    }
  };

  // One accessible name per row: the row is the interactive target, not the cells inside it.
  const rowLabel = (event: AnalyticsEvent) =>
    t('analytics.event_row_label', {
      time: formatDateTime(event.requested_at, i18n.resolvedLanguage),
      model: event.model || t('analytics.unknown_model', { defaultValue: 'Unknown model' }),
      result:
        eventOutcome(event) === 'canceled'
          ? t('analytics.events.canceled')
          : eventOutcome(event) === 'succeeded'
            ? t('common.success')
            : t('common.failure'),
      defaultValue: '{{time}}, {{model}}, {{result}}. Open event details',
    });

  const moveRow = (
    keyEvent: ReactKeyboardEvent<HTMLTableRowElement>,
    index: number,
    attemptId: string
  ) => {
    if (keyEvent.key === 'Enter' || keyEvent.key === ' ') {
      keyEvent.preventDefault();
      setSelectedAttemptId(attemptId);
      return;
    }
    let next: number;
    if (keyEvent.key === 'ArrowDown') next = Math.min(visibleEvents.length - 1, index + 1);
    else if (keyEvent.key === 'ArrowUp') next = Math.max(0, index - 1);
    else if (keyEvent.key === 'Home') next = 0;
    else if (keyEvent.key === 'End') next = visibleEvents.length - 1;
    else return;
    keyEvent.preventDefault();
    setActiveRow(next);
    const rows = keyEvent.currentTarget.parentElement?.children;
    (rows?.[next] as HTMLTableRowElement | undefined)?.focus();
  };

  const selectField = (
    label: string,
    value: string,
    onChange: (value: string) => void,
    options: SelectOption[],
    search?: { placeholder: string }
  ) => (
    <label className={styles.control}>
      <span>{label}</span>
      <Select
        value={value}
        onChange={onChange}
        options={options}
        ariaLabel={label}
        dropdownMinWidth={options.some((option) => option.description) ? 260 : undefined}
        {...(search
          ? {
              searchable: true,
              searchPlaceholder: search.placeholder,
              emptyLabel: t('analytics.no_matching_options', { defaultValue: 'No matches' }),
              dropdownMinWidth: 320,
            }
          : {})}
      />
    </label>
  );
  const dimensionErrors = [
    providerDimensions,
    modelDimensions,
    credentialDimensions,
    sourceDimensions,
    failureDimensions,
  ].filter((dimension) => Boolean(dimension.error));

  // The shell's filter card lays these out beside its own fields, inline on desktop and inside the
  // filter sheet on phones: Session ID joins the range and key row, the selects get their own.
  const filterFields = (
    <>
      <label className={`${styles.control} ${styles.sessionControl}`}>
        <span>{t('analytics.event_detail.session_id', { defaultValue: 'Session ID' })}</span>
        <Input
          className={styles.sessionInput}
          spellCheck={false}
          autoComplete="off"
          aria-label={t('analytics.event_detail.session_id', { defaultValue: 'Session ID' })}
          value={sessionDraft}
          maxLength={256}
          onFocus={() => {
            sessionFocused.current = true;
          }}
          onChange={(event) => setSessionDraft(event.target.value)}
          onBlur={() => {
            sessionFocused.current = false;
            commitSession(sessionDraft);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commitSession(sessionDraft);
          }}
          placeholder={t('analytics.event_detail.session_id_exact', {
            defaultValue: 'Exact session ID',
          })}
        />
      </label>
      <div id="analytics-events-filters" className={styles.filterGrid}>
        {selectField(
          t('analytics.provider'),
          filters.provider,
          (value) => updateFilter('provider', value),
          providerOptions
        )}
        {selectField(
          t('analytics.model'),
          filters.model,
          (value) => updateFilter('model', value),
          modelOptions,
          { placeholder: t('analytics.search_models', { defaultValue: 'Search models' }) }
        )}
        {selectField(
          t('analytics.credential', { defaultValue: 'Credential' }),
          filters.credential,
          (value) => updateFilter('credential', value),
          credentialOptions,
          { placeholder: t('analytics.search_credentials', { defaultValue: 'Search credentials' }) }
        )}
        {selectField(
          t('analytics.source', { defaultValue: 'Source' }),
          filters.source,
          (value) => updateFilter('source', value),
          sourceOptions
        )}
        {selectField(
          t('analytics.events.outcome'),
          filters.outcome,
          (value) => updateFilter('outcome', value as AnalyticsEventFilters['outcome']),
          [
            { value: '', label: t('analytics.all_results') },
            { value: 'succeeded', label: t('common.success') },
            { value: 'failed', label: t('common.failure') },
            { value: 'canceled', label: t('analytics.events.canceled') },
          ]
        )}
        {selectField(
          t('analytics.error_class', { defaultValue: 'Error class' }),
          filters.errorClass,
          (value) => updateFilter('errorClass', value),
          errorOptions
        )}
        <Button
          variant="secondary"
          className={styles.clearFilters}
          disabled={!hasFilters}
          onClick={() => {
            setSessionDraft('');
            setFilters(DEFAULT_ANALYTICS_EVENT_FILTERS);
          }}
        >
          {t('analytics.clear_filters', { defaultValue: 'Clear filters' })}
        </Button>
        {filters.proxyRequestId || sourceDimensions.error ? (
          <div className={styles.filterFooter}>
            {filters.proxyRequestId ? (
              <span className={styles.requestFilter}>
                <span className={styles.requestFilterLabel}>
                  {t('analytics.events.proxy_request_filter', {
                    defaultValue: 'Request {{id}}',
                    id: shortIdentifier(filters.proxyRequestId),
                  })}
                </span>
                <button
                  type="button"
                  className={styles.requestFilterClear}
                  aria-label={t('analytics.events.proxy_request_filter_clear', {
                    defaultValue: 'Remove the request filter',
                  })}
                  onClick={() =>
                    setFilters({ ...filters, proxyRequestId: '', boundCredential: '' })
                  }
                >
                  <IconX size={12} aria-hidden="true" />
                </button>
              </span>
            ) : null}
            {sourceDimensions.error && (
              <span className={styles.sourceNotice}>
                {t('analytics.source_loaded_fallback', {
                  defaultValue:
                    'CPA did not return Source options; this control uses values from loaded events.',
                })}
              </span>
            )}
          </div>
        ) : null}
        {dimensionErrors.map(({ error, refresh }, index) => (
          <div
            className={`error-box ${styles.filterError}`}
            role="alert"
            key={`${index}:${String(error)}`}
          >
            <span>{String(error)}</span>
            <Button variant="secondary" onClick={() => void refresh()} disabled={retryIn > 0}>
              {retryLabel}
            </Button>
          </div>
        ))}
      </div>
    </>
  );

  return (
    <>
      {viewFilterHost && createPortal(filterFields, viewFilterHost)}

      {result.error && effectivePages.length === 0 ? (
        <Card>
          <EmptyState
            title={t('analytics.load_failed')}
            description={retentionMessage || result.error}
            action={
              <Button
                variant="secondary"
                onClick={() => void result.refresh()}
                disabled={retryIn > 0}
              >
                {retryLabel}
              </Button>
            }
          />
        </Card>
      ) : (
        <AsyncState
          loading={result.loading}
          error=""
          errorStatus={result.errorStatus}
          retryAt={result.retryAt}
          stale={lastPage?.meta.degraded}
          onRetry={() => void result.refresh()}
        >
          {effectivePages.length > 0 && (
            <Card
              title={t('analytics.events')}
              extra={
                <div className={styles.tableActions}>
                  {!isMobile && (
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={<IconSettings size={16} />}
                      onClick={() => setColumnSettingsOpen(true)}
                    >
                      {t('analytics.columns', { defaultValue: 'Columns' })}
                    </Button>
                  )}
                  <Select
                    value={exportChoice}
                    onChange={(value) => {
                      if (value) void exportRows(value as 'csv' | 'json');
                    }}
                    options={[
                      {
                        value: '',
                        label: t('analytics.export_menu', { defaultValue: 'Export' }),
                        icon: <IconDownload size={16} aria-hidden="true" />,
                      },
                      {
                        value: 'csv',
                        label: t('analytics.export_csv', { defaultValue: 'Export CSV' }),
                      },
                      {
                        value: 'json',
                        label: t('analytics.export_json', { defaultValue: 'Export JSON' }),
                      },
                    ]}
                    ariaLabel={t('analytics.export_menu', { defaultValue: 'Export' })}
                    disabled={exporting}
                    fullWidth={false}
                    className={styles.exportSelect}
                  />
                </div>
              }
            >
              {result.error && (
                <div className="error-box" role="alert">
                  <span title={retentionMessage ? result.error : undefined}>
                    {retentionMessage || result.error}
                  </span>
                  <Button
                    variant="secondary"
                    onClick={() => void result.refresh()}
                    disabled={retryIn > 0}
                  >
                    {retryLabel}
                  </Button>
                </div>
              )}
              {exportError && (
                <div className="error-box" role="alert">
                  {exportError}
                </div>
              )}
              {events.length === 0 ? (
                <EmptyState
                  title={t('analytics.no_data_title')}
                  description={
                    hasFilters
                      ? t('analytics.no_matching_events', {
                          defaultValue: 'No events match the active range and filters.',
                        })
                      : t('analytics.no_events_description')
                  }
                />
              ) : isMobile ? (
                <ul className={styles.eventList}>
                  {visibleEvents.map((event) => (
                    <li key={event.attempt_id}>
                      <button
                        type="button"
                        className={styles.eventRowButton}
                        aria-label={rowLabel(event)}
                        onClick={() => setSelectedAttemptId(event.attempt_id)}
                      >
                        <span className={styles.eventRowBody}>
                          <span className={styles.eventRowModel}>
                            <i className={styles.eventRowDot} data-outcome={eventOutcome(event)} />
                            {event.model || '—'}
                          </span>
                          <span className={styles.eventRowMeta}>
                            <span title={event.requested_at}>
                              {formatDateTime(event.requested_at, i18n.resolvedLanguage)}
                            </span>
                            <span>{keyLabel(event)}</span>
                          </span>
                        </span>
                        <IconChevronRight size={18} className={styles.eventRowChevron} />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <Table
                  role="grid"
                  className={styles.eventsTable}
                  aria-label={t('analytics.events')}
                  aria-rowcount={totalCount === undefined ? undefined : totalCount + 1}
                >
                  <TableHeader>
                    <TableRow>
                      {visibleColumns.map((column) => (
                        <TableHead key={column}>{labelByColumn.get(column)}</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visibleEvents.map((event, index) => (
                      <TableRow
                        key={event.attempt_id}
                        className={styles.eventRow}
                        // Roving tabIndex: the body is a single tab stop whatever the row count.
                        tabIndex={index === Math.min(activeRow, visibleEvents.length - 1) ? 0 : -1}
                        aria-label={rowLabel(event)}
                        onFocus={() => setActiveRow(index)}
                        onClick={() => setSelectedAttemptId(event.attempt_id)}
                        onKeyDown={(keyEvent) => moveRow(keyEvent, index, event.attempt_id)}
                      >
                        {visibleColumns.map((column) => (
                          <TableCell key={column}>{renderCell(column, event)}</TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
              {events.length > 0 && (
                <div className={styles.pagination}>
                  <span role="status" aria-live="polite">
                    {totalCount === undefined
                      ? t('analytics.events_page', {
                          start: (paginatedEvents.currentPage - 1) * EVENTS_PAGE_SIZE + 1,
                          end:
                            (paginatedEvents.currentPage - 1) * EVENTS_PAGE_SIZE +
                            visibleEvents.length,
                          defaultValue: 'Showing {{start}}–{{end}}',
                        })
                      : t('analytics.events_page_total', {
                          start: (paginatedEvents.currentPage - 1) * EVENTS_PAGE_SIZE + 1,
                          end:
                            (paginatedEvents.currentPage - 1) * EVENTS_PAGE_SIZE +
                            visibleEvents.length,
                          total: totalCount,
                          defaultValue: 'Showing {{start}}–{{end}} of {{total}}',
                        })}
                  </span>
                  <Pagination
                    currentPage={paginatedEvents.currentPage}
                    totalPages={totalPages}
                    onPageChange={(page) => void goToPage(page)}
                    pageLabel={t('analytics.page_of', {
                      page: paginatedEvents.currentPage,
                      defaultValue: 'Page {{page}}',
                    })}
                    previousLabel={t('analytics.previous_page', {
                      defaultValue: 'Previous',
                    })}
                    nextLabel={
                      retryIn > 0 ? retryLabel : t('analytics.next_page', { defaultValue: 'Next' })
                    }
                    ariaLabel={t('analytics.events_pagination', {
                      defaultValue: 'Attempt history pagination',
                    })}
                    previousDisabled={retryIn > 0}
                    nextDisabled={
                      retryIn > 0 ||
                      paginatedEvents.currentPage >= totalPages ||
                      (!nextCursor && paginatedEvents.currentPage >= paginatedEvents.totalPages)
                    }
                    nextLoading={loadingMore}
                  />
                </div>
              )}
              {loadMoreError && (
                <div className="error-box" role="alert">
                  {loadMoreError}
                </div>
              )}
            </Card>
          )}
        </AsyncState>
      )}

      <EventColumnSettings
        open={columnSettingsOpen}
        options={columnOptions}
        preferences={columnPreferences}
        onClose={() => setColumnSettingsOpen(false)}
        onApply={(next) => {
          setColumnPreferences(next);
          saveEventColumnPreferences(next);
          setColumnSettingsOpen(false);
        }}
      />
      <EventDetailSheet
        headerRange={eventRange}
        open={Boolean(selectedAttemptId)}
        event={detail.data?.attempt_id === selectedAttemptId ? detail.data : null}
        loading={detail.loading}
        error={detail.error}
        keyIdentity={
          detail.data
            ? keyIdentity(detail.data)
            : selectedEvent
              ? keyIdentity(selectedEvent)
              : selectedKey
                ? analyticsKeyIdentity(selectedKey as AnalyticsKey)
                : t('analytics.unknown_key', { defaultValue: 'Unknown key' })
        }
        onClose={() => setSelectedAttemptId('')}
        onRetry={() => void detail.refresh()}
      />
    </>
  );
}
