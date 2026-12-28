import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import { Skeleton } from '@/components/ui/Skeleton';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { capabilitiesApi } from '@/services/api';
import type { ManagementCapabilities } from '@/types';
import { useAnalyticsFilters } from './AnalyticsFilterContext';
import { AnalyticsLoadScope } from './AnalyticsLoadScope';
import {
  AnalyticsRefreshContext,
  analyticsRefreshFailure,
  noteAnalyticsManualRefreshCompleted,
  registerAnalyticsAutoRefreshOwner,
  type AnalyticsRefreshCoordinator,
} from './analyticsRefreshState';
import { AnalyticsTabs } from './AnalyticsTabs';
import { AnalyticsSkeleton } from './AnalyticsSkeleton';
import { AnalyticsShellContext, useAnalyticsContentHost } from './AnalyticsShellContext';
import { AnalyticsFilterSheet } from './components/AnalyticsFilterSheet';
import { Filters } from './components/AnalyticsShared';
import { formatTime } from './components/analyticsFormatting';
import { canClaimAnalyticsContent } from './analyticsShellState';
import {
  analyticsPageFromPathname,
  analyticsPageKindFromPathname,
  type AnalyticsPageKind,
} from './navigation';
import { useAnalyticsLoad } from './useAnalyticsLoad';
import styles from './Analytics.module.scss';

