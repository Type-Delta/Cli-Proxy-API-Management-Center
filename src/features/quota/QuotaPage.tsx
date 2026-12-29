/**
 * Quota page: provider tabs + a single credential list.
 *
 * Behavior contracts preserved by the redesign:
 * - Existing providers stay click-to-load; Devin queries once when first visible, no polling;
 * - cacheGeneration session isolation + request-id dedup (see useQuotaBatchLoader);
 * - After the file list changes, prune each provider's quota cache so deleted files never linger;
 * - useHeaderRefresh single slot: this page is the only registrant, so global refresh reloads the file list.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { authFilesApi, capabilitiesApi } from '@/services/api';
import { apiClient } from '@/services/api/client';
import { quotaHistoryApi } from '@/services/api/quotaHistory';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { IconSearch, IconX } from '@/components/ui/icons';
import { Select } from '@/components/ui/Select';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { useNow } from '@/hooks/useNow';
import { useRevealGroup } from '@/hooks/motion';
import { useAuthStore, useQuotaStore, useThemeStore } from '@/stores';
import { AUTH_FILES_CHANGED_EVENT } from '@/features/authFiles/authFilesEvents';
import { isReadOnlyScope } from '@/router/sessionAccess';
import type { AuthFileItem, ResolvedTheme } from '@/types';
import { getQuotaCacheKey } from '@/utils/quota/identity';
import { ProviderTabs } from '@/features/authFiles/components/ProviderTabs';
import { QuotaHeader } from './components/QuotaHeader';
import { QuotaCard, QuotaCardSkeleton } from './components/QuotaCard';
import { QuotaTimeline } from './components/QuotaTimeline';
import { QuotaSummary } from './components/QuotaSummary';
import { QuotaHistory } from './components/QuotaHistory';
import { quotaHistoryEnabled, quotaHistoryInputs, quotaSummaryVisible } from './quotaHistoryModel';
import { aggregateQuotaSummaries } from './quotaSummary';
import {
  CARD_ENTRANCE_BUDGET_MS,
  QUOTA_PAGE_SIZE,
  QUOTA_SORT_MODES,
  QUOTA_TAB_ORDER,
  type QuotaSortMode,
  type QuotaTabId,
} from './constants';
import {
  buildTabCounts,
  canRefreshQuotaAfterList,
  classifyQuotaFiles,
  filterEntriesByTab,
  filterEntriesBySearch,
  paginate,
  sortQuotaEntries,
  type QuotaFileEntry,
} from './logic';
import { nextRecoveryMs } from './resetSchedule';
import { QUOTA_ADAPTERS, getQuotaSetter, type QuotaCardState } from './providers';
import {
  codexCreditOverageKey,
  countCodexCreditOverageKeys,
} from './providers/codex/creditOverage';
import type { QuotaProviderType } from './providers/types';
import { useDevinQuotaAutoLoad } from './providers/devin/useDevinQuotaAutoLoad';
import { useQuotaActions } from './hooks/useQuotaActions';
import { useQuotaBatchLoader } from './hooks/useQuotaBatchLoader';
import { isQuotaSortMode, readQuotaUiState, writeQuotaUiState } from './uiState';
import styles from './QuotaPage.module.scss';

const TAB_IDS: string[] = ['all', ...QUOTA_TAB_ORDER];
const SKELETON_CARD_COUNT = 6;
const QUOTA_AUTO_REFRESH_MS = 3 * 60 * 1000;

/**
 * Existing providers display filenames; Devin's card and timeline share an
 * identity-aware display label. Keep the filename fallback stable for memoization.
 */
const displayNameFor = (name: string) => name;
/** Readings already sent to quota history; outlives the page like the quota store does. */
const recordedQuotaStates = new WeakSet<QuotaCardState>();

