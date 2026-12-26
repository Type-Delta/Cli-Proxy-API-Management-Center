import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { analyticsApi, buildModelLeaderboardRequest } from '@/services/api';
import type { AnalyticsKey } from '@/types';
import { analyticsRangeKey, analyticsRangeLabel, resolveAnalyticsRange } from '../query';
import { AsyncState, TimeRangeControl } from '../components/AnalyticsShared';
import { useAnalyticsLoad as useLoad } from '../useAnalyticsLoad';
import {
  awardsByMetric,
  formatLeaderboardRange,
  LEADERBOARD_METRICS,
} from './leaderboard/modelLeaderboardModel';
import { ModelLeaderboardAwardCard } from './leaderboard/ModelLeaderboardAwardCard';
import {
  readModelLeaderboardRange,
  readModelLeaderboardRetainedRange,
  writeModelLeaderboardRange,
  type ModelLeaderboardRetainedRange,
} from './leaderboard/modelLeaderboardRange';
import styles from './leaderboard/ModelLeaderboard.module.scss';

/** Below this width the runners-up move under the podium as a collapsed accordion. */
const COMPACT_RUNNERS_QUERY = '(max-width: 768px)';

function useCompactRunners(): boolean {
  // Static render (tests) has no viewport; wide is the safe default there.
  const [compact, setCompact] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(COMPACT_RUNNERS_QUERY).matches
  );
  useEffect(() => {
    const query = window.matchMedia(COMPACT_RUNNERS_QUERY);
    const sync = () => setCompact(query.matches);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);
  return compact;
}

/**
 * Standalone Model Leaderboard: every provider and credential, independent of the global
 * analytics filters. The viewer's remembered range is resolved to explicit request bounds;
 * the response dates are shown after loading. Cards own their loading state.
 */
export function ModelLeaderboard() {
  const { t, i18n } = useTranslation();
  const runnersCollapsed = useCompactRunners();
  const [range, setRange] = useState(readModelLeaderboardRange);
  const [rangeFailure, setRangeFailure] = useState<ModelLeaderboardRetainedRange | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const rangeRequestRef = useRef(0);
  const resolvedRange = useMemo(() => resolveAnalyticsRange(range), [range]);
  const changeRange = useCallback((next: typeof range) => {
    setRange(next);
    setRangeFailure(null);
    setLoadFailed(false);
    writeModelLeaderboardRange(next);
  }, []);
  const loadLeaderboard = useCallback(async () => {
    const requestId = ++rangeRequestRef.current;
    try {
      const data = await analyticsApi.modelLeaderboard(
        // Resolve rolling presets when the request starts so retries do not age the window.
        buildModelLeaderboardRequest(range)
      );
      if (requestId === rangeRequestRef.current) {
        setRangeFailure(null);
        setLoadFailed(false);
      }
      return data;
    } catch (caught) {
      if (requestId === rangeRequestRef.current) {
        setRangeFailure(readModelLeaderboardRetainedRange(caught));
        setLoadFailed(true);
      }
      throw caught;
    }
  }, [range]);
  const leaderboard = useLoad(loadLeaderboard, `model-leaderboard:${analyticsRangeKey(range)}`);
  const data = leaderboard.data;
  const awards = useMemo(() => (data ? awardsByMetric(data) : null), [data]);
  const leaderboardWindow = data ? { start: data.start, end: data.end } : undefined;
  const needsKeyLabels =
    Boolean(leaderboardWindow) && Boolean(awards?.marathon.some((row) => row.key_id));
  const keyCatalog = useLoad<AnalyticsKey[]>(
    async () => {
      if (!leaderboardWindow) throw new Error('Leaderboard window unavailable');
      const keys: AnalyticsKey[] = [];
      let cursor = '';
      do {
        const page = await analyticsApi.keys(
          {
            ...leaderboardWindow,
            time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
            page_size: 200,
          },
          cursor
        );
        keys.push(...page.keys);
        cursor = page.meta.next_cursor ?? '';
      } while (cursor && keys.length < 10_000);
      return keys;
    },
    leaderboardWindow
      ? `model-leaderboard-keys:${leaderboardWindow.start}:${leaderboardWindow.end}`
      : 'model-leaderboard-keys',
    needsKeyLabels
  );
  const keyLabels = useMemo(
    () =>
      new Map((keyCatalog.data ?? []).map((key) => [key.key_id, key.label || key.short_key_id])),
    [keyCatalog.data]
  );
  const dates =
    data && !leaderboard.loading
      ? formatLeaderboardRange(data.start, data.end, i18n.resolvedLanguage)
      : '';
  const rangeText = analyticsRangeLabel(t, range);
  const cutoffMs = rangeFailure?.cutoff ? Date.parse(rangeFailure.cutoff) : NaN;
  const retainedCutoff = Number.isFinite(cutoffMs)
    ? new Intl.DateTimeFormat(i18n.resolvedLanguage, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(cutoffMs)
    : (rangeFailure?.cutoff ?? '');
  const retainedMessage =
    rangeFailure && retainedCutoff
      ? t('analytics.events_retention_compacted', { cutoff: retainedCutoff })
      : rangeFailure?.message || t('analytics.errors.server');
  const mainContent = rangeFailure ? (
    <div className={styles.retainedRange} role="alert">
      <div>
        <strong>{t('analytics.load_failed')}</strong>
        <p>{retainedMessage}</p>
      </div>
      <Button variant="secondary" onClick={() => void leaderboard.refresh()}>
        {t('common.retry')}
      </Button>
    </div>
  ) : leaderboard.loading || data ? (
    <div className={styles.content}>
      <div className={styles.awards}>
        {LEADERBOARD_METRICS.map((metric) => (
          <ModelLeaderboardAwardCard
            key={metric}
            metric={metric}
            rows={awards?.[metric] ?? []}
            keyLabels={keyLabels}
            keyLabelsLoading={keyCatalog.loading}
            runnersCollapsed={runnersCollapsed}
            loading={leaderboard.loading && !data}
            refreshing={leaderboard.loading && !!data}
          />
        ))}
      </div>
    </div>
  ) : null;

  return (
    <div className={styles.leaderboard} data-analytics-model-leaderboard>
      <div className={styles.toolbar}>
        <TimeRangeControl
          range={range}
          resolvedRange={resolvedRange}
          setRange={changeRange}
          className={styles.rangeControl}
        />
        {data && !leaderboard.loading && !loadFailed && !rangeFailure && (
          <p className={styles.rangeChip}>
            <Trans
              i18nKey="analytics.leaderboard.range_label"
              values={{ range: rangeText, dates }}
              components={{ dates: <span className={styles.rangeDates} /> }}
            />
          </p>
        )}
      </div>
      <AsyncState
        loading={false}
        error={rangeFailure ? '' : leaderboard.error}
        errorStatus={leaderboard.errorStatus}
        retryAt={leaderboard.retryAt}
        onRetry={() => void leaderboard.refresh()}
      >
        {mainContent}
      </AsyncState>
    </div>
  );
}