export function AnalyticsShell({ pathname, children }: { pathname: string; children: ReactNode }) {
  const { t, i18n } = useTranslation();
  const kind = analyticsPageKindFromPathname(pathname);
  const page = analyticsPageFromPathname(pathname);
  const isAnalyticsPath = pathname === '/analytics' || pathname.startsWith('/analytics/');
  /** The timeline fills the page and brings its own heading and controls. */
  const isCanvas = kind === 'timeline';
  const filters = useAnalyticsFilters();
  const capabilities = useAnalyticsLoad<ManagementCapabilities>(
    () => capabilitiesApi.get(),
    'capabilities',
    isAnalyticsPath
  );
  const [contentHost, setContentHost] = useState<HTMLDivElement | null>(null);
  const [hasPortalPayload, setHasPortalPayload] = useState(false);
  const [updatedByKind, setUpdatedByKind] = useState<Partial<Record<AnalyticsPageKind, Date>>>({});
  const portalPayloadsRef = useRef(new Set<symbol>());
  const refreshersRef = useRef(
    new Map<
      AnalyticsPageKind,
      Map<symbol, { refresh: () => Promise<void>; autoRefresh: boolean }>
    >()
  );
  const refreshingRef = useRef(false);
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const setContentHostRef = useCallback((node: HTMLDivElement | null) => setContentHost(node), []);
  const isMobile = useMediaQuery('(max-width: 768px)');
  const [viewFilterHost, setViewFilterHost] = useState<HTMLElement | null>(null);
  const [viewFilterCount, setViewFilterCount] = useState(0);
  const setPortalPayloadPresent = useCallback((token: symbol, present: boolean) => {
    if (present) portalPayloadsRef.current.add(token);
    else portalPayloadsRef.current.delete(token);
    setHasPortalPayload(portalPayloadsRef.current.size > 0);
  }, []);
  const registerRefresh = useCallback<AnalyticsRefreshCoordinator['register']>(
    (pageKind, token, refresh, autoRefresh = true) => {
      const current = refreshersRef.current.get(pageKind) ?? new Map();
      const registration = { refresh, autoRefresh };
      current.set(token, registration);
      refreshersRef.current.set(pageKind, current);
      return () => {
        const registered = refreshersRef.current.get(pageKind);
        if (registered?.get(token) !== registration) return;
        registered.delete(token);
        if (registered.size === 0) refreshersRef.current.delete(pageKind);
      };
    },
    []
  );
  const markUpdated = useCallback<AnalyticsRefreshCoordinator['markUpdated']>(
    (pageKind, updatedAt) => {
      setUpdatedByKind((current) => ({ ...current, [pageKind]: updatedAt }));
    },
    []
  );
  const refreshCoordinator = useMemo(
    () => ({ register: registerRefresh, markUpdated }),
    [markUpdated, registerRefresh]
  );
  const refreshPage = useCallback(
    async (manual = true) => {
      if (refreshingRef.current) return;
      refreshingRef.current = true;
      setManualRefreshing(manual);
      try {
        const registrations = [...(refreshersRef.current.get(kind)?.values() ?? [])].filter(
          (registration) => manual || registration.autoRefresh
        );
        const results = await Promise.allSettled([
          capabilities.refreshOrThrow(),
          filters.refreshKeysOrThrow(),
          ...registrations.map(({ refresh }) => refresh()),
        ]);
        const failure = analyticsRefreshFailure(results);
        if (failure) throw failure;
      } finally {
        refreshingRef.current = false;
        setManualRefreshing(false);
        if (manual) noteAnalyticsManualRefreshCompleted();
      }
    },
    [capabilities, filters, kind]
  );
  useHeaderRefresh(refreshPage, isAnalyticsPath);
  useEffect(() => {
    if (!isAnalyticsPath) return;
    return registerAnalyticsAutoRefreshOwner(() => refreshPage(false));
  }, [isAnalyticsPath, refreshPage]);
  const value = useMemo(
    () => ({
      capabilities,
      contentHost,
      shellKind: kind,
      setPortalPayloadPresent,
      viewFilterHost,
      setViewFilterCount,
    }),
    [capabilities, contentHost, viewFilterHost, kind, setPortalPayloadPresent]
  );
  const analytics = capabilities.data?.analytics;
  const state = analytics?.state;
  const isReady =
    analytics?.supported === true && analytics.degraded === false && state === 'ready';
  const stateLabel = state
    ? t(`analytics.state_labels.${state}`)
    : t('analytics.state_labels.unavailable');
  const filterable = ['overview', 'analysis', 'keys', 'events'].includes(kind);
  const updatedAt = updatedByKind[kind];
  const mobileFilters = isAnalyticsPath && filterable && isMobile;
  const activeFilterCount = (filters.selectedKeyIds.length > 0 ? 1 : 0) + viewFilterCount;
  const filterControls = filterable && (
    <Filters
      range={filters.range}
      setRange={filters.setRange}
      resolvedRange={filters.resolvedRange}
      keys={filters.keys}
      selected={filters.selectedKeyIds}
      setSelected={filters.setSelectedKeyIds}
      keysLoading={filters.keysLoading}
      keysError={filters.keysError}
      retryKeys={() => void filters.refreshKeys()}
      sort={filters.sort}
      setSort={filters.setSort}
      showSort={kind === 'keys'}
      // The Keys catalog always ranks every key, so a key selection would do nothing there.
      keysDisabled={kind === 'keys'}
    >
      <div ref={setViewFilterHost} className={styles.viewFilters} />
    </Filters>
  );

  return (
    <AnalyticsRefreshContext.Provider value={refreshCoordinator}>
      <AnalyticsShellContext.Provider value={value}>
        {isAnalyticsPath && (
          <section
            className={isCanvas ? styles.canvasPage : styles.page}
            aria-labelledby="analytics-page-title"
            data-analytics-shell
            data-analytics-manual-refresh={manualRefreshing || undefined}
          >
            {isCanvas ? (
              <h1 id="analytics-page-title" className={styles.srOnly}>
                {t('analytics.page_title_timeline')}
              </h1>
            ) : (
              <>
                <header className={styles.header} data-analytics-header>
                  <div className={styles.headerCopy}>
                    <h1 id="analytics-page-title" data-analytics-title>
                      {t(`analytics.page_title_${page}`, {
                        defaultValue: page === 'usage' ? 'Usage' : 'Analytics Management',
                      })}
                    </h1>
                    <p className={styles.subtitle}>
                      {t(`nav_meta.analytics_${page}`, {
                        defaultValue:
                          page === 'usage'
                            ? 'Usage metrics and activity'
                            : 'Pricing, providers, and maintenance',
                      })}
                    </p>
                  </div>
                  <div className={styles.headerActions}>
                    {manualRefreshing || (capabilities.loading && Boolean(capabilities.data)) ? (
                      <span className={styles.ready} role="status" aria-live="polite">
                        <LoadingSpinner size={14} />
                        <span>{t('analytics.refreshing', { defaultValue: 'Refreshing' })}</span>
                      </span>
                    ) : capabilities.loading ? (
                      <span className={styles.statusPlaceholder} aria-hidden="true">
                        <i className={styles.readyDot} />
                        <span>
                          <Skeleton width={72} height={23} rounded={999} />
                        </span>
                      </span>
                    ) : (
                      <span className={isReady ? styles.ready : styles.degraded} role="status">
                        <i className={styles.readyDot} aria-hidden="true" />
                        <span>{stateLabel}</span>
                      </span>
                    )}
                    <span className={styles.updated} aria-live="polite">
                      {updatedAt
                        ? t('analytics.updated_at', {
                            time: formatTime(updatedAt, i18n.resolvedLanguage),
                          })
                        : t('analytics.updated_never')}
                    </span>
                  </div>
                </header>
                <AnalyticsTabs active={kind} />
              </>
            )}
            {!mobileFilters && filterControls}
            <div className={styles.contentHost} data-analytics-content-host>
              <div className={styles.contentBody} ref={setContentHostRef} data-analytics-content>
                {!hasPortalPayload && !isCanvas && <AnalyticsSkeleton />}
              </div>
            </div>
          </section>
        )}
        <div
          className={`${styles.routeSource}${isAnalyticsPath ? ` ${styles.routeConduit}` : ''}`}
          data-analytics-route-source
        >
          {children}
        </div>
        {mobileFilters && (
          <AnalyticsFilterSheet activeCount={activeFilterCount}>
            {filterControls}
          </AnalyticsFilterSheet>
        )}
      </AnalyticsShellContext.Provider>
    </AnalyticsRefreshContext.Provider>
  );
}

export function AnalyticsContentPortal({
  kind,
  children,
}: {
  kind: AnalyticsPageKind;
  children: ReactNode;
}) {
  const { contentHost, setPortalPayloadPresent, shellKind } = useAnalyticsContentHost();
  const layer = usePageTransitionLayer();
  const tokenRef = useRef(Symbol('analytics-portal-payload'));
  const canPortal = canClaimAnalyticsContent({
    hasContentHost: Boolean(contentHost),
    isCurrentLayer: layer?.isCurrentLayer ?? true,
    routeKind: kind,
    shellKind,
  });

  useLayoutEffect(() => {
    if (!canPortal) return;
    const token = tokenRef.current;
    setPortalPayloadPresent(token, true);
    return () => setPortalPayloadPresent(token, false);
  }, [canPortal, setPortalPayloadPresent]);

  if (!contentHost || !canPortal) return null;
  return createPortal(<AnalyticsLoadScope kind={kind}>{children}</AnalyticsLoadScope>, contentHost);
}