export function QuotaPage() {
  const { t } = useTranslation();
  const connectionStatus = useAuthStore((state) => state.connectionStatus);
  const readOnly = useAuthStore((state) => isReadOnlyScope(state.scope));
  const resolvedTheme: ResolvedTheme = useThemeStore((state) => state.resolvedTheme);

  const [files, setFiles] = useState<AuthFileItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<QuotaTabId>(() => readQuotaUiState()?.tab ?? 'all');
  const [historyChartAvailable, setHistoryChartAvailable] = useState(true);
  const [sortMode, setSortMode] = useState<QuotaSortMode>(
    () => readQuotaUiState()?.sortMode ?? 'default'
  );
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);
  // Header + tabs entrance cascade (title -> meta -> actions -> tabs, 70ms apart)
  const revealRef = useRevealGroup<HTMLDivElement>();

  const disableControls = connectionStatus !== 'connected';

  /* ---------- File list ---------- */

  const sessionGeneration = useQuotaStore((state) => state.cacheGeneration);
  const [filesGeneration, setFilesGeneration] = useState<number | null>(null);
  const listRequestRef = useRef(0);
  const loadFiles = useCallback(async () => {
    const requestId = ++listRequestRef.current;
    if (connectionStatus !== 'connected') {
      setFiles([]);
      setFilesGeneration(null);
      setLoading(false);
      return;
    }
    const isCurrent = () =>
      requestId === listRequestRef.current &&
      sessionGeneration === useQuotaStore.getState().cacheGeneration;
    setLoading(true);
    setError('');
    try {
      const data = await authFilesApi.list();
      if (!isCurrent()) return;
      setFiles(data?.files || []);
      setFilesGeneration(sessionGeneration);
    } catch (err: unknown) {
      if (!isCurrent()) return;
      const message = err instanceof Error ? err.message : t('notification.refresh_failed');
      setError(message);
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [connectionStatus, sessionGeneration, t]);

  useHeaderRefresh(loadFiles);

  useEffect(() => {
    void loadFiles();
    return () => {
      listRequestRef.current += 1;
    };
  }, [loadFiles]);

  /* ---------- Quota cache ----------
   * Declared before classification/sorting: "soonest recovery" reads it for sort keys. */

  const antigravityQuota = useQuotaStore((state) => state.antigravityQuota);
  const claudeQuota = useQuotaStore((state) => state.claudeQuota);
  const codexQuota = useQuotaStore((state) => state.codexQuota);
  const devinQuota = useQuotaStore((state) => state.devinQuota);
  const kimiQuota = useQuotaStore((state) => state.kimiQuota);
  const kiroQuota = useQuotaStore((state) => state.kiroQuota);
  const opencodeGoQuota = useQuotaStore((state) => state.opencodeGoQuota);
  const opendesignQuota = useQuotaStore((state) => state.opendesignQuota);
  const copilotQuota = useQuotaStore((state) => state.copilotQuota);
  const googleUltraQuota = useQuotaStore((state) => state.googleUltraQuota);
  const metaQuota = useQuotaStore((state) => state.metaQuota);
  const pluginQuota = useQuotaStore((state) => state.pluginQuota);
  const xaiQuota = useQuotaStore((state) => state.xaiQuota);
  const zaiQuota = useQuotaStore((state) => state.zaiQuota);

  const quotaByType = useMemo<Record<QuotaProviderType, Record<string, QuotaCardState>>>(
    () =>
      ({
        antigravity: antigravityQuota,
        claude: claudeQuota,
        codex: codexQuota,
        devin: devinQuota,
        kimi: kimiQuota,
        kiro: kiroQuota,
        'opencode-go': opencodeGoQuota,
        opendesign: opendesignQuota,
        copilot: copilotQuota,
        'google-ultra': googleUltraQuota,
        meta: metaQuota,
        plugin: pluginQuota,
        xai: xaiQuota,
        zai: zaiQuota,
      }) as unknown as Record<QuotaProviderType, Record<string, QuotaCardState>>,
    [
      antigravityQuota,
      claudeQuota,
      codexQuota,
      devinQuota,
      kimiQuota,
      kiroQuota,
      copilotQuota,
      googleUltraQuota,
      metaQuota,
      opencodeGoQuota,
      opendesignQuota,
      pluginQuota,
      xaiQuota,
      zaiQuota,
    ]
  );

  const getQuota = useCallback(
    (entry: QuotaFileEntry): QuotaCardState | undefined =>
      quotaByType[entry.type][getQuotaCacheKey(entry.file)],
    [quotaByType]
  );

  /* ---------- Classify / filter / sort / paginate ---------- */

  // Subscribe to the minute clock only under "soonest recovery". Without that gate the
  // default order would re-identify pageItems every minute and churn the refresh-all
  // loading falling-edge effect below.
  const tick = useNow(sortMode !== 'default');
  const sortNow = sortMode === 'default' ? 0 : tick;

  const entries = useMemo(() => classifyQuotaFiles(files), [files]);
  const tabCounts = useMemo(() => buildTabCounts(entries), [entries]);
  // Providers without credentials stay hidden unless a persisted selection still points at one.
  const visibleTabs = useMemo(
    () => TAB_IDS.filter((id) => id === 'all' || id === tab || (tabCounts[id] ?? 0) > 0),
    [tabCounts, tab]
  );
  // Account-level settings span every page and tab, so count over all entries.
  const codexCreditOverageCounts = useMemo(
    () =>
      countCodexCreditOverageKeys(
        entries.filter((entry) => entry.type === 'codex').map((entry) => entry.file)
      ),
    [entries]
  );
  const filteredEntries = useMemo(
    () => filterEntriesBySearch(filterEntriesByTab(entries, tab), search),
    [entries, tab, search]
  );
  const handleSearchChange = useCallback((value: string) => {
    setSearch(value);
    setPage(1);
  }, []);

  const resolveNextRecovery = useCallback(
    (entry: QuotaFileEntry) => nextRecoveryMs(entry.type, getQuota(entry), sortNow),
    [getQuota, sortNow]
  );
  // Sort before paginating: otherwise "soonest" only holds within the current page.
  const sortedEntries = useMemo(
    () => sortQuotaEntries(filteredEntries, sortMode, resolveNextRecovery),
    [filteredEntries, sortMode, resolveNextRecovery]
  );

  const { pageItems, currentPage, totalPages } = useMemo(
    () => paginate(sortedEntries, page, QUOTA_PAGE_SIZE),
    [sortedEntries, page]
  );

  const handleTabChange = useCallback((next: string) => {
    setHistoryChartAvailable(true);
    setTab(next as QuotaTabId);
    setPage(1);
    writeQuotaUiState({ tab: next as QuotaTabId });
  }, []);

  const handleSortModeChange = useCallback((next: string) => {
    if (!isQuotaSortMode(next)) return;
    setSortMode(next);
    setPage(1);
    writeQuotaUiState({ sortMode: next });
  }, []);

  const sortOptions = useMemo(
    () =>
      QUOTA_SORT_MODES.map((mode) => ({ value: mode, label: t(`quota_management.sort_${mode}`) })),
    [t]
  );

  const { loadedCount, attentionCount } = useMemo(() => {
    let loaded = 0;
    let attention = 0;
    entries.forEach((entry) => {
      const status = quotaByType[entry.type][getQuotaCacheKey(entry.file)]?.status;
      if (status === 'success') loaded += 1;
      else if (status === 'error') attention += 1;
    });
    return { loadedCount: loaded, attentionCount: attention };
  }, [entries, quotaByType]);

  // Prune: once the file list settles, each provider cache keeps only existing credentials.
  useEffect(() => {
    if (loading || error || filesGeneration !== sessionGeneration) return;
    const survivorsByType = new Map<QuotaProviderType, Set<string>>(
      QUOTA_TAB_ORDER.map((type) => [type, new Set<string>()])
    );
    entries.forEach((entry) => survivorsByType.get(entry.type)?.add(getQuotaCacheKey(entry.file)));

    QUOTA_TAB_ORDER.forEach((type) => {
      const survivors = survivorsByType.get(type) ?? new Set<string>();
      const setQuota = getQuotaSetter(QUOTA_ADAPTERS[type]);
      setQuota((prev) => {
        const staleKeys = Object.keys(prev).filter((name) => !survivors.has(name));
        if (staleKeys.length === 0) return prev;
        const next = { ...prev };
        staleKeys.forEach((name) => delete next[name]);
        return next;
      });
    });
  }, [entries, error, filesGeneration, loading, sessionGeneration]);

  /* ---------- Loading and actions ---------- */

  const { batchLoading, lastLoadedAt, loadQuota } = useQuotaBatchLoader();
  const { resettingQuotaName, armingQuotaName, refreshQuota, resetQuota, toggleManualResetArm } =
    useQuotaActions(disableControls);
  // Bumped by every arm toggle, so a listing requested before one cannot undo it.
  const armTogglesRef = useRef(0);
  const handleToggleArm = useCallback(
    async (file: AuthFileItem) => {
      const armed = await toggleManualResetArm(file);
      if (armed === null) return;
      armTogglesRef.current += 1;
      setFiles((current) =>
        current.map((item) =>
          item.name === file.name ? { ...item, manualResetArmed: armed || undefined } : item
        )
      );
    },
    [toggleManualResetArm]
  );

  // CPA changes reserve holds and armed resets on its own (a quota read can create or clear a
  // hold; an armed reset disarms once it fires). Merge just that state in, without a reload.
  const syncCredentialState = useCallback(async () => {
    if (connectionStatus !== 'connected') return;
    const armToggles = armTogglesRef.current;
    try {
      const data = await authFilesApi.list();
      if (sessionGeneration !== useQuotaStore.getState().cacheGeneration) return;
      const armCurrent = armToggles === armTogglesRef.current;
      const byName = new Map((data?.files ?? []).map((file) => [file.name, file]));
      setFiles((current) =>
        current.map((file) => {
          const next = byName.get(file.name);
          return next
            ? {
                ...file,
                quotaReserveState: next.quotaReserveState,
                manualResetArmed: armCurrent ? next.manualResetArmed : file.manualResetArmed,
              }
            : file;
        })
      );
    } catch {
      // Best effort: the next read or refresh syncs again.
    }
  }, [connectionStatus, sessionGeneration]);

  const prevBatchLoadingRef = useRef(batchLoading);
  useEffect(() => {
    const finished = prevBatchLoadingRef.current && !batchLoading;
    prevBatchLoadingRef.current = batchLoading;
    if (finished) void syncCredentialState();
  }, [batchLoading, syncCredentialState]);

  const anyArmed = files.some((file) => file.manualResetArmed === true);
  useEffect(() => {
    if (!anyArmed) return;
    const timer = window.setInterval(() => void syncCredentialState(), 60_000);
    return () => window.clearInterval(timer);
  }, [anyArmed, syncCredentialState]);

  const pendingRefreshRef = useRef<number | null>(null);
  const prevLoadingRef = useRef(loading);

  // Refresh all: reload the file list first, then batch-load every credential's quota once it
  // settles (loading falling edge). The provider tab, search, and page do not narrow it.
  const handleRefreshAll = useCallback(() => {
    if (disableControls) return;
    pendingRefreshRef.current = sessionGeneration;
    void loadFiles();
  }, [disableControls, loadFiles, sessionGeneration]);

  useEffect(() => {
    let refreshTimer: number | null = null;
    const handleAuthFilesChanged = () => {
      if (disableControls) return;
      // Cache invalidation and the change event happen in the same call stack. Defer
      // the list read until React has committed the new cache generation.
      if (refreshTimer !== null) window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => {
        refreshTimer = null;
        const generation = useQuotaStore.getState().cacheGeneration;
        pendingRefreshRef.current = generation;
        void loadFiles();
      }, 0);
    };
    window.addEventListener(AUTH_FILES_CHANGED_EVENT, handleAuthFilesChanged);
    return () => {
      window.removeEventListener(AUTH_FILES_CHANGED_EVENT, handleAuthFilesChanged);
      if (refreshTimer !== null) window.clearTimeout(refreshTimer);
    };
  }, [disableControls, loadFiles]);

  const hasLoadedQuota = loadedCount > 0 || attentionCount > 0;
  useEffect(() => {
    if (
      disableControls ||
      loading ||
      batchLoading ||
      filesGeneration !== sessionGeneration ||
      entries.length === 0
    ) {
      return;
    }

    const isStale = () => {
      if (lastLoadedAt === null) return hasLoadedQuota;
      return Date.now() - lastLoadedAt >= QUOTA_AUTO_REFRESH_MS;
    };

    const refreshIfStale = () => {
      if (document.visibilityState !== 'visible') return;
      if (!isStale()) return;
      void loadQuota(entries);
    };

    if (isStale() && document.visibilityState === 'visible') {
      void loadQuota(entries);
      return;
    }

    const remainingMs =
      lastLoadedAt === null
        ? QUOTA_AUTO_REFRESH_MS
        : Math.max(1_000, QUOTA_AUTO_REFRESH_MS - (Date.now() - lastLoadedAt));
    const timer = window.setTimeout(refreshIfStale, remainingMs);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') refreshIfStale();
    };
    const onFocus = () => refreshIfStale();
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onFocus);
    };
  }, [
    batchLoading,
    disableControls,
    entries,
    filesGeneration,
    hasLoadedQuota,
    lastLoadedAt,
    loadQuota,
    loading,
    sessionGeneration,
  ]);

  useEffect(() => {
    const wasLoading = prevLoadingRef.current;
    prevLoadingRef.current = loading;

    const requestedSession = pendingRefreshRef.current;
    if (requestedSession === null) return;
    if (requestedSession !== sessionGeneration) {
      pendingRefreshRef.current = null;
      return;
    }
    if (loading || !wasLoading) return;

    pendingRefreshRef.current = null;
    if (
      canRefreshQuotaAfterList(
        requestedSession,
        sessionGeneration,
        filesGeneration,
        Boolean(error),
        disableControls
      )
    ) {
      void loadQuota(entries);
    }
  }, [disableControls, entries, error, filesGeneration, loading, loadQuota, sessionGeneration]);

  useDevinQuotaAutoLoad(
    pageItems,
    disableControls ||
      loading ||
      batchLoading ||
      Boolean(error) ||
      filesGeneration !== sessionGeneration,
    loadQuota
  );

  const [historyAvailable, setHistoryAvailable] = useState<boolean | null>(null);
  const [historyRevision, setHistoryRevision] = useState(0);
  const [weeklyOffset, setWeeklyOffset] = useState(0);

  useEffect(() => {
    let current = true;
    setHistoryAvailable(disableControls ? false : null);
    if (!disableControls) {
      void capabilitiesApi
        .get()
        .then((capabilities) => {
          if (current)
            setHistoryAvailable(capabilities.analytics.enabled && capabilities.analytics.available);
        })
        .catch(() => {
          if (current) setHistoryAvailable(false);
        });
    }
    return () => {
      current = false;
    };
  }, [disableControls, sessionGeneration]);

  // Recording history samples is a write; read-only sessions only chart what exists.
  useEffect(() => {
    if (
      readOnly ||
      !historyAvailable ||
      batchLoading ||
      loading ||
      filesGeneration !== sessionGeneration ||
      entries.some((entry) => entry.type === tab && getQuota(entry)?.status === 'loading')
    )
      return;
    const samples = new Map<QuotaProviderType, ReturnType<typeof quotaHistoryInputs>>();
    for (const entry of entries) {
      const state = getQuota(entry);
      if (state?.status !== 'success' || recordedQuotaStates.has(state)) continue;
      recordedQuotaStates.add(state);
      samples.set(entry.type, [
        ...(samples.get(entry.type) ?? []),
        ...quotaHistoryInputs(entry, state),
      ]);
    }
    const connection = apiClient.getConnectionRevision();
    for (const [provider, values] of samples) {
      for (let i = 0; i < values.length; i += 100) {
        void quotaHistoryApi
          .record(provider, values.slice(i, i + 100))
          .then(() => {
            if (connection === apiClient.getConnectionRevision())
              setHistoryRevision((value) => value + 1);
          })
          .catch(() => {});
      }
    }
  }, [
    batchLoading,
    loading,
    entries,
    getQuota,
    tab,
    historyAvailable,
    filesGeneration,
    sessionGeneration,
    readOnly,
  ]);

  const activeSummary = useMemo(
    () => aggregateQuotaSummaries(entries, getQuota).find((summary) => summary.type === tab),
    [entries, getQuota, tab]
  );
  const historyInputs = useMemo(() => {
    const tabEntries = entries.filter((entry) => entry.type === tab);
    return {
      credentialsKey: tabEntries
        .map((entry) => getQuotaCacheKey(entry.file))
        .sort()
        .join('\0'),
      liveInputs: tabEntries.flatMap((entry) => {
        const quota = getQuota(entry);
        return quota ? quotaHistoryInputs(entry, quota) : [];
      }),
    };
  }, [entries, getQuota, tab]);
  const showHistory = tab !== 'all' && quotaHistoryEnabled(tab, historyAvailable === true);
  const historyPending = tab !== 'all' && historyAvailable === null;

  const canUseActions = !disableControls && !loading && filesGeneration === sessionGeneration;

  /* ---------- One-shot first-screen row cascade ----------
   * Flip cardsAnimated right after the first data render; rows already on screen captured
   * their own delay at mount (QuotaCard's useState initializer). Rows mounted later by a
   * tab switch / page turn / refresh receive null, so the cascade never replays. */

  const [cardsAnimated, setCardsAnimated] = useState(false);
  const enableCardEntrance = !cardsAnimated && !loading && pageItems.length > 0;
  useEffect(() => {
    if (enableCardEntrance) {
      setCardsAnimated(true);
    }
  }, [enableCardEntrance]);
  const cardEntranceDelay = (index: number): number | null => {
    if (!enableCardEntrance) return null;
    if (pageItems.length <= 1) return 0;
    return Math.round((index / (pageItems.length - 1)) * CARD_ENTRANCE_BUDGET_MS);
  };

  /* ---------- Render ---------- */

  const isEmpty = !loading && filteredEntries.length === 0;

  return (
    <div className={styles.page} ref={revealRef}>
      <QuotaHeader
        totalCount={entries.length}
        loadedCount={loadedCount}
        attentionCount={attentionCount}
        refreshing={loading || batchLoading}
        disableControls={disableControls}
        onRefreshPage={handleRefreshAll}
      />

      <section className={styles.workbench}>
        {/* Provider navigation and the search toolbar stay on separate layers so the controls do not compete. */}
        <div className={styles.tabsRow} data-reveal>
          <ProviderTabs
            types={visibleTabs}
            counts={tabCounts}
            active={tab}
            resolvedTheme={resolvedTheme}
            onChange={handleTabChange}
          />
        </div>

        {!historyPending &&
          quotaSummaryVisible(tab, historyAvailable === true, historyChartAvailable) && (
            <QuotaSummary
              entries={entries}
              quotaFor={getQuota}
              resolvedTheme={resolvedTheme}
              active={tab}
              onSelect={handleTabChange}
            />
          )}

        {historyPending && (
          <div className={styles.historyLoading} aria-busy="true">
            <LoadingSpinner />
          </div>
        )}
        {showHistory && (
          <QuotaHistory
            key={tab}
            provider={tab}
            offset={weeklyOffset}
            revision={historyRevision}
            credentialsKey={historyInputs.credentialsKey}
            summary={activeSummary}
            liveInputs={historyInputs.liveInputs}
            onAvailabilityChange={setHistoryChartAvailable}
          />
        )}

        <div className={styles.toolbar}>
          <div className={styles.search}>
            <IconSearch size={16} className={styles.searchIcon} aria-hidden="true" />
            <input
              ref={searchInputRef}
              className={styles.searchInput}
              type="search"
              value={search}
              onChange={(event) => handleSearchChange(event.target.value)}
              placeholder={t('quota_management.search_placeholder')}
              aria-label={t('quota_management.search_label')}
            />
            {search && (
              <button
                type="button"
                className={styles.clearSearch}
                aria-label={t('quota_management.search_clear')}
                title={t('quota_management.search_clear')}
                onClick={() => {
                  handleSearchChange('');
                  searchInputRef.current?.focus();
                }}
              >
                <IconX size={14} aria-hidden="true" />
              </button>
            )}
          </div>
          <div className={styles.sort}>
            <Select
              value={sortMode}
              options={sortOptions}
              onChange={handleSortModeChange}
              ariaLabel={t('quota_management.sort_label')}
              size="sm"
            />
          </div>
        </div>

        {error && (
          <div className={styles.errorBanner} role="alert">
            {error}
          </div>
        )}

        {loading ? (
          <div className={styles.grid} aria-hidden="true">
            {Array.from({ length: SKELETON_CARD_COUNT }, (_, index) => (
              <QuotaCardSkeleton key={index} />
            ))}
          </div>
        ) : isEmpty ? (
          <EmptyState
            title={
              search.trim()
                ? t('quota_management.search_empty_title')
                : tab === 'all'
                  ? t('quota_management.empty_title')
                  : t(`${QUOTA_ADAPTERS[tab].i18nPrefix}.empty_title`)
            }
            description={
              search.trim()
                ? t('quota_management.search_empty_desc')
                : tab === 'all'
                  ? t('quota_management.empty_desc')
                  : t(`${QUOTA_ADAPTERS[tab].i18nPrefix}.empty_desc`)
            }
            action={
              search.trim() ? (
                <Button variant="secondary" size="sm" onClick={() => handleSearchChange('')}>
                  {t('quota_management.search_clear')}
                </Button>
              ) : tab === 'all' ? undefined : (
                <Button variant="secondary" size="sm" onClick={() => handleTabChange('all')}>
                  {t('auth_files.filter_all')}
                </Button>
              )
            }
          />
        ) : (
          <div className={styles.grid}>
            {pageItems.map((entry, index) => (
              <QuotaCard
                key={`${entry.type}:${getQuotaCacheKey(entry.file)}`}
                entry={entry}
                quota={getQuota(entry)}
                resolvedTheme={resolvedTheme}
                canRefresh={canUseActions && !entry.file.disabled}
                readOnly={readOnly}
                resetting={resettingQuotaName === getQuotaCacheKey(entry.file)}
                entranceDelayMs={cardEntranceDelay(index)}
                creditOverageSharedCount={
                  entry.type === 'codex'
                    ? codexCreditOverageCounts.get(codexCreditOverageKey(entry.file) ?? '')
                    : undefined
                }
                onRefresh={() =>
                  void refreshQuota(entry.file, QUOTA_ADAPTERS[entry.type]).then(
                    syncCredentialState
                  )
                }
                onReset={() =>
                  resetQuota(entry.file, QUOTA_ADAPTERS[entry.type], syncCredentialState)
                }
                arming={armingQuotaName === entry.file.name}
                onToggleArm={() => void handleToggleArm(entry.file)}
              />
            ))}
          </div>
        )}

        {!loading && filteredEntries.length > QUOTA_PAGE_SIZE && (
          <div className={styles.pagination}>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setPage(Math.max(1, currentPage - 1))}
              disabled={currentPage <= 1}
            >
              {t('auth_files.pagination_prev')}
            </Button>
            <div className={styles.pageInfo}>
              {t('auth_files.pagination_info', {
                current: currentPage,
                total: totalPages,
                count: filteredEntries.length,
              })}
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setPage(Math.min(totalPages, currentPage + 1))}
              disabled={currentPage >= totalPages}
            >
              {t('auth_files.pagination_next')}
            </Button>
          </div>
        )}

        {/* The timeline only compares the current page's credentials, avoiding unbounded lanes. */}
        <QuotaTimeline
          entries={pageItems}
          quotaFor={getQuota}
          displayNameFor={displayNameFor}
          resolvedTheme={resolvedTheme}
          onWeeklyOffsetChange={setWeeklyOffset}
        />
      </section>
    </div>
  );
}
